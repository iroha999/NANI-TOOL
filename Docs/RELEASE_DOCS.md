# NANI TOOL リリース手順書

**対象:** 開発担当者
**内容:** バージョン更新からインストーラー作成、GitHubリリースまでの手順

-----

## 0\. 自動ビルド（GitHub Actions）

手動ビルドの代わりに、GitHub Actions でインストーラを生成できます（[.github/workflows/release.yml](../.github/workflows/release.yml)）。

- **タグ push（`v*`）**: `windows-latest` でバックエンド（PyInstaller）→ フロント → `electron-builder --win nsis` を実行し、**GitHub Release を自動作成**して `NANI TOOL Setup <バージョン>.exe` を添付します（ハイフンを含むタグはプレリリース扱い）。

  ```bash
  git tag v2.1.1
  git push origin main --tags
  ```

- **手動実行（workflow_dispatch）**: GitHub の **Actions → Release (Windows installer) → Run workflow** から実行すると、インストーラを **Artifact** としてアップロードします（Release は作らず、画面確認用に使えます）。

> 署名は行っていないため、配布時は SmartScreen 警告が出ます（下記 5 章の注意参照）。以降の手動手順はローカルで細かく確認したい場合や mac/Linux 版が必要な場合に使用してください。

-----

## 1\. 事前確認

作業を始める前に、以下の環境が整っているか確認してください。

  * **Node.js**: 20 以上（Vite 8 の要件）。`npm install` 済みであること。ツールチェーンは Electron 45 / electron-builder 26 / Vite 8（Rolldown）。
  * **Python**: 3.12 を推奨。仮想環境（`backend/.venv`、`py -3.12 -m venv` で作成）に `pip install -r backend/requirements.txt` と `pip install pyinstaller` が完了していること。3.13/3.14 は mitmproxy 依存の wheel 都合で非推奨。
  * **Git**: リポジトリがクリーンな状態（未コミットの変更がない状態）であること。

-----

## 2\. バージョン更新

リリースするバージョン番号を決定し、設定ファイルを更新します。

1.  **`package.json` を編集**
    ```json
    {
      "name": "nani-tool",
      "version": "1.0.0-beta.1",  <-- ここを更新
      ...
    }
    ```
      * ベータ版の場合: `1.0.0-beta.1`, `1.0.0-beta.2` ...
      * 正式版の場合: `1.0.0`, `1.0.1` ...

-----

## 3\. クリーンアップ & ビルド実行

古いビルドファイルの影響を避けるため、一度削除してから再生成します。
以下のコマンドを **Git Bash** または **ターミナル** で順番に実行してください。

### 3-1. クリーンアップ

```bash
rm -rf dist release build backend/dist backend/build
```

### 3-2. 検証（型チェック / Lint / テスト）

ビルド前に中核ロジックの自動テストと静的チェックを通します。

```bash
npm run typecheck
npm run lint
npm test
```

### 3-3. フロントエンドのビルド

```bash
npm run build
```

### 3-4. Pythonバックエンドのビルド (exe化)

**重要:** 仮想環境に入った状態で実行してください（`source backend/.venv/Scripts/activate`）。
通信ハブ（旧 FastAPI）は Electron メインプロセス内の Node 実装（`electron/hub.cjs`）に統合済みのため、
Python 側でビルドするのは **mitmproxy (`proxy_server`) のみ** です（`api_server` は不要になりました）。
ビルド定義 `backend/proxy_server.spec` はリポジトリに追跡されています（再現性のため）。この spec は
mitmproxy の依存を `collect_all`/`collect_submodules` でまとめて取り込み、アドオン本体
（`mitm_addon.py`）を単一 exe 内（`_MEIPASS` 直下）に同梱します。アドオンが import する
`websockets` は mitmdump にスクリプトとして動的ロードされ静的解析に現れないため、spec 側で
明示的に収集しています。

**重要:** `backend` ディレクトリ内で実行してください。

```bash
cd backend
# 追跡済みの spec を使ってビルド（--noconfirm で既存 dist を上書き）
pyinstaller --clean --noconfirm --distpath dist --workpath build proxy_server.spec
```

ビルド後、`backend/dist/proxy_server.exe`（単一 exe）が生成されます。Electron 側はこれを
`extraResources`（`backend/dist` → `resources/bin`）で同梱し、本番時は `resources/bin/proxy_server.exe`
として起動します。

### 3-5. インストーラー作成 (Electron)

**重要:** プロジェクトルートに戻って実行してください。

```bash
cd ..
npx electron-builder --win
npx electron-builder --linux
npx electron-builder --mac
```

**確認事項:**

  * `release` フォルダ内に `NANI TOOL Setup <バージョン>.exe` が生成されていること。
  * 生成されたexeを起動し、エラーが出ずに画面が表示されること。

-----

## 4\. Gitタグ付け

ビルドが成功したら、その時点のソースコードをGitに記録します。

```bash
# 変更をコミット
git add package.json
git commit -m "Bump version to <バージョン番号>"

# タグを作成
git tag v<バージョン番号>
# 例: git tag v1.0.0-beta.1

# リモートへプッシュ
git push origin main --tags
```

-----

## 5\. GitHub リリース作成

1.  GitHubリポジトリの **[Releases]** ページへ移動。
2.  **[Draft a new release]** をクリック。
3.  **Choose a tag**: プッシュしたタグ（例: `v1.0.0-beta.1`）を選択。
4.  **Release title**: `v1.0.0 Beta 1` などを入力。
5.  **Description**: 以下のテンプレートを使用してください。
6.  **Attach binaries**: `release` フォルダ内の `.exe` ファイルをアップロード。
7.  **Set as a pre-release**: ベータ版の場合はチェックを入れる。
8.  **[Publish release]** をクリック。

### 説明文テンプレート (Description)

```markdown
v1.0.0 Beta 1 - Initial Public Release 🎉

**NANI TOOL** の最初のパブリックベータ版 (v1.0.0-beta.1) を公開しました！
Webアプリケーション診断（ペネトレーションテスト）のための統合型プロキシツールです。

### ✨ 主な機能
* **🔍 HTTP/HTTPS Proxy & Intercept**: ブラウザ通信のキャプチャ・改ざん
* **🔄 Repeater**: リクエストの複製・再送信テスト
* **📡 REST API Tester**: 手動リクエスト作成クライアント
* **🌳 Page Tree**: サイト構造の可視化

### 📦 インストール方法
下の **Assets** から `NANI TOOL Setup 1.0.0-beta.1.exe` をダウンロードしてください。

#### ⚠️ Windowsでの実行時の注意
署名未実施のため、Windows Defender SmartScreenの警告が出る場合があります。「詳細情報」→「実行」をクリックしてください。

### 🛡️ 免責事項
このツールは許可されたシステムへの診断目的でのみ使用してください。
```

-----

## 6\. トラブルシューティング

  * **ビルド時に `icon` エラーが出る**: `build/icon.ico` が正しいICO形式か確認してください（PNGの拡張子を変えただけではNG）。
  * **起動時に `FileNotFoundError: Addon file not found`**: `backend/proxy_server.spec` の `datas` に `('mitm_addon.py', '.')` が含まれているか確認してください（単一 exe 内の `_MEIPASS` 直下にアドオンを同梱します）。
  * **起動直後に `ModuleNotFoundError`（例: `websockets`）**: アドオン（`mitm_addon.py`）が import するモジュールは mitmdump にスクリプトとして動的ロードされ、PyInstaller の静的解析に現れません。`proxy_server.spec` で `collect_all`/`collect_submodules` により明示的に収集してください。
  * **UI が Backend Offline のまま**: 通信ハブは Electron メインプロセス内（`electron/hub.cjs`）で動きます。別アプリが API ポート（既定 `8081`）を使用していないか確認してください。
  * **画面が真っ白**: `vite.config.ts` に `base: './'` が設定されているか確認してください。