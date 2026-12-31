from mitmproxy.tools.main import mitmdump
import sys
import os
import datetime
import argparse 
import threading 
import psutil 
import time

# ログ設定関数
def setup_logging():
    user_dir = os.path.expanduser("~")
    log_dir = os.path.join(user_dir, ".nani-tool", "logs")
    os.makedirs(log_dir, exist_ok=True)
    
    log_file = os.path.join(log_dir, "proxy_server.log")
    
    sys.stdout = open(log_file, "a", encoding="utf-8", buffering=1)
    sys.stderr = sys.stdout
    
    print(f"--- Proxy Server Started at {datetime.datetime.now()} ---")

# 親プロセス監視機能
def start_watchdog(parent_pid):
    def watchdog():
        try:
            parent = psutil.Process(parent_pid)
            parent.wait()
        except (psutil.NoSuchProcess, psutil.AccessDenied):
            pass
        
        print(f"Parent process {parent_pid} died. Exiting...")
        os._exit(0)

    thread = threading.Thread(target=watchdog, daemon=True)
    thread.start()

# PyInstallerで実行時のパス解決用
def resource_path(relative_path):
    if hasattr(sys, '_MEIPASS'):
        return os.path.join(sys._MEIPASS, relative_path)
    return os.path.join(os.path.abspath("."), relative_path)

if __name__ == "__main__":
    # ログ設定を適用
    setup_logging()

    # 引数解析
    parser = argparse.ArgumentParser()
    parser.add_argument("--parent-pid", type=int, help="PID of the parent process to monitor")
    parser.add_argument("--port", type=int, default=18080, help="Port to run the proxy server on")
    parser.add_argument("--api-port", type=int, default=8081, help="Port of the API server for WebSocket connection")
    # mitmdump用の引数と競合しないよう known_args のみ取得
    args, unknown_args = parser.parse_known_args()

    if args.parent_pid:
        print(f"Starting watchdog for parent PID: {args.parent_pid}")
        start_watchdog(args.parent_pid)

    # Set API_PORT environment variable for mitm_addon.py
    os.environ['API_PORT'] = str(args.api_port)
    print(f"Setting API_PORT environment variable: {args.api_port}")

    print(f"Starting proxy server on port: {args.port}")

    try:
        # アドオンファイルのパスを解決
        # backendフォルダがない場合も対応
        addon_path = resource_path("backend/mitm_addon.py")
        if not os.path.exists(addon_path):
            # フラット化されている場合
            addon_path = resource_path("mitm_addon.py")
            if not os.path.exists(addon_path):
                print("Error: Addon file not found")
                raise FileNotFoundError(f"Addon file not found.")

        print(f"Loading addon from: {addon_path}")

        # 引数を構築
        mitm_args = [
            "-s", addon_path,
            "--listen-port", str(args.port),
            "--ssl-insecure" # 証明書エラー無視などが必要な場合
        ]

        mitmdump(mitm_args)
    except Exception as e:
        print(f"Fatal Error in proxy main: {e}")