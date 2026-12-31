import { create } from 'zustand';
import { nanoid } from 'nanoid';
import type { RequestPayload, ResponsePayload, LogEntry, RepeaterTab } from '../types';

// 既定ポート・タイミング等の定数（マジックナンバーの集約）
const DEFAULT_API_PORT = 8081;
const DEFAULT_PROXY_PORT = 18080;
const WS_RECONNECT_DELAY_MS = 3000;   // WebSocket切断時の再接続間隔
const ERROR_AUTO_CLEAR_MS = 3000;     // エラーメッセージの自動消去までの時間
const MAX_LOG_ENTRIES = 200;          // Activity Log の保持上限

interface AppState {
  interceptEnabled: boolean;
  requests: RequestPayload[];
  responses: ResponsePayload[];
  logs: LogEntry[];
  selectedRequestId: string | null;
  selectedResponseId: string | null;
  // ID of the request that was last forwarded/dropped (used to show its response)
  lastProcessedRequestId?: string | null;
  errorMessage: string | null;
  wsConnected: boolean;
  // Port configuration
  apiPort: number;
  proxyPort: number;
  // Current URL in BrowserPreview (for Crawler feature)
  currentBrowserUrl: string;
  // Highlighted link URL for Crawler feature (to highlight in WebView)
  highlightedLinkUrl: string | null;
  toggleIntercept: () => void;
  selectRequest: (id: string) => void;
  addLog: (entry: Omit<LogEntry, 'id' | 'timestamp'>) => void;
  addRequest: (req: RequestPayload) => void;
  addResponse: (res: ResponsePayload) => void;
  updateRequestBody: (id: string, body: string) => void;
  updateRequestHeaders: (id: string, headers: { name: string; value: string }[]) => void;
  updateRequestDetails: (id: string, method: string, url: string) => void;
  forwardIntercepted: (id: string) => Promise<void>;
  dropIntercepted: (id: string) => Promise<void>;
  // Forward/drop the next pending request in FIFO order
  forwardNextPending: () => Promise<void>;
  dropNextPending: () => Promise<void>;
  removeRequest: (id: string) => void;
  setError: (message: string | null) => void;
  setWsConnected: (connected: boolean) => void;
  setInterceptEnabled: (enabled: boolean) => void;
  //  Repeater関連
  repeaterTabs: RepeaterTab[];
  activeRepeaterTabId: string | null;
  createRepeaterTab: (request?: Partial<RequestPayload>) => void;
  closeRepeaterTab: (tabId: string) => void;
  setActiveRepeaterTab: (tabId: string) => void;
  updateRepeaterRequest: (tabId: string, updates: Partial<RepeaterTab['request']>) => void;
  sendRepeaterRequest: (tabId: string) => Promise<void>;
  // Port configuration functions
  setPorts: (apiPort: number, proxyPort: number) => void;
  restartBackend: () => Promise<{ success: boolean; error?: string }>;
  getApiBaseUrl: () => string;
  // Reset all state
  resetAll: () => void;
  resetTrigger: number;
  // Current browser URL functions
  setCurrentBrowserUrl: (url: string) => void;
  // Highlighted link URL functions
  setHighlightedLinkUrl: (url: string | null) => void;
}



// Forward/Drop の共通処理。
// 指定リクエストを backend に通知し、成功時にログ追加・lastProcessedRequestId更新・
// 選択を次の保留リクエストへ前進させる。forward/dropで差分はエンドポイントとログ種別のみ。
async function sendDecision(id: string, action: 'forward' | 'drop'): Promise<void> {
  const store = useAppStore.getState();
  const req = store.requests.find((r) => r.id === id);
  if (!req) return;
  const isForward = action === 'forward';
  try {
    const res = await fetch(`${store.getApiBaseUrl()}/api/intercept/${id}/${action}`, {
      method: 'POST',
    });
    if (res.ok) {
      store.addLog({
        type: isForward ? 'forward' : 'intercept',
        message: `${isForward ? 'Forwarded' : 'Dropped'} ${req.method} ${req.url}`,
        requestId: id,
        method: req.method,
        url: req.url,
      });
      // レスポンス表示のため直近処理IDを記録し、選択を次の保留へ前進
      useAppStore.setState((s) => ({
        lastProcessedRequestId: id,
        selectedRequestId: s.requests.find((r) => r.pending && r.id !== id)?.id || null,
      }));
    }
  } catch (err) {
    console.error(`[Store] ${action} error:`, err);
    useAppStore.getState().setError(`${isForward ? 'Forward' : 'Drop'} failed: ${err}`);
  }
}

export const useAppStore = create<AppState>((set, get) => ({
  interceptEnabled: false,
  requests: [],
  responses: [],
  logs: [],
  selectedRequestId: null,
  selectedResponseId: null,
  lastProcessedRequestId: null,
  errorMessage: null,
  wsConnected: false,
  // Port configuration defaults
  apiPort: DEFAULT_API_PORT,
  proxyPort: DEFAULT_PROXY_PORT,
  // Current browser URL
  currentBrowserUrl: '',
  // Highlighted link URL
  highlightedLinkUrl: null,
  //  Repeaterの実装
  repeaterTabs: [],
  activeRepeaterTabId: null,
  resetTrigger: 0,
  setWsConnected: (connected) => set({ wsConnected: connected }),
  setInterceptEnabled: (enabled) => set({ interceptEnabled: enabled }),
  toggleIntercept: async () => {
    const newState = !get().interceptEnabled;
    set({ interceptEnabled: newState });
    try {
      const baseUrl = get().getApiBaseUrl();
      await fetch(`${baseUrl}/api/intercept/mode`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: newState }),
      });
    } catch (err) {
      console.error('[Store] Toggle intercept error:', err);
      get().setError(`Toggle intercept failed: ${err}`);
    }
  },
  selectRequest: (id) => {
    // 以前はPending中に選択不可にしていましたが、履歴閲覧のため制限を解除します
    // const hasPending = get().requests.some((r) => r.pending);
    // if (hasPending) return;

    set((s) => {
      const req = s.requests.find((r) => r.id === id);
      return {
        selectedRequestId: id,
        // 選択されたリクエストに対応するレスポンスがあれば、それも表示対象にする
        // (なければ null にして ResponseViewer を空にするか、自動解決に任せる)
        selectedResponseId: req?.linkedResponseId || null,
      };
    });
  },
  addLog: (entry) =>
    set((s) => ({
      logs: [
        ...s.logs,
        {
          id: nanoid(),
          timestamp: new Date().toLocaleTimeString('sv-SE'),
          ...entry,
        },
      ].slice(-MAX_LOG_ENTRIES),
    })),
  addRequest: (req) => {
    // 1. ログ追加の判定用フラグ
    let isNewRequest = false;

    set((s) => {
      const existing = s.requests.find((r) => r.id === req.id);
      
      // --- 既存リクエストの更新 ---
      if (existing) {
        // console.log を削除して負荷軽減
        const updated = s.requests.map((r) => (r.id === req.id ? { ...r, ...req } : r));
        
        if (req.pending) {
             return { requests: updated, selectedRequestId: req.id };
        }

        const explicit = s.selectedRequestId;
        const firstPending = updated.find((r) => r.pending) || null;
        return {
          requests: updated,
          selectedRequestId: explicit || (firstPending ? firstPending.id : null),
        };
      }
      
      // --- 新規リクエスト ---
      isNewRequest = true; // ★フラグを立てる
      
      const newRequests = [...s.requests, req];

      if (req.pending) {
        return { requests: newRequests, selectedRequestId: req.id };
      }

      if (s.selectedRequestId) {
        return { requests: newRequests, selectedRequestId: s.selectedRequestId };
      }
      
      const firstPending = newRequests.find((r) => r.pending) || null;
      return { requests: newRequests, selectedRequestId: firstPending ? firstPending.id : null };
    });
    
    //  新規リクエストの場合のみログに追加する
    if (isNewRequest) {
        get().addLog({
          type: 'request',
          message: `${req.method} ${req.url}`,
          requestId: req.id,
          method: req.method,
          url: req.url,
        });
    }
  },
  addResponse: (res) => {
    set((s) => {
      const updatedResponses = [...s.responses, res];
      const updatedRequests = s.requests.map((r) =>
        r.id === res.requestId ? { ...r, linkedResponseId: res.id } : r
      );

      // Determine currently displayed request.
      // Prefer an explicitly selected request (selectedRequestId) first,
      // otherwise fall back to the next pending request (arrival order).
      const currentReq = s.requests.find((r) => r.id === s.selectedRequestId) || s.requests.find((r) => r.pending) || null;

      // If the response belongs to the currently displayed request, set selectedResponseId.
      // Otherwise, keep the previous selection (do not switch view unexpectedly).
      // Also show the response if it belongs to the last processed request (the one we forwarded/dropped)
      const newSelectedResponseId = (currentReq && currentReq.id === res.requestId) || s.lastProcessedRequestId === res.requestId ? res.id : s.selectedResponseId;

      return {
        responses: updatedResponses,
        requests: updatedRequests,
        selectedResponseId: newSelectedResponseId,
      };
    });
    get().addLog({
      type: 'response',
      message: `${res.statusCode} ${res.statusText}`,
      requestId: res.requestId,
      statusCode: res.statusCode,
      sizeBytes: res.sizeBytes,
      durationMs: res.durationMs,
    });
  },
  updateRequestBody: async (id: string, body: string) => {
    // 1. まずUIを即座に更新 (ZustandのState更新)
    set((s) => ({
      requests: s.requests.map((r) =>
        r.id === id ? { ...r, body, modified: true } : r
      ),
    }));

    // 2. バックエンドに変更内容を送信 (PATCHリクエスト)
    // これを行わないと、Forward時に古いBodyが使われてしまいます
    try {
      const baseUrl = get().getApiBaseUrl();
      await fetch(`${baseUrl}/api/intercept/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ body: body }),
      });
    } catch (err) {
      console.error('[Store] Failed to sync request body:', err);
      // 必要であればエラー通知などをここで行う
    }
  },
  updateRequestHeaders: async (id, headers) => {
    // 1. UIを更新
    set((s) => ({
      requests: s.requests.map((r) =>
        r.id === id ? { ...r, headers, modified: true } : r
      ),
    }));

    // 2. バックエンドへ送信 (配列を辞書形式 { "Key": "Value" } に変換)
    // バックエンドは辞書形式で受け取るため、変換が必要
    const headersDict = headers.reduce((acc, h) => {
      if (h.name) acc[h.name] = h.value;
      return acc;
    }, {} as Record<string, string>);

    try {
      const baseUrl = get().getApiBaseUrl();
      await fetch(`${baseUrl}/api/intercept/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ headers: headersDict }),
      });
    } catch (err) {
      console.error('[Store] Failed to sync headers:', err);
    }
  },
  updateRequestDetails: async (id, method, url) => {
    // 1. UIを即座に更新
    set((s) => ({
      requests: s.requests.map((r) =>
        r.id === id ? { ...r, method, url, modified: true } : r
      ),
    }));

    // 2. バックエンドへ同期 (PATCH)
    try {
      const baseUrl = get().getApiBaseUrl();
      await fetch(`${baseUrl}/api/intercept/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ method, url }),
      });
    } catch (err) {
      console.error('[Store] Failed to sync request details:', err);
    }
  },
  // 指定IDをForward/Dropする（共通処理 sendDecision に委譲）
  forwardIntercepted: (id) => sendDecision(id, 'forward'),
  dropIntercepted: (id) => sendDecision(id, 'drop'),
  // 到着順(FIFO)で次の保留リクエストをForward/Dropする
  forwardNextPending: () => {
    const req = get().requests.find((r) => r.pending);
    return req ? sendDecision(req.id, 'forward') : Promise.resolve();
  },
  dropNextPending: () => {
    const req = get().requests.find((r) => r.pending);
    return req ? sendDecision(req.id, 'drop') : Promise.resolve();
  },
  removeRequest: (id) => {
    set((s) => {
      const newRequests = s.requests.filter((r) => r.id !== id);
      // Prefer next pending request as the new selection; otherwise null
      const nextPending = newRequests.find((r) => r.pending)?.id || null;
      return {
        requests: newRequests,
        selectedRequestId: s.selectedRequestId === id ? nextPending : s.selectedRequestId,
      };
    });
  },
  setError: (message) => {
    set({ errorMessage: message });
    if (message) {
      setTimeout(() => set({ errorMessage: null }), ERROR_AUTO_CLEAR_MS);
    }
  },

  createRepeaterTab: (req) => {
    const newId = nanoid();
    const newTab: RepeaterTab = {
      id: newId,
      name: req ? `${req.method?.slice(0, 4)} ${req.url?.slice(-20) || 'New'}` : 'New Request',
      request: {
        method: req?.method || 'GET',
        url: req?.url || 'http://example.com',
        headers: req?.headers ? [...req.headers] : [{ name: 'User-Agent', value: 'NaniTool/1.0' }],
        body: req?.body || '',
      },
      response: null,
      isProcessing: false,
    };

    set((s) => ({
      repeaterTabs: [...s.repeaterTabs, newTab],
      activeRepeaterTabId: newId,
    }));
  },

  closeRepeaterTab: (tabId) => {
    set((s) => {
      const newTabs = s.repeaterTabs.filter((t) => t.id !== tabId);
      let newActive = s.activeRepeaterTabId;
      if (s.activeRepeaterTabId === tabId) {
        newActive = newTabs.length > 0 ? newTabs[newTabs.length - 1].id : null;
      }
      return { repeaterTabs: newTabs, activeRepeaterTabId: newActive };
    });
  },

  setActiveRepeaterTab: (tabId) => set({ activeRepeaterTabId: tabId }),

  updateRepeaterRequest: (tabId, updates) => {
    set((s) => ({
      repeaterTabs: s.repeaterTabs.map((t) => {
        if (t.id !== tabId) return t;

        // リクエスト情報を更新
        const newRequest = { ...t.request, ...updates };

        // メソッドかURLが変わったら、タブ名も更新する
        // 例: "POST /api/login" のように自動更新
        let newName = t.name;
        if (updates.method || updates.url) {
          const method = newRequest.method;
          const urlStr = newRequest.url || '';
          // URLの末尾部分を取得 (長い場合は省略)
          const urlDisplay = urlStr.slice(-20) || 'New';
          newName = `${method.slice(0, 4)} ${urlDisplay}`;
        }

        return { 
          ...t, 
          name: newName, 
          request: newRequest 
        };
      }),
    }));
  },

  sendRepeaterRequest: async (tabId) => {
    const tab = get().repeaterTabs.find((t) => t.id === tabId);
    if (!tab) return;

    // ローディング開始
    set((s) => ({
      repeaterTabs: s.repeaterTabs.map((t) =>
        t.id === tabId ? { ...t, isProcessing: true, response: null } : t
      ),
    }));

    try {
      // ヘッダー配列をオブジェクトに変換
      const headersDict = tab.request.headers.reduce((acc, h) => {
        if (h.name) acc[h.name] = h.value;
        return acc;
      }, {} as Record<string, string>);

      const baseUrl = get().getApiBaseUrl();
      const res = await fetch(`${baseUrl}/api/repeater/execute`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          method: tab.request.method,
          url: tab.request.url,
          headers: headersDict,
          body: tab.request.body,
        }),
      });

      const data = await res.json();

      if (!res.ok) throw new Error(data.error || 'Request failed');

      // レスポンスをStateに反映
      const responsePayload: ResponsePayload = {
        id: nanoid(),
        requestId: 'repeater',
        timestamp: Date.now(),
        statusCode: data.statusCode,
        statusText: data.statusText,
        headers: Object.entries(data.headers || {}).map(([name, value]) => ({
          name,
          value: String(value),
        })),
        body: data.body,
        durationMs: data.durationMs,
        sizeBytes: (data.body || '').length,
      };

      set((s) => ({
        repeaterTabs: s.repeaterTabs.map((t) =>
          t.id === tabId ? { ...t, isProcessing: false, response: responsePayload } : t
        ),
      }));

      // ログにも追加
      get().addLog({
        type: 'info',
        message: `Repeater: ${tab.request.method} ${tab.request.url} -> ${data.statusCode}`,
      });

    } catch (err: unknown) {
      console.error('Repeater error:', err);
      set((s) => ({
        repeaterTabs: s.repeaterTabs.map((t) =>
          t.id === tabId ? { ...t, isProcessing: false } : t
        ),
      }));
      get().setError(`Repeater failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  },
  resetAll: async () => {
    //  ResetAll時にサーバを停止
    set({
      interceptEnabled: false,
      requests: [],
      responses: [],
      logs: [],
      selectedRequestId: null,
      selectedResponseId: null,
      lastProcessedRequestId: null,
      errorMessage: null,
      repeaterTabs: [],
      activeRepeaterTabId: null,
      resetTrigger: get().resetTrigger + 1,
    });
    
    // バックエンドにintercept mode = falseを通知
    try {
      const baseUrl = get().getApiBaseUrl();
      await fetch(`${baseUrl}/api/intercept/mode`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: false }),
      });
    } catch (err) {
      console.error('[Store] Failed to reset intercept mode on backend:', err);
    }
  },
  
  // Port configuration functions
  setPorts: (apiPort: number, proxyPort: number) => {
    set({ apiPort, proxyPort });
  },
  
  restartBackend: async () => {
    try {
      if (window.electronAPI?.restartBackend) {
        return await window.electronAPI.restartBackend();
      }
      return { success: false, error: 'electronAPI not available' };
    } catch (err) {
      console.error('[Store] Restart backend error:', err);
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  },
  
  getApiBaseUrl: () => {
    const { apiPort } = get();
    return `http://127.0.0.1:${apiPort}`;
  },
  
  setCurrentBrowserUrl: (url: string) => {
    set({ currentBrowserUrl: url });
  },
  
  setHighlightedLinkUrl: (url: string | null) => {
    set({ highlightedLinkUrl: url });
  },
}));

// Utility selectors
export const useSelectedRequest = () =>
  useAppStore((s) => {
    const { selectedRequestId, requests } = s;
    const explicit = selectedRequestId ? requests.find((r) => r.id === selectedRequestId) : null;
    if (explicit) return explicit;
    return requests.find((r) => r.pending) || null;
  });

export const useSelectedResponse = () =>
  useAppStore((s) => {
    const { selectedRequestId, selectedResponseId, requests, responses, lastProcessedRequestId } = s;
    if (selectedResponseId) return responses.find((r) => r.id === selectedResponseId) || null;
    const currentReq = selectedRequestId ? requests.find((r) => r.id === selectedRequestId) : requests.find((r) => r.pending) || null;
    if (currentReq?.linkedResponseId) return responses.find((r) => r.id === currentReq.linkedResponseId) || null;
    // If no linked response, try to show last processed response
    if (lastProcessedRequestId) return responses.find((r) => r.requestId === lastProcessedRequestId) || null;
    return null;
  });

export const useInterceptedCount = () => useAppStore((s) => s.requests.filter((r) => r.pending).length);

// API Base URL hook for dynamic port configuration
export const useApiBaseUrl = () => {
  const apiPort = useAppStore((s) => s.apiPort);
  return `http://127.0.0.1:${apiPort}`;
};

// WebSocket connection hook
//
// connect() は「単一の接続マネージャ」を生成し、ハンドル { cleanup } を返す。
// 内部の再接続(open())は常に activeWs を張り替えるため、何度再接続しても
// cleanup() が「現在生きているソケット」を確実に閉じ、再接続ループも止める。
// これにより、ポート変更時や切断後に古いソケット/再接続ループがリーク・多重化
// するのを防ぐ(呼び出し側 App.tsx が唯一の所有者)。
export interface WsHandle {
  cleanup: () => void;
}

export const useWebSocketConnection = () => {
  // Use getState to avoid subscribing the caller component to whole store
  const connect = (): WsHandle => {
    // この connect() 呼び出しが所有する 1 本の接続ライフサイクル
    let shouldReconnect = true;
    let reconnectTimeoutId: ReturnType<typeof setTimeout> | null = null;
    let activeWs: WebSocket | null = null;

    const open = () => {
      const { apiPort } = useAppStore.getState();
      const wsUrl = `ws://127.0.0.1:${apiPort}/ws/ui`;
      console.log('[WebSocket] Connecting to:', wsUrl);
      const ws = new WebSocket(wsUrl);
      activeWs = ws;

    ws.onopen = () => {
      console.log('WebSocket connected');
      useAppStore.getState().setWsConnected(true);
    };

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data);

        if (msg.type === 'REQUEST_CAPTURED') {
          const outerPayload = msg.payload;
          const innerPayload = outerPayload.payload || {};
          const id = innerPayload.id || outerPayload.id;
          const req: RequestPayload = {
            id: id,
            timestamp: Date.now(),
            method: innerPayload.method || 'GET',
            url: innerPayload.url || '',
            protocol: (innerPayload.url || '').startsWith('https') ? 'https' : 'http',
            headers: Object.entries(innerPayload.headers || {}).map(([name, value]) => ({ name, value: String(value) })),
            body: innerPayload.body || '',
            intercepted: false,
            modified: false,
            tags: [],
            pending: innerPayload.pending !== undefined ? innerPayload.pending : (outerPayload.pending || false),
          };
          useAppStore.getState().addRequest(req);
        } else if (msg.type === 'RESPONSE_RECEIVED') {
          const payload = msg.payload;
          if (payload) {
            const res: ResponsePayload = {
              id: nanoid(),
              requestId: payload.requestId || '',
              timestamp: Date.now(),
              statusCode: payload.status_code || 0,
              statusText: '',
              headers: Object.entries(payload.headers || {}).map(([name, value]) => ({ name, value: String(value) })),
              body: payload.body || '',
              durationMs: 0,
              sizeBytes: (payload.body || '').length,
            };
            useAppStore.getState().addResponse(res);
          }
        } else if (msg.type === 'INTERCEPT_MODE') {
          useAppStore.getState().setInterceptEnabled(msg.payload.enabled);
        } else if (msg.type === 'REQUEST_FORWARDED' || msg.type === 'REQUEST_DROPPED') {
          const reqId = msg.payload?.id;
          if (reqId) {
            useAppStore.setState((s) => {
              const newRequests = s.requests.map((r) => {
                if (r.id !== reqId) return r;
                return {
                  ...r,
                  pending: false,
                  intercepted: true,
                  ...(msg.type === 'REQUEST_FORWARDED' ? { tags: [...r.tags, 'forwarded'] } : { tags: [...r.tags, 'dropped'] }),
                };
              });
              const currentlyShown = s.selectedRequestId;
              const advanceTo = newRequests.find((r) => r.pending && r.id !== reqId)?.id || null;
              return {
                requests: newRequests,
                lastProcessedRequestId: reqId,
                selectedRequestId: currentlyShown === reqId ? advanceTo : s.selectedRequestId,
              };
            });
          }
        }
      } catch (err) {
        console.error('WS message parse error:', err);
      }
    };

    ws.onerror = (err) => {
      console.error('WebSocket error:', err);
      useAppStore.getState().setWsConnected(false);
    };

    ws.onclose = () => {
      console.log('WebSocket closed');
      useAppStore.getState().setWsConnected(false);
      // cleanup 済みでなければ、同じマネージャ内で再接続する(activeWs を張り替える)
      if (shouldReconnect) {
        reconnectTimeoutId = setTimeout(() => {
          if (shouldReconnect) {
            open();
          }
        }, WS_RECONNECT_DELAY_MS);
      }
    };
    };

    // 現在のソケットを閉じ、再接続ループを止める。何度再接続していても有効。
    const cleanup = () => {
      shouldReconnect = false;
      if (reconnectTimeoutId) {
        clearTimeout(reconnectTimeoutId);
        reconnectTimeoutId = null;
      }
      if (activeWs) {
        try { activeWs.close(); } catch { /* noop */ }
        activeWs = null;
      }
    };

    open();
    return { cleanup };
  };

  return { connect };
};
