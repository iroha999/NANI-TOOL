# NANI TOOL

[![CI](https://github.com/iroha999/NANI-TOOL/actions/workflows/ci.yml/badge.svg)](https://github.com/iroha999/NANI-TOOL/actions/workflows/ci.yml)

統合型 HTTP プロキシ診断ツール — ペネトレーションテスト向けのワンスクリーン UI ツール。

NANI TOOL は、Burp Suite のようなプロキシ診断ワークフローを、1 画面で完結するシンプルな UI で提供するデスクトップアプリです。ブラウザ通信のキャプチャ・インターセプト・編集・再送信に加え、ページ内リンクのクロールや手動 API テストを行えます。フロントエンドは React + TypeScript + Electron で構成し、UI とプロキシを仲介する通信ハブは Electron メインプロセス内の Node 実装（`electron/hub.cjs`）、プロキシエンジンは Python の mitmproxy です。

> **用途に関する注意**
> 本ツールは、自身が管理する環境、または**明示的に許可されたシステム**に対する防御的なセキュリティ診断・デバッグ目的でのみ使用してください。許可のないシステムへの使用は法令違反となる可能性があります。

---

## ✨ 主な機能

- 🔍 **HTTP/HTTPS プロキシ**: アプリ内ブラウザの通信を mitmproxy 経由で透過的にキャプチャし、ログに記録
- ✋ **インターセプト**: リクエストを保留し、ヘッダー・ボディ・メソッド・URL をリアルタイムに編集して Forward / Drop
- 🔄 **Repeater**: 選択したリクエストをタブ単位で複製・編集・再送信し、レスポンスを比較
- 📡 **REST API テスター**: メソッド・URL・ヘッダー・ボディを指定して手動でリクエストを送信
- 🌳 **ページツリー**: キャプチャしたリクエストをホスト → パス階層で可視化
- 🕸️ **Crawler**: 現在表示中のページからリンク (`<a>`) を抽出し、アプリ内ブラウザ上で該当リンクをハイライト
- 📝 **Activity Log**: メソッド / URL / ステータス / サイズ / 所要時間を時系列で記録（仮想スクロール対応）
- 🖥️ **Electron デスクトップアプリ**: アプリ内ブラウザ (WebView) を内蔵し、プロキシ設定不要で利用可能

---

## 🏗️ アーキテクチャ

2 プロセス構成です。通信ハブ（UI とプロキシの中継／REST）は Electron メインプロセス内の Node 実装として動作し、プロキシエンジンである mitmproxy のみを子プロセスとして起動・管理します。

```
┌───────────────────────── Electron (main.cjs) ─────────────────────────┐
│  ウィンドウ / IPC / WebViewプロキシ設定 / CSP / 子プロセス管理         │
│  ┌──────────────────────────────────────────────────────────────┐    │
│  │ Hub (Node, hub.cjs) : WS /ws/ui・/ws/proxy + REST  port 8081  │    │
│  └──────────────▲───────────────────────────────▲───────────────┘    │
└─────────────────┼──────────────────────────────┼─ spawn ──────────────┘
                  │ WS /ws/ui + REST              │ WS /ws/proxy
        ┌─────────┴──────────────┐        ┌───────┴─────────┐
        │ レンダラー (React)      │        │ mitmproxy        │
        │ UI / WebView(アプリ内)  │─proxy─▶│ (proxy_server)   │
        └────────────────────────┘ Rules  │  port 18080      │
                                           └──────────────────┘
```

- **アプリ内ブラウザ (WebView)** の通信は `127.0.0.1:18080` の mitmproxy 経由に設定され、インターセプト対象になります。
- **mitmproxy アドオン** (`mitm_addon.py`) が捕捉したリクエストを `127.0.0.1:8081` の Node ハブへ WebSocket (`/ws/proxy`) で中継します。
- **レンダラー (UI)** は Node ハブと WebSocket (`/ws/ui`) および REST で通信し、インターセプトの編集・Forward/Drop、Repeater、Crawler を実行します。
- ハブは Electron メインプロセス内で動くため、アプリ終了時に同時に停止します。mitmproxy は親 (Electron) の PID を監視し、親の終了時に自動終了します。
- Repeater / Crawler の外向き HTTP リクエストはハブ（Node 標準の http/https）が送信します。

---

## 🚀 クイックスタート

### 前提条件

- **Node.js** 20 以上（Vite 8 の要件。20.19+ または 22.12+ 推奨）
- **Python** 3.12 を推奨（`backend/.venv` 用）
  - `mitmproxy==10.4.2` とその依存（`msgpack` / `zstandard` / `cffi`）は 3.12 ならビルド済み wheel が揃い、コンパイラ不要でインストールできます。
  - 3.13 / 3.14 では一部依存に wheel が無く、ソースビルド（MSVC C++ Build Tools）が必要になり失敗しやすいため非推奨です。
- **npm**（または互換のパッケージマネージャ）

### セットアップ

```bash
# リポジトリを取得
git clone https://github.com/MBSD-2025-BGHK/NANI-TOOL.git
cd NANI-TOOL

# フロントエンド依存をインストール
npm install

# Python 仮想環境を作成して依存をインストール（Python 3.12 推奨）
# Windows（py ランチャーでバージョンを明示）:
py -3.12 -m venv backend/.venv
backend/.venv/Scripts/activate
# macOS / Linux:
# python3.12 -m venv backend/.venv
# source backend/.venv/bin/activate
pip install -r backend/requirements.txt
```

### 起動（開発モード）

Electron アプリとして起動すると、通信ハブ（Node, アプリ内）と mitmproxy も自動で立ち上がります。

```bash
npm run dev:electron
```

フロントエンドのみを個別に起動する場合:

```bash
npm run dev          # Vite 開発サーバ (http://localhost:5173)
```

---

## 🧭 基本的な使い方

1. `npm run dev:electron` でアプリを起動する。
2. ツールバーの **Intercept ON** を押してインターセプトを有効化する。
3. アプリ内ブラウザの URL バーに対象サイトを入力して開く。
4. 保留されたリクエストが **Page Tree** / **Request Editor** に表示される。
5. 必要に応じてヘッダー・ボディ・メソッド・URL を編集し、**Forward** または **Drop**。
6. **Response Viewer** でレスポンスを、**Activity Log** で全イベントを確認する。

- **Repeater**: Request Editor の「Send to Repeater」から送り、タブ上で編集・再送信。
- **REST API テスター**: 右ペインの「REST API」タブで、任意のメソッド/URL/ヘッダー/ボディを送信。
- **Crawler**: 左ペインの「Crawler」タブでページ内リンクを抽出し、アプリ内ブラウザ上でハイライト表示。
- **ポート設定**: Settings からポートを変更可能（既定: API `8081` / Proxy `18080`）。

### 外部ブラウザでキャプチャする場合（任意）

アプリ内ブラウザではなく Chrome/Firefox 等の通信をキャプチャしたい場合は、ブラウザ側でプロキシ (FoxyProxy 等) を設定します。

- **Proxy IP**: `127.0.0.1`
- **Port**: `18080`（mitmproxy の既定ポート。Settings で変更した場合はその値）
- **Type**: `HTTP`

HTTPS を復号するには、mitmproxy の CA 証明書をブラウザ/OS に信頼させる必要があります。

---

## 📁 プロジェクト構成

```
NANI-TOOL/
├── backend/                  # Python バックエンド（プロキシのみ）
│   ├── mitm_addon.py         # mitmproxy アドオン（キャプチャ/インターセプト）
│   ├── run_proxy.py          # mitmproxy 起動（PyInstaller エントリ / 親PID監視）
│   ├── proxy_server.spec     # PyInstaller ビルド定義（単一 exe 化・追跡対象）
│   └── requirements.txt      # Python 依存（mitmproxy / websockets / psutil / pyinstaller）
├── electron/
│   ├── main.cjs              # Electron メインプロセス（子プロセス管理 / WebViewプロキシ / CSP）
│   ├── hub.cjs               # 通信ハブ（Node）：WS /ws/ui・/ws/proxy + REST（repeater / crawler）
│   ├── hub.test.cjs          # 通信ハブのテスト（Vitest）
│   └── preload.cjs           # プリロード（contextBridge で electronAPI を公開）
├── src/                      # フロントエンド (React + TypeScript)
│   ├── components/           # UI コンポーネント
│   │   ├── Toolbar.tsx         # インターセプト切替 / Reset / Settings
│   │   ├── PageTree.tsx        # ページツリー + Crawler
│   │   ├── BrowserPreview.tsx  # アプリ内ブラウザ (WebView)
│   │   ├── RequestEditor.tsx   # リクエスト編集 / Forward・Drop
│   │   ├── ResponseViewer.tsx  # レスポンス表示
│   │   ├── Repeater.tsx        # Repeater
│   │   ├── RestApiTool.tsx     # REST API テスター
│   │   ├── ActivityLog.tsx     # イベントログ
│   │   ├── StatusBar.tsx       # ステータスバー
│   │   ├── Settings.tsx        # 設定（ポート）
│   │   └── WelcomeScreen.tsx   # 起動画面
│   ├── store/store.ts        # Zustand ストア（状態管理 + WebSocket）
│   ├── store/store.test.ts   # ストアの状態遷移テスト（Vitest）
│   ├── types.ts              # 型定義
│   ├── App.tsx               # レイアウト
│   └── vite-env.d.ts         # electronAPI 型定義
├── Docs/RELEASE_DOCS.md      # リリース/ビルド手順
├── package.json
├── vite.config.ts / vitest.config.ts / tsconfig*.json / tailwind.config.js / eslint.config.js
└── README.md
```

> ビルド成果物 (`dist/`, `release/`, `backend/dist/`, `backend/build/`) は `.gitignore` 対象です。PyInstaller のビルド定義 `backend/proxy_server.spec` はビルド再現性のため追跡しています。配布ビルドの手順は [Docs/RELEASE_DOCS.md](Docs/RELEASE_DOCS.md) を参照してください。

---

## 🛠️ 技術スタック

| 区分 | 使用技術 |
|---|---|
| フロントエンド | React 19 / TypeScript 5 / Vite 8（Rolldown ベース）/ Zustand / Tailwind CSS / react-resizable-panels / react-virtuoso / lucide-react |
| 通信ハブ | Node（Electron メインプロセス内）/ ws（WebSocket）/ 標準 http・https（repeater・crawler の外向き通信） |
| プロキシ | Python 3.12 / mitmproxy / websockets |
| デスクトップ | Electron 45 / electron-builder 26 |
| プロセス管理 | tree-kill / psutil（親PID監視） |
| テスト | Vitest |

---

## 📜 開発用コマンド

```bash
npm run dev            # Vite 開発サーバ
npm run dev:electron   # Electron + バックエンド一括起動
npm run build          # 型チェック + フロントエンドビルド
npm run typecheck      # TypeScript 型チェック
npm run lint           # ESLint
npm test               # Vitest（単発実行）
npm run test:watch     # Vitest（ウォッチ）
```

### テスト

通信ハブ（`electron/hub.cjs`）とストア（`src/store/store.ts`）の中核ロジックを [Vitest](https://vitest.dev/) で検証します。

- `electron/hub.test.cjs`: ハブを実際に起動し、REST（インターセプトモード / repeater / crawler）・CORS・スキームガード・WebSocket（接続同期 / リクエスト捕捉 / forward・drop・patch）・リンク抽出を検証。
- `src/store/store.test.ts`: Zustand ストアの純粋な状態遷移（リクエスト/レスポンス管理、選択遷移、ポート設定、Repeater タブ、リセット）を検証。

いずれも外部サーバやブラウザ DOM に依存せず、Node 環境で完結します。

```bash
npm test
```

これらのチェック（`typecheck` / `lint` / `test` / `build`）は、PR および `main`・`develop` への push 時に GitHub Actions（[.github/workflows/ci.yml](.github/workflows/ci.yml)）で自動実行されます。

配布用インストーラーのビルド手順は [Docs/RELEASE_DOCS.md](Docs/RELEASE_DOCS.md) を参照してください。

---

## 🐛 トラブルシューティング

- **Backend Offline と表示される**: 通信ハブ (既定 `8081`) が起動しているか確認。別アプリがポートを使用している場合は Settings で変更。
- **通信がキャプチャされない**: アプリ内ブラウザを使用しているか、外部ブラウザの場合はプロキシ (`127.0.0.1:18080`) 設定を確認。
- **HTTPS サイトが開けない**: mitmproxy の CA 証明書の信頼設定を確認。
- **終了後に Python プロセスが残る**: 通常は親PID監視で自動終了します。残る場合はタスクマネージャ等で `python` / `mitmdump` を確認してください。

---

**バージョン**: 2.0.1
