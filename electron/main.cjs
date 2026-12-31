const { app, BrowserWindow, session, Menu, ipcMain, globalShortcut } = require('electron');
const path = require('path');
const { spawn } = require('child_process');
const treeKill = require('tree-kill');
const fs = require('fs');
const os = require('os');
const { exec } = require('child_process');
const hub = require('./hub.cjs');

//  ログファイルのパス設定
const logDir = path.join(os.homedir(), '.nani-tool', 'logs');
if (!fs.existsSync(logDir)) {
  fs.mkdirSync(logDir, { recursive: true });
}
const logFile = path.join(logDir, 'main.log');


function logToFile(message) {
  const timestamp = new Date().toISOString();
  const logMessage = `[${timestamp}] ${message}\n`;
  try {
    fs.appendFileSync(logFile, logMessage);
  } catch (e) {
    console.error('Failed to write log:', e);
  }
  console.log(message);
}

// 開発モード判定
const isDev = process.env.NODE_ENV === 'development' || process.env.ELECTRON_DEV === 'true';

//  Port configuration
const portConfigFile = path.join(os.homedir(), '.nani-tool', 'port-config.json');
let API_PORT = 8081;
let PROXY_PORT = 18080;

function loadPortConfig() {
  try {
    if (fs.existsSync(portConfigFile)) {
      const data = fs.readFileSync(portConfigFile, 'utf-8');
      const config = JSON.parse(data);
      logToFile(`[Config] Loaded port config: ${JSON.stringify(config)}`);
      return {
        apiPort: config.apiPort || 8081,
        proxyPort: config.proxyPort || 18080
      };
    }
  } catch (e) {
    logToFile(`[Config] Failed to load port config: ${e}`);
  }
  return { apiPort: 8081, proxyPort: 18080 };
}

function savePortConfig(config) {
  try {
    const dir = path.dirname(portConfigFile);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    fs.writeFileSync(portConfigFile, JSON.stringify(config, null, 2));
    logToFile(`[Config] Port config saved: ${JSON.stringify(config)}`);
    return true;
  } catch (e) {
    logToFile(`[Config] Failed to save port config: ${e}`);
    return false;
  }
}

function updateCSPHeaders(apiPort, proxyPort) {
  const csp = [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
    "style-src 'self' 'unsafe-inline'",
    // ループバックは任意ポートを許可する(index.html の meta CSP と一致させる)。
    // 特定ポートに固定すると、一度ロード済みのレンダラーにこのヘッダ CSP が残り、
    // ポート変更後に新ポートへの WebSocket が connect-src 違反でブロックされ、
    // 再接続できず Backend Offline になる(ページを再読込しない限り解消しない)ため。
    "connect-src 'self' http://127.0.0.1:* ws://127.0.0.1:* http://localhost:* ws://localhost:*",
    "img-src 'self' data:",
    "font-src 'self' data:"
  ].join('; ');

  if (mainWindow && mainWindow.webContents) {
    session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
      callback({
        responseHeaders: {
          ...details.responseHeaders,
          'Content-Security-Policy': [csp]
        }
      });
    });
    logToFile(`[CSP] Updated CSP headers for apiPort=${apiPort}, proxyPort=${proxyPort}`);
  }
}

// 起動時にポート設定を読み込む
const initialConfig = loadPortConfig();
API_PORT = initialConfig.apiPort;
PROXY_PORT = initialConfig.proxyPort;

//  実行ファイルのパスを決定する関数
function getBackendBinaries() {
  //  現在のプロセスIDを取得(mitmproxy の親PID監視に渡す)
  const currentPid = process.pid.toString();
  const parentPidArgs = ['--parent-pid', currentPid];

  // API ハブは Node(in-process)に統合済みのため、ここでは mitmproxy のみを扱う。
  if (isDev) {
    // 開発環境: venv の Python で run_proxy.py を起動
    const venvPath = process.platform === 'win32'
      ? path.join(__dirname, '../backend/.venv/Scripts')
      : path.join(__dirname, '../backend/.venv/bin');

    return {
      proxyCmd: path.join(venvPath, process.platform === 'win32' ? 'python.exe' : 'python'),
      proxyArgs: ['backend/run_proxy.py', '--parent-pid', currentPid, '--port', PROXY_PORT.toString(), '--api-port', API_PORT.toString()],
      cwd: path.join(__dirname, '..'), // プロジェクトルート
      shell: false
    };
  } else {
    // 本番環境: 同梱された proxy_server.exe を使う (resources/bin/)
    const binPath = path.join(process.resourcesPath, 'bin');
    const ext = process.platform === 'win32' ? '.exe' : '';

    return {
      proxyCmd: path.join(binPath, `proxy_server${ext}`),
      proxyArgs: parentPidArgs.concat(['--port', PROXY_PORT.toString(), '--api-port', API_PORT.toString()]),
      cwd: binPath,
      shell: false
    };
  }
}

let mainWindow;
let backendProcess = null;

// Flag to prevent multiple cleanup attempts
let isCleaningUp = false;

//  バックエンド停止関数(非同期)
//  - ハブ(Node, in-process)を停止
//  - 子プロセスは mitmproxy のみ(FastAPI は Node ハブに統合済みで spawn しない)
//  実際の終了完了を await することで、ポート変更による再起動時に
//  旧プロセスが未変更ポートを掴んだまま新プロセスが起動するレースを防ぐ。
async function stopBackendServices() {
  if (isCleaningUp) {
    logToFile('[App] stopBackendServices already in progress, skipping');
    return;
  }
  isCleaningUp = true;

  // プロセスツリーを kill し、終了(=ポート解放)まで待つ Promise を返す
  const killTree = (proc, name) => new Promise((resolve) => {
    if (!proc || !proc.pid) { resolve(); return; }
    const pid = proc.pid;
    logToFile(`[App] Stopping ${name} (pid=${pid})`);

    try {
      if (process.platform === 'win32') {
        exec(`taskkill /PID ${pid} /T /F`, (killErr, ksOut, ksErr) => {
          if (killErr) {
            if (killErr.message && killErr.message.includes('not found')) {
              logToFile(`[App] ${name} pid ${pid} already terminated`);
            } else {
              logToFile(`[App] taskkill ${name} failed: ${killErr.message || killErr}`);
            }
          } else {
            logToFile(`[App] taskkill ${name} success: ${(ksOut || ksErr || '').trim()}`);
          }
          // taskkill 完了後、OS がポートを解放するまで少し待つ
          setTimeout(resolve, 300);
        });
      } else {
        treeKill(pid, 'SIGTERM', (err) => {
          if (err) logToFile(`[App] treeKill(SIGTERM) ${name} error: ${err}`);
          else logToFile(`[App] treeKill(SIGTERM) sent to ${name}`);
          setTimeout(() => {
            try {
              process.kill(pid, 0);
              try {
                process.kill(pid, 'SIGKILL');
                logToFile(`[App] SIGKILL sent to ${name} pid ${pid}`);
              } catch (kerr) {
                logToFile(`[App] Failed SIGKILL ${name} pid ${pid}: ${kerr}`);
              }
            } catch (_e) {
              logToFile(`[App] ${name} pid ${pid} already exited`);
            }
            resolve();
          }, 500);
        });
      }
    } catch (e) {
      logToFile(`[App] Exception while killing ${name}: ${e}`);
      resolve();
    }
  });

  // 1) Node ハブ(API)を停止
  try {
    await hub.stop();
    logToFile('[App] Hub stopped');
  } catch (e) {
    logToFile(`[App] Hub stop error: ${e}`);
  }

  // 2) mitmproxy を停止し、終了を待つ
  await killTree(proxyProcess, 'Mitmproxy');

  proxyProcess = null;
  backendProcess = null;
  if (mainWindow && !mainWindow.isDestroyed()) {
    try { mainWindow.webContents.send('all-backend-stopped'); } catch (_e) { /* noop */ }
  }

  // 停止完了。ロックを解除(再起動後の終了でも停止処理がスキップされないように)。
  isCleaningUp = false;
}
let proxyProcess = null;

// ★修正: この行をコメントアウト（//）して、メニューバーを表示させる
Menu.setApplicationMenu(null);

// バックエンド起動関数(非同期)
//  - API ハブは Node(in-process) として起動(旧 FastAPI を置換)
//  - Proxy(mitmproxy) のみ子プロセスとして spawn
async function startBackendServices() {
  logToFile('[Electron] Starting Backend Services...');
  logToFile(`[Electron] Using ports: API_PORT=${API_PORT}, PROXY_PORT=${PROXY_PORT}`);

  // 1. API ハブ(Node, in-process)
  try {
    await hub.start(API_PORT, logToFile);
    logToFile(`[Electron] Hub(API) started on 127.0.0.1:${API_PORT}`);
  } catch (e) {
    logToFile(`[Electron] Hub start failed: ${e && e.message ? e.message : e}`);
  }

  // 2. Mitmproxy(子プロセス)
  const config = getBackendBinaries();
  logToFile(`[Electron] Bin Path: ${config.cwd}`);
  logToFile(`[Electron] Proxy Cmd: ${config.proxyCmd}`);
  logToFile(`[Electron] Proxy Args: ${JSON.stringify(config.proxyArgs)}`);
  if (!fs.existsSync(config.proxyCmd)) logToFile(`[ERROR] Proxy exe not found: ${config.proxyCmd}`);

  logToFile(`[Electron] Spawning Mitmproxy: ${config.proxyCmd}`);
  proxyProcess = spawn(config.proxyCmd, config.proxyArgs, { cwd: config.cwd, shell: config.shell, windowsHide: true });

  proxyProcess.stdout.on('data', (data) => console.log(`[Mitmproxy] ${data}`));
  proxyProcess.stderr.on('data', (data) => console.error(`[Mitmproxy Error] ${data}`));
  proxyProcess.on('error', (err) => {
    logToFile(`[Mitmproxy Fatal Error] Failed to start mitmdump: ${err && err.message ? err.message : err}`);
  });
  proxyProcess.on('exit', (code) => {
    if (code !== 0 && code !== null) console.error(`[Mitmproxy] Process exited with code ${code}`);
    logToFile(`[Mitmproxy] Exited with code ${code}`);
  });
}

async function createWindow() {
  // ウィンドウ作成
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    icon: path.join(__dirname, '../public/icon.png'), // アプリ実行時のアイコン設定
    backgroundColor: '#001e43', // グレーの背景色
    webPreferences: {
      // ★修正: セキュリティ強化設定
      nodeIntegration: false,    // Node.js機能を無効化 (必須)
      contextIsolation: true,    // コンテキスト分離を有効化 (必須)
      enableRemoteModule: false, // Remoteモジュール無効化
      sandbox: true,             // サンドボックス化

      webviewTag: true,          // これは機能上必要なのでTrueのまま
      preload: path.join(__dirname, 'preload.cjs'), // プリロード読み込み
    },
  });

  // ★重要: WebView専用のセッション（パーティション）を作成し、プロキシを適用
  const proxySession = session.fromPartition('persist:nani-proxy');

  // 動的にプロキシポートを設定（mitmproxy）
  // すべての通信をプロキシ経由にし、インターセプト可能にする
  logToFile(`[Proxy] Setting proxy rules: port=${PROXY_PORT}`);
  
  await proxySession.setProxy({
    proxyRules: `http://127.0.0.1:${PROXY_PORT}`,
    // Chromium は既定で localhost/ループバック宛てをプロキシから除外するため、
    // ローカルで動く対象(例: 127.0.0.1 の Web アプリ)がインターセプトできない。
    // '<-loopback>' で既定のループバック除外を解除し、ループバックもプロキシ経由にする。
    proxyBypassRules: '<-loopback>',
  });

  // HTTPS証明書エラーを無視
  proxySession.setCertificateVerifyProc((request, callback) => {
    callback(0); // 0 = 成功扱い
  });

  if (isDev) {
    // 開発時はViteサーバのURLをロード
    // サーバ起動待ちのリトライ処理
    const loadURL = async () => {
      try {
        await mainWindow.loadURL('http://localhost:5173');
        if (isDev) mainWindow.webContents.openDevTools();
      } catch (e) {
        console.log('Waiting for Vite server...');
        setTimeout(loadURL, 1000);
      }
    };
    loadURL();
  } else {
    mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.whenReady().then(async () => {
  logToFile('[App] App Ready');
  // IPC handlers
  ipcMain.handle('get-app-path', () => app.getAppPath());

  //  デバッグツールを開くハンドラ
  ipcMain.on('open-main-devtools', () => {
    if (mainWindow) mainWindow.webContents.openDevTools({ mode: 'detach' });
  });

  //  Port configuration handlers
  ipcMain.handle('get-ports', () => {
    return loadPortConfig();
  });

  ipcMain.handle('save-ports', (event, ports) => {
    return savePortConfig(ports);
  });

  ipcMain.handle('restart-backend', async () => {
    try {
      logToFile('[Backend] ========== RESTART BACKEND REQUESTED ==========');
      logToFile(`[Backend] Current ports: API_PORT=${API_PORT}, PROXY_PORT=${PROXY_PORT}`);
      
      logToFile('[Backend] Stopping backend services...');
      await stopBackendServices();
      
      // Reload config after saving
      const config = loadPortConfig();
      logToFile(`[Backend] Loaded new config: ${JSON.stringify(config)}`);
      
      const oldApiPort = API_PORT;
      const oldProxyPort = PROXY_PORT;
      API_PORT = config.apiPort;
      PROXY_PORT = config.proxyPort;
      
      logToFile(`[Backend] Port change: API ${oldApiPort} -> ${API_PORT}, Proxy ${oldProxyPort} -> ${PROXY_PORT}`);
      
      await startBackendServices();
      logToFile('[Backend] Backend services restarted successfully with new ports');
      logToFile('[Backend] ========== RESTART COMPLETE ==========');
      return { success: true };
    } catch (e) {
      logToFile(`[Backend] Failed to restart: ${e}`);
      return { success: false, error: String(e) };
    }
  });

  ipcMain.handle('update-csp-headers', async (event, apiPort, proxyPort) => {
    updateCSPHeaders(apiPort, proxyPort);
    
    // プロキシ設定も更新
    const proxySession = session.fromPartition('persist:nani-proxy');
    logToFile(`[Proxy] Updating proxy rules: port=${proxyPort}`);
    
    await proxySession.setProxy({
      proxyRules: `http://127.0.0.1:${proxyPort}`,
      proxyBypassRules: '<-loopback>', // ループバック宛てもプロキシ経由にする(上記と同じ理由)
    });

    return true;
  });

  ipcMain.handle('reload-main-window', () => {
    if (mainWindow) {
      mainWindow.reload();
    }
    return true;
  });

  await startBackendServices(); // API ハブ(Node) と mitmproxy を起動
  createWindow();

  // 起動直後に現在のポート設定でCSPを一度適用しておく。
  // （従来は updateCSPHeaders が手動のポート変更時しか呼ばれず、初回ロードにCSPが掛からなかった）
  updateCSPHeaders(API_PORT, PROXY_PORT);

  //  全画面表示をトグルする関数
  function toggleFullScreen() {
    if (mainWindow) {
      mainWindow.setFullScreen(!mainWindow.isFullScreen());
    }
  }

  //  本番環境でも F12 または Ctrl+Shift+I で開発者ツールを開けるようにする
  globalShortcut.register('CommandOrControl+Shift+I', () => {
    if (mainWindow) mainWindow.webContents.send('toggle-webview-devtools');
  });
  globalShortcut.register('F12', () => {
    if (mainWindow) mainWindow.webContents.send('toggle-webview-devtools');
  });

  //  F11 で全画面表示をトグル
  globalShortcut.register('F11', toggleFullScreen);

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', async () => {
  logToFile('[App] Window all closed');
  await stopBackendServices();
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', () => {
  stopBackendServices();
});

// Ensure child processes are cleaned up on various node exit events
process.on('exit', () => {
  logToFile('[App] process.exit triggered');
  stopBackendServices();
});
process.on('SIGINT', () => {
  logToFile('[App] SIGINT received');
  stopBackendServices();
  // Give some time for child processes to terminate before exiting
  setTimeout(() => process.exit(0), 500);
});
process.on('SIGTERM', () => {
  logToFile('[App] SIGTERM received');
  stopBackendServices();
  // Give some time for child processes to terminate before exiting
  setTimeout(() => process.exit(0), 500);
});
process.on('uncaughtException', (err) => {
  logToFile(`[App] uncaughtException: ${err}`);
  try { stopBackendServices(); } catch (e) { }
  // Give some time for cleanup before exiting
  setTimeout(() => process.exit(1), 500);
});