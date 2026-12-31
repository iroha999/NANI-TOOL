# NANI TOOL アーキテクチャ

統合型 HTTP プロキシ診断ツール。**Electron メインプロセス**（ウィンドウ管理 + 通信ハブ）と、子プロセスとして起動される **mitmproxy** の 2 プロセス構成です。ハブは旧 FastAPI バックエンドを Node 実装（`electron/hub.cjs`）としてメインプロセス内に統合したもので、UI とプロキシの中継・外向き HTTP（Repeater / Crawler）を担います。

> 既定ポート: API ハブ `8081` / プロキシ `18080`（Settings から変更可。`~/.nani-tool/port-config.json` に保存）。すべて `127.0.0.1` のみにバインドし、外部公開しません。

---

## 全体構成

```mermaid
flowchart TB
    subgraph Electron["Electron プロセス"]
        direction TB

        subgraph Main["メインプロセス  (electron/main.cjs)"]
            MainCore["ウィンドウ / IPC / CSP<br/>WebView プロキシ設定<br/>子プロセス管理 (spawn / taskkill)"]
            Hub["通信ハブ  (hub.cjs) — Node, in-process<br/>HTTP + WebSocket サーバ : 127.0.0.1:8081<br/>・WS /ws/ui  (UI 複数接続)<br/>・WS /ws/proxy  (mitmproxy 単一接続)<br/>・REST /api/intercept · /repeater · /crawler<br/>・外向き http/https (Repeater / Crawler 送信)"]
        end

        subgraph Renderer["レンダラープロセス  (contextIsolation + sandbox)"]
            UI["React UI  (src/)<br/>Zustand ストア / Toolbar / PageTree<br/>RequestEditor / Repeater / RestApiTool<br/>ActivityLog / Settings"]
            WebView["アプリ内ブラウザ (WebView)<br/>session: persist:nani-proxy"]
            Preload["preload.cjs<br/>contextBridge: electronAPI"]
        end
    end

    subgraph Proxy["mitmproxy 子プロセス  (backend/)"]
        RunProxy["run_proxy.py<br/>mitmdump 起動 / 親PID監視 (psutil watchdog)"]
        Addon["mitm_addon.py<br/>リクエスト捕捉・保留・編集適用<br/>レスポンスヘッダ除去 (XFO/CSP)"]
        RunProxy --> Addon
    end

    Target["対象 Web サーバ<br/>(診断対象サイト / API)"]

    %% --- 制御・IPC ---
    UI <-->|IPC| Preload
    Preload <-->|ipcMain handle| MainCore
    MainCore -->|"spawn / watchdog"| Proxy

    %% --- キャプチャ経路 ---
    WebView -->|"HTTP/HTTPS<br/>proxyRules 127.0.0.1:18080"| Addon
    Addon -->|forward 後に送信| Target
    Target -.->|response| Addon

    %% --- ハブ中継 ---
    Addon <-->|"WS /ws/proxy<br/>REQUEST_CAPTURED / RESPONSE_RECEIVED<br/>CMD_RESUME / CMD_DROP"| Hub
    UI <-->|"WS /ws/ui (イベント受信)<br/>REST fetch (forward/drop/patch, mode)"| Hub

    %% --- 外向き (Repeater / Crawler) ---
    Hub -->|"outbound http/https"| Target

    classDef main fill:#0b3d91,stroke:#082a66,color:#fff;
    classDef rend fill:#114b8a,stroke:#0b355f,color:#fff;
    classDef proxy fill:#6a1b9a,stroke:#4a0f6b,color:#fff;
    classDef ext fill:#37474f,stroke:#1c262b,color:#fff;
    class MainCore,Hub main;
    class UI,WebView,Preload rend;
    class RunProxy,Addon proxy;
    class Target ext;
```

---

## インターセプト・シーケンス

`Intercept ON` のときに、アプリ内ブラウザのリクエストが保留され、UI で編集して Forward / Drop するまでの流れ。

```mermaid
sequenceDiagram
    autonumber
    participant WV as WebView
    participant MP as mitmproxy<br/>(mitm_addon)
    participant HB as Hub<br/>(hub.cjs :8081)
    participant UI as React UI
    participant SV as 対象サーバ

    UI->>HB: POST /api/intercept/mode {enabled:true}
    HB-->>MP: WS INTERCEPT_MODE_CHANGED
    HB-->>UI: WS INTERCEPT_MODE

    WV->>MP: HTTP リクエスト (proxy 18080)
    Note over MP: intercept 有効 → Future で保留
    MP-->>HB: WS REQUEST_CAPTURED
    HB-->>UI: WS REQUEST_CAPTURED (履歴に保持)

    alt 編集して Forward
        UI->>HB: PATCH /api/intercept/{id} (編集内容)
        UI->>HB: POST /api/intercept/{id}/forward
        HB-->>MP: WS CMD_RESUME (modified_request)
        MP->>SV: 編集後リクエスト送信
        SV-->>MP: レスポンス
        MP-->>HB: WS RESPONSE_RECEIVED
        HB-->>UI: WS RESPONSE_RECEIVED
    else Drop
        UI->>HB: POST /api/intercept/{id}/drop
        HB-->>MP: WS CMD_DROP
        Note over MP: flow.kill() — 接続エラーを返す
    end
```

---

## コンポーネントと責務

| レイヤ | モジュール | 責務 |
|---|---|---|
| メインプロセス | `electron/main.cjs` | ウィンドウ生成、WebView 用セッション（`persist:nani-proxy`）へのプロキシ適用、CSP ヘッダ付与、mitmproxy の spawn と taskkill、ポート設定の読み書き |
| 通信ハブ | `electron/hub.cjs` | `127.0.0.1:8081` で HTTP+WS を提供。`/ws/ui`（UI 複数）と `/ws/proxy`（mitmproxy 単一）を中継。REST で intercept モード・forward/drop/patch・Repeater・Crawler を処理。Repeater/Crawler の外向き通信は Node 標準 http/https |
| プリロード | `electron/preload.cjs` | `contextBridge` で `electronAPI`（ポート取得/保存、バックエンド再起動、CSP 更新）だけをレンダラーに公開 |
| レンダラー | `src/` (React + Zustand) | UI 全体。`/ws/ui` でイベント受信、REST で操作送信。`store.ts` が WebSocket 接続と状態遷移を管理 |
| プロキシ起動 | `backend/run_proxy.py` | `mitmdump` を起動し `mitm_addon.py` を読み込む。`--parent-pid` を psutil で監視し、親 Electron 終了時に自動終了 |
| プロキシアドオン | `backend/mitm_addon.py` | リクエスト捕捉・保留（asyncio Future）・編集適用・Drop。レスポンスの `X-Frame-Options` / `CSP` を除去。ハブと `/ws/proxy` で接続（切断時は Fail-Open で素通し） |

---

## 設計上のポイント

- **プロセス寿命**: ハブはメインプロセス内で動くためアプリ終了と同時に停止。mitmproxy は親 PID を監視し、親が死ねば `os._exit(0)` で自動終了する二重防御。
- **Fail-Open**: ハブ未接続やインターセプト OFF のとき、mitmproxy はリクエストをブロックせず素通しさせ、ブラウザのフリーズを防ぐ。
- **ループバックのプロキシ化**: Chromium は既定でループバック宛てをプロキシ除外するため、`proxyBypassRules: '<-loopback>'` で解除し、ローカル対象もインターセプト可能にしている。
- **CSP の connect-src**: ポート変更後も再接続できるよう、`http(s)`/`ws` のループバックを任意ポートで許可している。
- **オリジン制限**: ハブの CORS / WS は `localhost` / `127.0.0.1` / `null`（file://）のみ許可し、外部オリジンを拒否。
