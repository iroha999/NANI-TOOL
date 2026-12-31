const { contextBridge, ipcRenderer } = require('electron');

// フロントエンドに安全に公開するAPIのみを定義
contextBridge.exposeInMainWorld('electronAPI', {
  getAppPath: () => ipcRenderer.invoke('get-app-path'),
  onToggleWebviewDevTools: (callback) => ipcRenderer.on('toggle-webview-devtools', callback),
  // Port configuration APIs
  restartBackend: () => ipcRenderer.invoke('restart-backend'),
  getPorts: () => ipcRenderer.invoke('get-ports'),
  savePorts: (ports) => ipcRenderer.invoke('save-ports', ports),
  updateCSPHeaders: (apiPort, proxyPort) => ipcRenderer.invoke('update-csp-headers', apiPort, proxyPort),
  reloadMainWindow: () => ipcRenderer.invoke('reload-main-window'),
});