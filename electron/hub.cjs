// NANI-TOOL hub (Node, in-process)
//
// 旧 backend/app.py(FastAPI) の WebSocket ハブ + REST を Electron メイン
// プロセス内に移設したもの。mitmproxy(mitm_addon.py) と レンダラー(UI) の
// 間の中継を担う。プロトコル(メッセージ形状/エンドポイント)は app.py と
// 完全に一致させている。
//
// 依存は 'ws' のみ。外向き HTTP(repeater/crawler) は Node 標準の http/https。

const http = require('http');
const https = require('https');
const { WebSocketServer } = require('ws');
const { URL } = require('url');

// --- 定数 ---
const MAX_HISTORY = 1000;                 // intercept 履歴の上限
const OUTBOUND_TIMEOUT_MS = 30000;        // repeater/crawler のタイムアウト
const CRAWLER_MAX_REDIRECTS = 5;          // crawler のリダイレクト追従上限
// 自アプリ(レンダラー)のオリジンのみ許可。file:// は Origin が "null"。
const ALLOWED_ORIGIN_RE = /^(https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?|null)$/;

// --- 内部状態(1インスタンス) ---
let server = null;         // http.Server
let wss = null;            // WebSocketServer (noServer)
const uiSockets = new Set(); // UI WebSocket(複数)
let proxySocket = null;      // mitmproxy WebSocket(単一)
const intercepts = new Map(); // id -> { id, payload }
const decisions = new Map();  // id -> { action }
let interceptEnabled = false;
let logFn = () => {};

function log(msg) {
  try { logFn(`[Hub] ${msg}`); } catch (_e) { /* noop */ }
}

// --- WS 送信ヘルパー ---
function sendJson(ws, obj) {
  try { ws.send(JSON.stringify(obj)); return true; } catch (_e) { return false; }
}

function sendToUi(obj) {
  for (const ws of Array.from(uiSockets)) {
    if (ws.readyState !== ws.OPEN || !sendJson(ws, obj)) {
      uiSockets.delete(ws);
    }
  }
}

// プロキシ未接続なら false を返す(呼び出し側で 503 を返す)
function sendToProxy(obj) {
  if (!proxySocket || proxySocket.readyState !== proxySocket.OPEN) return false;
  if (!sendJson(proxySocket, obj)) {
    try { proxySocket.close(); } catch (_e) { /* noop */ }
    proxySocket = null;
    return false;
  }
  return true;
}

// --- CORS ---
// 許可オリジンなら該当ヘッダを付与して true。OPTIONS は呼び出し側で 204。
function applyCors(req, res) {
  const origin = req.headers.origin;
  if (origin && ALLOWED_ORIGIN_RE.test(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PATCH,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', req.headers['access-control-request-headers'] || '*');
}

function sendResponse(res, status, bodyObj) {
  const body = Buffer.from(JSON.stringify(bodyObj), 'utf-8');
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Length', body.length);
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > 16 * 1024 * 1024) { reject(new Error('body too large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf-8');
      if (!raw) { resolve({}); return; }
      try { resolve(JSON.parse(raw)); } catch (e) { reject(e); }
    });
    req.on('error', reject);
  });
}

// --- 外向き HTTP(repeater/crawler 用) ---
// resolve: { statusCode, statusText, headers(obj), body(string) }
// options: { method, url, headers, body, followRedirects, redirectsLeft }
function outboundRequest(options) {
  return new Promise((resolve, reject) => {
    let urlObj;
    try { urlObj = new URL(options.url); } catch (e) { reject(e); return; }
    const mod = urlObj.protocol === 'https:' ? https : http;

    const headers = { ...(options.headers || {}) };
    // 圧縮を無効化(途中経路に「圧縮するな」と指示)
    headers['Accept-Encoding'] = 'identity';
    let bodyBuf = null;
    if (options.body != null && options.body !== '') {
      bodyBuf = Buffer.from(options.body, 'utf-8');
      headers['Content-Length'] = bodyBuf.length;
    }

    const reqObj = mod.request(
      urlObj,
      {
        method: options.method || 'GET',
        headers,
        rejectUnauthorized: false, // MITM ツールの性質上、証明書検証は無効
      },
      (resp) => {
        const status = resp.statusCode || 0;
        // crawler のリダイレクト追従
        if (options.followRedirects && status >= 300 && status < 400 && resp.headers.location) {
          resp.resume(); // ボディ破棄
          const left = (options.redirectsLeft != null ? options.redirectsLeft : CRAWLER_MAX_REDIRECTS) - 1;
          if (left < 0) { reject(new Error('too many redirects')); return; }
          const nextUrl = new URL(resp.headers.location, urlObj).href;
          resolve(outboundRequest({ ...options, url: nextUrl, redirectsLeft: left }));
          return;
        }
        const buf = [];
        resp.on('data', (c) => buf.push(c));
        resp.on('end', () => {
          resolve({
            statusCode: status,
            statusText: http.STATUS_CODES[status] || '',
            headers: resp.headers,
            body: Buffer.concat(buf).toString('utf-8'),
          });
        });
      }
    );
    reqObj.on('error', reject);
    reqObj.setTimeout(OUTBOUND_TIMEOUT_MS, () => {
      reqObj.destroy(new TimeoutError('request timeout'));
    });
    if (bodyBuf) reqObj.write(bodyBuf);
    reqObj.end();
  });
}

class TimeoutError extends Error {}

// --- REST ハンドラ ---
async function handleRest(req, res, pathname) {
  // GET /api/intercept/mode
  if (pathname === '/api/intercept/mode' && req.method === 'GET') {
    sendResponse(res, 200, { enabled: interceptEnabled });
    return;
  }
  // POST /api/intercept/mode
  if (pathname === '/api/intercept/mode' && req.method === 'POST') {
    const mode = await readJsonBody(req);
    if (mode.enabled === undefined || mode.enabled === null) {
      sendResponse(res, 400, { detail: "missing 'enabled' field" });
      return;
    }
    interceptEnabled = Boolean(mode.enabled);
    sendToUi({ type: 'INTERCEPT_MODE', payload: { enabled: interceptEnabled } });
    sendToProxy({ type: 'INTERCEPT_MODE_CHANGED', payload: { enabled: interceptEnabled } });
    // OFF になったら保留中を全解放
    if (!interceptEnabled) {
      for (const pid of Array.from(intercepts.keys())) {
        sendToUi({ type: 'REQUEST_FORWARDED', payload: { id: pid } });
        sendToProxy({ type: 'CMD_RESUME', id: pid, action: 'forward', modified_request: {} });
      }
    }
    sendResponse(res, 200, { ok: true });
    return;
  }
  // GET /internal/debug/intercepts
  if (pathname === '/internal/debug/intercepts' && req.method === 'GET') {
    sendResponse(res, 200, {
      intercepts: Array.from(intercepts.values()),
      decisions: Object.fromEntries(decisions),
    });
    return;
  }
  // POST /api/repeater/execute
  if (pathname === '/api/repeater/execute' && req.method === 'POST') {
    const body = await readJsonBody(req);
    if (!requireHttpUrl(res, body.url)) return;
    const started = Date.now();
    try {
      const r = await outboundRequest({
        method: body.method,
        url: body.url,
        headers: body.headers || {},
        body: body.body,
        followRedirects: false,
      });
      sendResponse(res, 200, {
        statusCode: r.statusCode,
        statusText: r.statusText,
        headers: r.headers,
        body: r.body,
        durationMs: Date.now() - started,
      });
    } catch (e) {
      sendResponse(res, 500, { error: String(e && e.message ? e.message : e) });
    }
    return;
  }
  // POST /api/crawler/links
  if (pathname === '/api/crawler/links' && req.method === 'POST') {
    const body = await readJsonBody(req);
    if (!requireHttpUrl(res, body.url)) return;
    try {
      const r = await outboundRequest({
        method: 'GET',
        url: body.url,
        headers: {
          'User-Agent': 'NaniTool-Crawler/1.0',
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        },
        followRedirects: true,
      });
      const ct = String(r.headers['content-type'] || '');
      if (!ct.includes('text/html') && !ct.includes('application/xhtml')) {
        sendResponse(res, 400, { error: 'URL does not return HTML content', content_type: ct });
        return;
      }
      const links = extractLinks(r.body, body.url);
      sendResponse(res, 200, { url: body.url, links, total_count: links.length });
    } catch (e) {
      if (e instanceof TimeoutError) { sendResponse(res, 504, { error: 'Request timeout' }); return; }
      sendResponse(res, 500, { error: String(e && e.message ? e.message : e) });
    }
    return;
  }

  // /api/intercept/{id}... (mode は上で処理済み)
  const im = pathname.match(/^\/api\/intercept\/([^/]+)(\/forward|\/drop)?$/);
  if (im) {
    const id = decodeURIComponent(im[1]);
    const sub = im[2];
    if (!sub && req.method === 'PATCH') { await patchIntercept(req, res, id); return; }
    if (sub === '/forward' && req.method === 'POST') { forwardIntercept(res, id); return; }
    if (sub === '/drop' && req.method === 'POST') { dropIntercept(res, id); return; }
  }

  sendResponse(res, 404, { detail: 'not found' });
}

function requireHttpUrl(res, url) {
  let scheme = '';
  try { scheme = new URL(url).protocol.replace(':', '').toLowerCase(); } catch (_e) { scheme = ''; }
  if (scheme !== 'http' && scheme !== 'https') {
    sendResponse(res, 400, { detail: 'only http/https URLs are allowed' });
    return false;
  }
  return true;
}

async function patchIntercept(req, res, id) {
  const body = await readJsonBody(req);
  if (!intercepts.has(id)) { sendResponse(res, 404, { detail: 'intercept not found' }); return; }
  const entry = intercepts.get(id);
  entry.payload = { ...(entry.payload || {}), ...body };
  sendToUi({ type: 'REQUEST_INTERCEPTED', payload: entry });
  sendResponse(res, 200, { ok: true });
}

function forwardIntercept(res, id) {
  if (!intercepts.has(id)) { sendResponse(res, 404, { detail: 'intercept not found' }); return; }
  const stored = intercepts.get(id).payload || {};
  decisions.set(id, { action: 'forward' });
  const ok = sendToProxy({ type: 'CMD_RESUME', id, action: 'forward', modified_request: stored });
  if (!ok) { sendResponse(res, 503, { detail: 'proxy not connected' }); return; }
  sendToUi({ type: 'REQUEST_FORWARDED', payload: { id } });
  sendResponse(res, 200, { ok: true });
}

function dropIntercept(res, id) {
  if (!intercepts.has(id)) { sendResponse(res, 404, { detail: 'intercept not found' }); return; }
  decisions.set(id, { action: 'drop' });
  const ok = sendToProxy({ type: 'CMD_DROP', id });
  if (!ok) { sendResponse(res, 503, { detail: 'proxy not connected' }); return; }
  sendToUi({ type: 'REQUEST_DROPPED', payload: { id } });
  sendResponse(res, 200, { ok: true });
}

// <a> リンク抽出(app.py の正規表現実装を移植)
function extractLinks(html, baseUrl) {
  const linkRe = /<a\s+[^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  const links = [];
  const seen = new Set();
  let m;
  while ((m = linkRe.exec(html)) !== null) {
    const href = m[1].trim();
    const text = m[2].replace(/<[^>]+>/g, '').trim();
    if (!href || /^(#|javascript:|mailto:|tel:|data:)/i.test(href)) continue;
    let absolute;
    try { absolute = new URL(href, baseUrl).href; } catch (_e) { continue; }
    if (seen.has(absolute)) continue;
    seen.add(absolute);
    links.push({ href, text: text ? text.slice(0, 100) : '', absolute_url: absolute });
  }
  links.sort((a, b) => (a.absolute_url < b.absolute_url ? -1 : a.absolute_url > b.absolute_url ? 1 : 0));
  return links;
}

// --- WebSocket 処理 ---
function onUiConnect(ws) {
  uiSockets.add(ws);
  sendJson(ws, { type: 'INTERCEPT_MODE', payload: { enabled: interceptEnabled } });
  ws.on('message', (raw) => {
    let msg;
    try { msg = JSON.parse(raw.toString()); } catch (_e) { return; }
    const t = msg.type;
    if (t === 'CMD_RESUME' || t === 'CMD_DROP') {
      if (!sendToProxy(msg)) sendJson(ws, { type: 'ERROR', detail: 'proxy not connected' });
    } else {
      sendJson(ws, { type: 'ERROR', detail: 'unknown message type' });
    }
  });
  ws.on('close', () => uiSockets.delete(ws));
  ws.on('error', () => uiSockets.delete(ws));
}

function onProxyConnect(ws) {
  // 単一接続のみ。既存があれば閉じる。
  if (proxySocket && proxySocket !== ws) {
    try { proxySocket.close(); } catch (_e) { /* noop */ }
  }
  proxySocket = ws;

  log(`Syncing initial intercept mode: ${interceptEnabled}`);
  sendJson(ws, { type: 'INTERCEPT_MODE_CHANGED', payload: { enabled: interceptEnabled } });

  // 再接続時、保留中の決定を再送
  for (const [pid, decision] of decisions) {
    if (intercepts.has(pid)) {
      const payload = intercepts.get(pid).payload || {};
      sendJson(ws, { type: 'CMD_RESUME', id: pid, action: decision.action, modified_request: payload });
    }
  }

  ws.on('message', (raw) => {
    let msg;
    try { msg = JSON.parse(raw.toString()); } catch (_e) { return; }
    const t = msg.type;
    const data = msg.payload || {};
    if (t === 'REQUEST_CAPTURED') {
      const pid = data.id;
      if (pid) {
        if (intercepts.size > MAX_HISTORY) {
          const oldest = intercepts.keys().next().value;
          if (oldest !== undefined) { intercepts.delete(oldest); decisions.delete(oldest); }
        }
        intercepts.set(pid, { id: pid, payload: data });
        sendToUi({ type: 'REQUEST_CAPTURED', payload: intercepts.get(pid) });
      } else {
        sendToUi({ type: 'REQUEST_CAPTURED', payload: data });
      }
    } else if (t === 'RESPONSE_RECEIVED') {
      sendToUi({ type: 'RESPONSE_RECEIVED', payload: data });
    } else {
      sendToUi({ type: 'PROXY_EVENT', payload: msg });
    }
  });
  const clear = () => { if (proxySocket === ws) proxySocket = null; };
  ws.on('close', clear);
  ws.on('error', clear);
}

// --- 起動/停止 ---
// start(port, logger) -> Promise。logger は任意(メインの logToFile)。
function start(port, logger) {
  if (logger) logFn = logger;
  return new Promise((resolve, reject) => {
    if (server) { resolve(); return; }
    server = http.createServer((req, res) => {
      applyCors(req, res);
      if (req.method === 'OPTIONS') { res.statusCode = 204; res.end(); return; }
      let pathname = '/';
      try { pathname = new URL(req.url, 'http://127.0.0.1').pathname; } catch (_e) { pathname = req.url; }
      handleRest(req, res, pathname).catch((e) => {
        try { sendResponse(res, 500, { error: String(e && e.message ? e.message : e) }); } catch (_e2) { /* noop */ }
      });
    });

    wss = new WebSocketServer({ noServer: true });
    server.on('upgrade', (req, socket, head) => {
      let pathname = '/';
      try { pathname = new URL(req.url, 'http://127.0.0.1').pathname; } catch (_e) { pathname = req.url; }
      if (pathname === '/ws/ui') {
        wss.handleUpgrade(req, socket, head, (ws) => onUiConnect(ws));
      } else if (pathname === '/ws/proxy') {
        wss.handleUpgrade(req, socket, head, (ws) => onProxyConnect(ws));
      } else {
        socket.destroy();
      }
    });

    server.on('error', (e) => { reject(e); });
    // 127.0.0.1 限定でバインド(外部公開しない)
    server.listen(port, '127.0.0.1', () => {
      const bound = server.address();
      const actualPort = bound && typeof bound === 'object' ? bound.port : port;
      log(`listening on http://127.0.0.1:${actualPort}`);
      resolve(actualPort);
    });
  });
}

// stop() -> Promise。全接続/サーバを閉じ、状態をリセット。
function stop() {
  return new Promise((resolve) => {
    for (const ws of Array.from(uiSockets)) { try { ws.terminate(); } catch (_e) { /* noop */ } }
    uiSockets.clear();
    if (proxySocket) { try { proxySocket.terminate(); } catch (_e) { /* noop */ } proxySocket = null; }
    intercepts.clear();
    decisions.clear();
    interceptEnabled = false;
    if (wss) { try { wss.close(); } catch (_e) { /* noop */ } wss = null; }
    if (server) {
      const s = server; server = null;
      try { s.close(() => resolve()); } catch (_e) { resolve(); }
      // 念のためのタイムアウト
      setTimeout(resolve, 1500);
    } else {
      resolve();
    }
  });
}

module.exports = { start, stop };
// テスト専用。production コードからは参照しない。
module.exports.__test = { extractLinks };
