import asyncio
import json
import uuid
import logging
import os
from typing import Dict, Optional
from mitmproxy import http
import websockets

# Get API port from environment variable (set by run_proxy.py) or use default
API_PORT = int(os.environ.get('API_PORT', 8081))

#  localhost ではなく 127.0.0.1 を指定 (WindowsでのIPv6遅延回避)
BACKEND_URL = f"ws://127.0.0.1:{API_PORT}/ws/proxy"

# ツール自身の通信（除外対象）
IGNORE_HOSTS = ["localhost", "127.0.0.1"]
IGNORE_PORTS = [5173, API_PORT]

# 表示用の最大ボディサイズ（例: 100KB）
MAX_DISPLAY_BODY_SIZE = 100 * 1024

class InterceptAddon:
    def __init__(self):
        self.ws: Optional[websockets.WebSocketClientProtocol] = None
        self.pending_flows: Dict[str, asyncio.Future] = {}
        self.intercept_enabled = False
        self.running_loop = False
        self._send_queue = asyncio.Queue()
        print("[mitm_addon] Initialized. Waiting for startup...")

    def running(self):
        self.running_loop = True
        print(f"[mitm_addon] Starting connection loop to {BACKEND_URL}...")
        asyncio.create_task(self._connection_loop())

    async def _connection_loop(self):
        while self.running_loop:
            try:
                print(f"[mitm_addon] Connecting to {BACKEND_URL}...")
                # ping_interval=None で切断判定を緩くする（または適切に設定）
                async with websockets.connect(BACKEND_URL, ping_interval=20, ping_timeout=20) as ws:
                    self.ws = ws
                    print("[mitm_addon] !!! Connected to backend !!!")
                    
                    # 再接続時に、溜まっていた送信キューをクリアするか、再送するか
                    # ここでは古いキューは破棄してリセットする
                    while not self._send_queue.empty():
                        try:
                            self._send_queue.get_nowait()
                        except asyncio.QueueEmpty:
                            break

                    consumer = asyncio.create_task(self._consumer_handler(ws))
                    producer = asyncio.create_task(self._producer_handler(ws))
                    
                    done, pending = await asyncio.wait(
                        [consumer, producer],
                        return_when=asyncio.FIRST_COMPLETED,
                    )
                    for task in pending:
                        task.cancel()
                        
            except Exception as e:
                print(f"[mitm_addon] Connection lost/failed: {e}. Retrying in 3s...")
            
            finally:
                # 切断されたら、待機中のリクエストを全て解放する（フリーズ防止）
                self.ws = None
                self._release_all_pending_flows()
                await asyncio.sleep(3)

    def _release_all_pending_flows(self):
        """接続切れの際に、待機中のリクエストを強制的に通す（ブラウザのフリーズ防止）"""
        if not self.pending_flows:
            return
        
        print(f"[mitm_addon] Releasing {len(self.pending_flows)} pending flows due to disconnect.")
        for request_id, future in list(self.pending_flows.items()):
            if not future.done():
                # Noneをセットして「何もしないで通す」扱いに
                future.set_result({"action": "forward"}) 
        self.pending_flows.clear()

    async def _producer_handler(self, ws):
        while True:
            msg = await self._send_queue.get()
            try:
                await ws.send(json.dumps(msg))
            except Exception as e:
                print(f"[mitm_addon] Send error: {e}")
                # 送信エラー時はキューに戻さず、ループを抜けて再接続を促す
                break

    async def _consumer_handler(self, ws):
        try:
            async for message in ws:
                try:
                    data = json.loads(message)
                    msg_type = data.get("type")
                    
                    if msg_type == "CMD_RESUME":
                        req_id = data.get("id")
                        if req_id in self.pending_flows:
                            future = self.pending_flows[req_id]
                            if not future.done():
                                future.set_result(data)
                                print(f"[mitm_addon] Resumed request {req_id}")

                    elif msg_type == "CMD_DROP":
                        req_id = data.get("id")
                        if req_id in self.pending_flows:
                            future = self.pending_flows[req_id]
                            if not future.done():
                                # Resolve with drop action so request responds immediately.
                                future.set_result({"action": "drop"})
                                print(f"[mitm_addon] Dropping request {req_id}")
                                
                    elif msg_type == "INTERCEPT_MODE_CHANGED":
                        payload = data.get("payload", {})
                        self.intercept_enabled = payload.get("enabled", False)
                        print(f"[mitm_addon] Intercept enabled: {self.intercept_enabled}")
                        
                        # インターセプトがオフになった場合、保留中のリクエストをすべて解放する
                        if not self.intercept_enabled:
                            self._release_all_pending_flows()

                except Exception as e:
                    print(f"[mitm_addon] Message handle error: {e}")
        except Exception as e:
            print(f"[mitm_addon] Consumer connection closed: {e}")
            raise

    def _should_ignore(self, flow: http.HTTPFlow) -> bool:
        # Only ignore requests to the tool's own services (Vite dev server, API server)
        if flow.request.host in IGNORE_HOSTS and flow.request.port in IGNORE_PORTS:
            return True
        return False

    async def request(self, flow: http.HTTPFlow):
        if self._should_ignore(flow):
            return

        # プロキシ通過時も強制的に圧縮を無効化して、二重解凍事故を防ぐ
        flow.request.headers["Accept-Encoding"] = "identity"

        # WS未接続時はブロックせずに通す（Fail Open）
        if not self.ws or not self.intercept_enabled:
            return

        request_id = str(uuid.uuid4())
        flow.metadata["request_id"] = request_id
        
        # ボディの取得とトリミング
        raw_body = flow.request.get_text(strict=False) or ""
        display_body = raw_body
        if len(display_body) > MAX_DISPLAY_BODY_SIZE:
            display_body = display_body[:MAX_DISPLAY_BODY_SIZE] + "\n...[TRUNCATED TOO LARGE]..."

        payload = {
            "id": request_id,
            "method": flow.request.method,
            "url": flow.request.url,
            "headers": dict(flow.request.headers.items()),
            "body": display_body, # UIには制限したデータを送る
            "pending": True
        }

        loop = asyncio.get_running_loop()
        future = loop.create_future()
        self.pending_flows[request_id] = future

        print(f"[mitm_addon] Intercepting {flow.request.url}")

        await self._send_queue.put({
            "type": "REQUEST_CAPTURED",
            "payload": payload
        })

        try:
            # タイムアウト待機（120秒）
            result_data = await asyncio.wait_for(future, timeout=120)
            
            action = result_data.get("action", "forward")
            modified_data = result_data.get("modified_request", {})

            if action == "drop":
                # Drop the request outright: kill the connection and return
                # nothing. The browser simply gets a connection error
                # (same semantics as Burp's Drop). No block/error page.
                print(f"[mitm_addon] Dropped {request_id}")
                flow.kill()
                return

            if action == "forward" and modified_data:
                # 編集適用
                if "method" in modified_data:
                    flow.request.method = modified_data["method"]
                if "url" in modified_data:
                    try:
                        flow.request.url = modified_data["url"]
                    except: pass
                if "headers" in modified_data:
                    flow.request.headers.clear()
                    for k, v in modified_data["headers"].items():
                        flow.request.headers[k] = v
                if "body" in modified_data:
                    flow.request.text = modified_data["body"]
                    
        except asyncio.TimeoutError:
            print(f"[mitm_addon] Timeout for {request_id}, forwarding by default")
        except Exception as e:
            print(f"[mitm_addon] Error processing request {request_id}: {e}")
        finally:
            self.pending_flows.pop(request_id, None)

    async def response(self, flow: http.HTTPFlow):
        if flow.request.host in IGNORE_HOSTS and flow.request.port in IGNORE_PORTS:
            return

        # セキュリティヘッダー削除
        flow.response.headers.pop("X-Frame-Options", None)
        flow.response.headers.pop("Content-Security-Policy", None)
        flow.response.headers.pop("Frame-Options", None)

        if not self.ws:
            return

        request_id = flow.metadata.get("request_id")
        # IDがないリクエスト（除外された静的ファイル等）はレスポンスも無視
        if not request_id:
            return
        
        content_type = flow.response.headers.get("content-type", "").lower()
        is_binary = any(x in content_type for x in ["image/", "video/", "application/octet-stream"])
        
        raw_body = None if is_binary else flow.response.get_text(strict=False)
        display_body = raw_body
        if display_body and len(display_body) > MAX_DISPLAY_BODY_SIZE:
            display_body = display_body[:MAX_DISPLAY_BODY_SIZE] + "\n...[TRUNCATED TOO LARGE]..."
        
        await self._send_queue.put({
            "type": "RESPONSE_RECEIVED",
            "payload": {
                "id": str(uuid.uuid4()),
                "requestId": request_id,
                "status_code": flow.response.status_code,
                "headers": dict(flow.response.headers.items()),
                "body": display_body,
            }
        })

addons = [
    InterceptAddon()
]