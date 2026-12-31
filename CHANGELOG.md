# Changelog

本プロジェクトの主な変更点を記録します。書式は [Keep a Changelog](https://keepachangelog.com/ja/1.1.0/) に準拠し、バージョンは [Semantic Versioning](https://semver.org/lang/ja/) に従います。

過去バージョンの詳細は Git タグおよび [Releases](https://github.com/iroha999/NANI-TOOL/releases) を参照してください。

## [Unreleased]

### Removed
- 未使用のデバッグ用 REST エンドポイント `GET /internal/debug/intercepts` を削除（フロント・テストいずれからも参照なし）。

### Docs
- `CHANGELOG.md` を追加。
- README のバージョン表記を 2.1.2 に更新。

## [2.1.2] - 2026-12-31

### Added
- インストーラー（NSIS）の新デザイン: 紫×青の落ち着いた流線形グラフィック。Welcome/Finish ページの縦帯とヘッダ用 BMP を追加。
- 依存なしのアート生成スクリプト `scripts/gen-installer-art.cjs`（`npm run gen:installer-art`）。
- Windows インストーラのリリース用ワークフロー `.github/workflows/release.yml`。タグ push（`v*`）で GitHub Release を自動作成し `.exe` を添付、手動実行で Artifact として出力。
- 構成図ドキュメント `Docs/ARCHITECTURE.md`（全体図・インターセプトのシーケンス図・コンポーネント責務表）。README から参照。

### Changed
- GitHub Actions を v7 系に更新（Node 24 ランタイム、Node 20 廃止警告を解消）: `checkout` / `setup-node` / `setup-python` / `upload-artifact`。
- README のアーキテクチャ節のアスキー図を `Docs/ARCHITECTURE.md` へのリンクに置換。

## [2.1.1] - 以前のリリース

- 詳細は [Releases](https://github.com/iroha999/NANI-TOOL/releases) および Git タグ `v2.1.1` を参照。

## [2.1.0] - 以前のリリース

- 詳細は Git タグ `v2.1.0` を参照。

[Unreleased]: https://github.com/iroha999/NANI-TOOL/compare/v2.1.2...HEAD
[2.1.2]: https://github.com/iroha999/NANI-TOOL/releases/tag/v2.1.2
[2.1.1]: https://github.com/iroha999/NANI-TOOL/releases/tag/v2.1.1
[2.1.0]: https://github.com/iroha999/NANI-TOOL/releases/tag/v2.1.0
