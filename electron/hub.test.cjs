// NANI-TOOL hub の中核ロジックのテスト(Vitest)
//
// hub.cjs を実際に起動し、REST / WebSocket / 外向きHTTP の振る舞いを検証する。
// 各テストはエフェメラルポート(0)で起動し、afterEach で完全停止して分離する。

// describe/it/expect/beforeEach/afterEach は vitest の globals(設定で有効化)。
const http = require('http');
const WebSocket = require('ws');
const hub = require('./hub.cjs');

let port;
let base;

beforeEach(async () => {
  port = await hub.start(0);
  base = `http://127.0.0.1:${port}`;
});

afterEach(async () => {
  await hub.stop();
});

// --- WS ヘルパー ---
// 接続して open するまで待つ。構築直後からメッセージをキューに溜めるので、
// 接続直後にサーバが送るメッセージ(INTERCEPT_MODE 等)を取りこぼさない。
function openWs(path) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}${path}`);
    ws._queue = [];
    ws._waiters = [];
    ws.on('message', (raw) => {
      let msg;
      try { msg = JSON.parse(raw.toString()); } catch (_e) { return; }
      ws._queue.push(msg);
      for (const w of ws._waiters.splice(0)) w();
    });
    ws.on('open', () => resolve(ws));
    ws.on('error', reject);
  });
}

// 述語に一致するメッセージを(既に届いた分も含め)待つ。消費したものはキューから除く。
function nextMessage(ws, predicate = () => true, timeoutMs = 2000) {
  return new Promise((resolve, reject) => {
    function tryMatch() {
      const idx = ws._queue.findIndex(predicate);
      if (idx !== -1) { resolve(ws._queue.splice(idx, 1)[0]); return true; }
      return false;
    }
    if (tryMatch()) return;
    const timer = setTimeout(() => {
      const i = ws._waiters.indexOf(onNotify);
      if (i !== -1) ws._waiters.splice(i, 1);
      reject(new Error('timeout waiting for message'));
    }, timeoutMs);
    function onNotify() {
      if (tryMatch()) { clearTimeout(timer); return; }
      ws._waiters.push(onNotify); // 再武装
    }
    ws._waiters.push(onNotify);
  });
}

function closeWs(ws) {
  return new Promise((resolve) => {
    if (!ws || ws.readyState === WebSocket.CLOSED) { resolve(); return; }
    ws.on('close', () => resolve());
    ws.close();
  });
}

describe('REST: intercept mode', () => {
  it('GET /api/intercept/mode は初期状態で enabled:false', async () => {
    const res = await fetch(`${base}/api/intercept/mode`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ enabled: false });
  });

  it('POST /api/intercept/mode で状態が更新され GET に反映される', async () => {
    const res = await fetch(`${base}/api/intercept/mode`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled: true }),
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });

    const get = await fetch(`${base}/api/intercept/mode`);
    expect(await get.json()).toEqual({ enabled: true });
  });

  it("POST /api/intercept/mode で enabled 欠落は 400", async () => {
    const res = await fetch(`${base}/api/intercept/mode`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    expect(res.status).toBe(400);
  });
});

describe('CORS', () => {
  it('許可オリジンには ACAO を echo する', async () => {
    const res = await fetch(`${base}/api/intercept/mode`, {
      headers: { Origin: 'http://localhost:5173' },
    });
    expect(res.headers.get('access-control-allow-origin')).toBe('http://localhost:5173');
  });

  it('許可されないオリジンには ACAO を付けない', async () => {
    const res = await fetch(`${base}/api/intercept/mode`, {
      headers: { Origin: 'http://evil.example.com' },
    });
    expect(res.headers.get('access-control-allow-origin')).toBeNull();
  });

  it('OPTIONS プリフライトは 204', async () => {
    const res = await fetch(`${base}/api/intercept/mode`, { method: 'OPTIONS' });
    expect(res.status).toBe(204);
  });
});

describe('スキームガード', () => {
  it('repeater は file:// を 400 で拒否', async () => {
    const res = await fetch(`${base}/api/repeater/execute`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ method: 'GET', url: 'file:///etc/passwd' }),
    });
    expect(res.status).toBe(400);
  });

  it('crawler は ftp:// を 400 で拒否', async () => {
    const res = await fetch(`${base}/api/crawler/links`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: 'ftp://example.com/x' }),
    });
    expect(res.status).toBe(400);
  });
});

describe('未知のパス', () => {
  it('404 を返す', async () => {
    const res = await fetch(`${base}/no/such/path`);
    expect(res.status).toBe(404);
  });
});

describe('WebSocket: 接続時の同期', () => {
  it('UI 接続時に INTERCEPT_MODE を受信する', async () => {
    const ui = await openWs('/ws/ui');
    const msg = await nextMessage(ui, (m) => m.type === 'INTERCEPT_MODE');
    expect(msg.payload).toEqual({ enabled: false });
    await closeWs(ui);
  });

  it('proxy 接続時に INTERCEPT_MODE_CHANGED を受信する', async () => {
    const proxy = await openWs('/ws/proxy');
    const msg = await nextMessage(proxy, (m) => m.type === 'INTERCEPT_MODE_CHANGED');
    expect(msg.payload).toEqual({ enabled: false });
    await closeWs(proxy);
  });
});

describe('WebSocket: リクエスト捕捉と中継', () => {
  it('proxy の REQUEST_CAPTURED が UI へ二重ネストで中継される', async () => {
    const ui = await openWs('/ws/ui');
    await nextMessage(ui, (m) => m.type === 'INTERCEPT_MODE'); // 初期同期を消費
    const proxy = await openWs('/ws/proxy');

    const captured = nextMessage(ui, (m) => m.type === 'REQUEST_CAPTURED');
    proxy.send(JSON.stringify({
      type: 'REQUEST_CAPTURED',
      payload: { id: 'req-1', method: 'GET', url: 'http://t/', headers: {}, body: '', pending: true },
    }));

    const msg = await captured;
    // ハブは { id, payload: {<元payload>} } の形で包む
    expect(msg.payload.id).toBe('req-1');
    expect(msg.payload.payload.method).toBe('GET');
    expect(msg.payload.payload.url).toBe('http://t/');

    await closeWs(ui);
    await closeWs(proxy);
  });
});

describe('インターセプト決定(forward/drop/patch)', () => {
  // 捕捉済みの intercept を 1件用意するヘルパー
  async function captureOne(ui, proxy, id) {
    const captured = nextMessage(ui, (m) => m.type === 'REQUEST_CAPTURED');
    proxy.send(JSON.stringify({
      type: 'REQUEST_CAPTURED',
      payload: { id, method: 'GET', url: 'http://t/', headers: {}, body: '', pending: true },
    }));
    await captured;
  }

  it('forward: UI に REQUEST_FORWARDED、proxy に CMD_RESUME が届く', async () => {
    const ui = await openWs('/ws/ui');
    await nextMessage(ui, (m) => m.type === 'INTERCEPT_MODE');
    const proxy = await openWs('/ws/proxy');
    await nextMessage(proxy, (m) => m.type === 'INTERCEPT_MODE_CHANGED');
    await captureOne(ui, proxy, 'fwd-1');

    const uiFwd = nextMessage(ui, (m) => m.type === 'REQUEST_FORWARDED');
    const proxyCmd = nextMessage(proxy, (m) => m.type === 'CMD_RESUME');

    const res = await fetch(`${base}/api/intercept/fwd-1/forward`, { method: 'POST' });
    expect(res.status).toBe(200);

    expect((await uiFwd).payload.id).toBe('fwd-1');
    const cmd = await proxyCmd;
    expect(cmd.id).toBe('fwd-1');
    expect(cmd.action).toBe('forward');

    await closeWs(ui);
    await closeWs(proxy);
  });

  it('drop: UI に REQUEST_DROPPED、proxy に CMD_DROP が届く', async () => {
    const ui = await openWs('/ws/ui');
    await nextMessage(ui, (m) => m.type === 'INTERCEPT_MODE');
    const proxy = await openWs('/ws/proxy');
    await nextMessage(proxy, (m) => m.type === 'INTERCEPT_MODE_CHANGED');
    await captureOne(ui, proxy, 'drop-1');

    const uiDrop = nextMessage(ui, (m) => m.type === 'REQUEST_DROPPED');
    const proxyCmd = nextMessage(proxy, (m) => m.type === 'CMD_DROP');

    const res = await fetch(`${base}/api/intercept/drop-1/drop`, { method: 'POST' });
    expect(res.status).toBe(200);

    expect((await uiDrop).payload.id).toBe('drop-1');
    expect((await proxyCmd).id).toBe('drop-1');

    await closeWs(ui);
    await closeWs(proxy);
  });

  it('PATCH: payload がマージされ UI に REQUEST_INTERCEPTED が届く', async () => {
    const ui = await openWs('/ws/ui');
    await nextMessage(ui, (m) => m.type === 'INTERCEPT_MODE');
    const proxy = await openWs('/ws/proxy');
    await nextMessage(proxy, (m) => m.type === 'INTERCEPT_MODE_CHANGED');
    await captureOne(ui, proxy, 'patch-1');

    const uiPatched = nextMessage(ui, (m) => m.type === 'REQUEST_INTERCEPTED');
    const res = await fetch(`${base}/api/intercept/patch-1`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ body: 'edited-body' }),
    });
    expect(res.status).toBe(200);

    const msg = await uiPatched;
    expect(msg.payload.id).toBe('patch-1');
    expect(msg.payload.payload.body).toBe('edited-body');
    expect(msg.payload.payload.method).toBe('GET'); // 既存値は保持

    await closeWs(ui);
    await closeWs(proxy);
  });

  it('存在しない id の forward は 404', async () => {
    const proxy = await openWs('/ws/proxy');
    await nextMessage(proxy, (m) => m.type === 'INTERCEPT_MODE_CHANGED');
    const res = await fetch(`${base}/api/intercept/nope/forward`, { method: 'POST' });
    expect(res.status).toBe(404);
    await closeWs(proxy);
  });

  it('proxy 未接続での forward は 503', async () => {
    // intercept を proxy 経由で登録してから proxy を切断する
    const ui = await openWs('/ws/ui');
    await nextMessage(ui, (m) => m.type === 'INTERCEPT_MODE');
    const proxy = await openWs('/ws/proxy');
    await nextMessage(proxy, (m) => m.type === 'INTERCEPT_MODE_CHANGED');
    await captureOne(ui, proxy, 'orphan-1');
    await closeWs(proxy);
    // 切断の反映を少し待つ
    await new Promise((r) => setTimeout(r, 50));

    const res = await fetch(`${base}/api/intercept/orphan-1/forward`, { method: 'POST' });
    expect(res.status).toBe(503);
    await closeWs(ui);
  });
});

describe('外向きHTTP: repeater / crawler', () => {
  let target;
  let targetUrl;

  beforeEach(async () => {
    target = http.createServer((req, res) => {
      if (req.url === '/html') {
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.end('<html><body><a href="/a">A</a><a href="http://x.test/b">B</a></body></html>');
      } else if (req.url === '/json') {
        res.setHeader('Content-Type', 'application/json');
        res.end('{"ok":true}');
      } else {
        res.setHeader('Content-Type', 'text/plain');
        res.end('hello');
      }
    });
    await new Promise((r) => target.listen(0, '127.0.0.1', r));
    targetUrl = `http://127.0.0.1:${target.address().port}`;
  });

  afterEach(async () => {
    await new Promise((r) => target.close(r));
  });

  it('repeater は対象サーバのレスポンスを返す', async () => {
    const res = await fetch(`${base}/api/repeater/execute`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ method: 'GET', url: `${targetUrl}/plain` }),
    });
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.statusCode).toBe(200);
    expect(data.body).toBe('hello');
    expect(typeof data.durationMs).toBe('number');
  });

  it('crawler は HTML からリンクを抽出する', async () => {
    const res = await fetch(`${base}/api/crawler/links`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: `${targetUrl}/html` }),
    });
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.total_count).toBe(2);
    const urls = data.links.map((l) => l.absolute_url);
    expect(urls).toContain(`${targetUrl}/a`);
    expect(urls).toContain('http://x.test/b');
  });

  it('crawler は非 HTML を 400 で拒否', async () => {
    const res = await fetch(`${base}/api/crawler/links`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: `${targetUrl}/json` }),
    });
    expect(res.status).toBe(400);
  });
});

describe('extractLinks(単体)', () => {
  const { extractLinks } = hub.__test;

  it('相対URLを絶対化し、重複排除・ソートする', () => {
    const html = `
      <a href="/b">B</a>
      <a href="/a">A</a>
      <a href="/a">A dup</a>
      <a href="http://other.test/z">Z</a>
    `;
    const links = extractLinks(html, 'http://base.test/');
    const urls = links.map((l) => l.absolute_url);
    expect(urls).toEqual([
      'http://base.test/a',
      'http://base.test/b',
      'http://other.test/z',
    ]);
  });

  it('#, javascript:, mailto:, tel:, data: を除外する', () => {
    const html = `
      <a href="#top">top</a>
      <a href="javascript:void(0)">js</a>
      <a href="mailto:a@b.test">mail</a>
      <a href="tel:+1">tel</a>
      <a href="/ok">ok</a>
    `;
    const links = extractLinks(html, 'http://base.test/');
    expect(links).toHaveLength(1);
    expect(links[0].absolute_url).toBe('http://base.test/ok');
  });

  it('リンクテキストから内側タグを除去し 100 字に切り詰める', () => {
    const long = 'x'.repeat(200);
    const html = `<a href="/p"><span>${long}</span></a>`;
    const links = extractLinks(html, 'http://base.test/');
    expect(links[0].text).toHaveLength(100);
  });
});
