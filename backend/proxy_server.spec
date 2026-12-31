# -*- mode: python ; coding: utf-8 -*-
#
# NANI-TOOL プロキシ(mitmproxy ベース)を単一 exe 化する PyInstaller spec。
# 配布ビルドで Electron から `bin/proxy_server.exe` として起動される
# (electron-builder の extraResources: backend/dist -> bin)。
#
# mitmproxy はアドオン/コンテンツビューを動的 import するため、collect_all と
# collect_submodules で依存(データ・隠れ import)をまとめて取り込む。
# アドオン本体(mitm_addon.py)は onefile 展開先(_MEIPASS)直下に同梱し、
# run_proxy.py の resource_path("mitm_addon.py") で解決される。

from PyInstaller.utils.hooks import collect_all, collect_submodules

datas, binaries, hiddenimports = collect_all('mitmproxy')
hiddenimports += collect_submodules('mitmproxy')

# mitm_addon.py は mitmdump に「スクリプト」として動的ロードされるため、
# その import(websockets)は run_proxy.py の静的解析に現れない。明示的に取り込む。
ws_datas, ws_binaries, ws_hiddenimports = collect_all('websockets')
datas += ws_datas
binaries += ws_binaries
hiddenimports += ws_hiddenimports + collect_submodules('websockets')

# アドオン本体を _MEIPASS 直下へ
datas += [('mitm_addon.py', '.')]

a = Analysis(
    ['run_proxy.py'],
    pathex=[],
    binaries=binaries,
    datas=datas,
    hiddenimports=hiddenimports,
    hookspath=[],
    hooksconfig={},
    runtime_hooks=[],
    excludes=[],
    noarchive=False,
    optimize=0,
)
pyz = PYZ(a.pure)

exe = EXE(
    pyz,
    a.scripts,
    a.binaries,
    a.datas,
    [],
    name='proxy_server',
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=True,
    upx_exclude=[],
    runtime_tmpdir=None,
    console=True,
    disable_windowed_traceback=False,
    argv_emulation=False,
    target_arch=None,
    codesign_identity=None,
    entitlements_file=None,
)
