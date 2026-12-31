import { Code, Plus, Trash2, Lock } from 'lucide-react';
import { useState, useEffect, useRef } from 'react';
import type { RequestPayload, HttpHeader } from '../types';
import { useAppStore } from '../store/store';

interface RequestEditorProps {
  request: RequestPayload | null;
}

type TabType = 'request' | 'response';

// Forward/Drop がバックエンド無応答のときに処理中表示を解除するまでの時間
const FORWARD_DROP_TIMEOUT_MS = 8000;

export default function RequestEditor({ request }: RequestEditorProps) {
  const [activeTab, setActiveTab] = useState<TabType>('request');
  const [localBody, setLocalBody] = useState('');
  const [localHeaders, setLocalHeaders] = useState<HttpHeader[]>([]);
  const [localMethod, setLocalMethod] = useState('GET'); // 
  const [localUrl, setLocalUrl] = useState('');           // 
  const [isProcessing, setIsProcessing] = useState(false);
  const isProcessingRef = useRef(false); // クロージャ問題対策用のRef
  
  const updateRequestBody = useAppStore((s) => s.updateRequestBody);
  const updateRequestHeaders = useAppStore((s) => s.updateRequestHeaders);
  const updateRequestDetails = useAppStore((s) => s.updateRequestDetails); // 
  const forwardNext = useAppStore((s) => s.forwardNextPending);
  const dropNext = useAppStore((s) => s.dropNextPending);
  const nextPending = useAppStore((s) => s.requests.find((r) => r.pending));
  const wsConnected = useAppStore((s) => s.wsConnected);
  const setError = useAppStore((s) => s.setError);
  const createRepeaterTab = useAppStore((s) => s.createRepeaterTab);

  //  編集不可判定 (Pendingでない = 過去ログ = 編集不可)
  // このフラグでUIの編集機能を制御し、ログの改ざんを防ぐ
  const isReadOnly = !request?.pending;

  // リクエストが切り替わったらローカルStateを初期化
  useEffect(() => {
    setLocalBody(request?.body || '');
    setLocalHeaders(request?.headers || []);
    setLocalMethod(request?.method || 'GET'); // 
    setLocalUrl(request?.url || '');           // 
  }, [request?.id, request?.body, request?.headers, request?.method, request?.url]);

  const handleSendToRepeater = () => {
    if (request) {
        createRepeaterTab({
            method: request.method,
            url: request.url,
            headers: request.headers, // localHeadersを使うと編集中のものも送れます
            body: localBody || request.body,
        });
        // ユーザにフィードバックを表示するならここにToastなどを追加
        console.log("Sent to Repeater");
    }
  };

  //  メソッドやURLが変更されたらStoreに保存する処理
  const saveRequestLine = () => {
    if (request && !isReadOnly) {
        updateRequestDetails(request.id, localMethod, localUrl);
    }
  };

  // ヘッダー変更ハンドラ（読み取り専用時は無視）
  const handleHeaderChange = (index: number, key: 'name' | 'value', val: string) => {
    if (isReadOnly) return; // 念のためガード
    const newHeaders = [...localHeaders];
    newHeaders[index] = { ...newHeaders[index], [key]: val };
    setLocalHeaders(newHeaders);
  };

  // ヘッダー変更確定時（フォーカスが外れたら保存）
  const saveHeaders = () => {
    if (request && !isReadOnly) {
      updateRequestHeaders(request.id, localHeaders);
    }
  };

  // ヘッダー削除（読み取り専用時は無視）
  const handleDeleteHeader = (index: number) => {
    if (isReadOnly) return;
    const newHeaders = localHeaders.filter((_, i) => i !== index);
    setLocalHeaders(newHeaders);
    if (request) {
      updateRequestHeaders(request.id, newHeaders);
    }
  };

  // ヘッダー追加（読み取り専用時は無視）
  const handleAddHeader = () => {
    if (isReadOnly) return;
    const newHeaders = [...localHeaders, { name: '', value: '' }];
    setLocalHeaders(newHeaders);
  };

  const tabs: { id: TabType; label: string }[] = [
    { id: 'request', label: 'Request' },
  ];

  const handleForward = async () => {
    if (!nextPending) return;

    if (request && request.id === nextPending.id) {
        console.log('[RequestEditor] Saving changes before forward...');
        try {
            await Promise.all([
                updateRequestBody(request.id, localBody),
                updateRequestHeaders(request.id, localHeaders)
            ]);
        } catch (e) {
            console.error('Failed to save before forward:', e);
        }
    }

    console.log('[RequestEditor] Forward button clicked, nextPending:', nextPending.id);
    setIsProcessing(true);
    isProcessingRef.current = true;
    const wd = setTimeout(() => {
      if (isProcessingRef.current) {
        setIsProcessing(false);
        isProcessingRef.current = false;
        setError('Forward timed out (no backend response)');
      }
    }, FORWARD_DROP_TIMEOUT_MS);
    
    try {
      await forwardNext();
      console.log('[RequestEditor] Forward call completed (next)');
    } catch (err) {
      console.error('[RequestEditor] Forward failed:', err);
      setError(`Forward failed: ${err}`);
    } finally {
      clearTimeout(wd);
      setIsProcessing(false);
      isProcessingRef.current = false;
    }
  };

  const handleDrop = async () => {
    if (!nextPending) return;

    if (request && request.id === nextPending.id) {
        try {
            await Promise.all([
                updateRequestBody(request.id, localBody),
                updateRequestHeaders(request.id, localHeaders)
            ]);
        } catch (e) {
            console.error('Failed to save before drop:', e);
        }
    }

    console.log('[RequestEditor] Drop button clicked, nextPending:', nextPending.id);
    setIsProcessing(true);
    isProcessingRef.current = true;
    const wd = setTimeout(() => {
      if (isProcessingRef.current) {
        setIsProcessing(false);
        isProcessingRef.current = false;
        setError('Drop timed out (no backend response)');
      }
    }, FORWARD_DROP_TIMEOUT_MS);

    try {
      await dropNext();
      console.log('[RequestEditor] Drop call completed (next)');
    } catch (err) {
      console.error('[RequestEditor] Drop failed:', err);
      setError(`Drop failed: ${err}`);
    } finally {
      clearTimeout(wd);
      setIsProcessing(false);
      isProcessingRef.current = false;
    }
  };

  useEffect(() => {
    setIsProcessing(false);
  }, [request?.id]);


  if (!request) {
    return (
      <div className="h-full flex flex-col bg-neutral-900 border-l border-neutral-800">
        <div className="px-3 py-2 border-b border-neutral-800 bg-neutral-950">
          <h2 className="text-xs font-semibold text-neutral-400 uppercase tracking-wider">Request Editor</h2>
        </div>
        <div className="flex-1 flex items-center justify-center text-neutral-500">
          <div className="text-center">
            <Code className="w-8 h-8 mx-auto mb-2 opacity-50" />
            <p className="text-xs">Select a request to inspect — processing follows arrival order</p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="h-full flex flex-col bg-neutral-900 border-l border-neutral-800">
      <div className={`bg-neutral-950 border-b border-neutral-800 p-2 transition-colors ${
        request.pending ? 'bg-yellow-900/20 border-yellow-700/50' : ''
      }`}>
        <div className="flex items-center gap-2 mb-2">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`px-2 py-1 text-xs font-medium rounded transition-colors ${
                activeTab === tab.id
                  ? 'bg-blue-900 text-blue-200'
                  : 'bg-neutral-800 text-neutral-400 hover:bg-neutral-700'
              }`}
            >
              {tab.label}
            </button>
          ))}
          {request.pending ? (
            <span className="ml-auto text-xs font-semibold text-yellow-400 uppercase tracking-wide">Pending</span>
          ) : (
            // Read Only バッジを表示
            <span className="ml-auto flex items-center gap-1 text-xs font-semibold text-neutral-500 uppercase tracking-wide">
              <Lock className="w-3 h-3" />
              Read Only
            </span>
          )}
        </div>

        {request?.pending && (
          <div className="flex items-center gap-2">
            <button
              onClick={handleForward}
              disabled={isProcessing || !wsConnected || !nextPending}
              className="flex-1 px-2 py-1 bg-green-900 text-green-200 text-xs font-medium rounded hover:bg-green-800 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {isProcessing ? 'Processing...' : 'Forward Request'}
            </button>
            <button
              onClick={handleDrop}
              disabled={isProcessing || !wsConnected || !nextPending}
              className="flex-1 px-2 py-1 bg-red-900 text-red-200 text-xs font-medium rounded hover:bg-red-800 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {isProcessing ? 'Processing...' : 'Drop Request'}
            </button>
          </div>
        )}
      </div>

      <div className="flex-1 overflow-auto">
        {activeTab === 'request' && (
          <div className="p-2 space-y-4">
            {/* Request Line エリアの書き換え */}
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-semibold text-neutral-400">Request Line</label>
                <button
                  onClick={handleSendToRepeater}
                  className="px-2 py-1 bg-neutral-800 text-neutral-300 text-xs font-medium rounded hover:bg-neutral-700 transition-colors border border-neutral-700"
                  title="Send current request to Repeater"
                >
                  Send to Repeater
                </button>
              </div>
              
              {/*  ただの div から 入力可能なフォームへ変更 */}
              <div className="flex gap-2 font-mono text-xs bg-neutral-950 p-2 rounded border border-neutral-800 text-neutral-300">
                {/* メソッド選択 */}
                <select 
                    value={localMethod}
                    disabled={isReadOnly}
                    onChange={(e) => {
                        setLocalMethod(e.target.value);
                        // UX向上のため即時反映させても良いが、編集中はstateだけ変えて onBlur で保存が安全
                        if (request && !isReadOnly) updateRequestDetails(request.id, e.target.value, localUrl);
                    }}
                    className={`bg-transparent border border-neutral-700 rounded px-1 text-blue-400 font-bold focus:border-blue-500 outline-none ${isReadOnly ? 'appearance-none border-none' : ''}`}
                >
                    {['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS', 'HEAD'].map(m => (
                        <option key={m} value={m}>{m}</option>
                    ))}
                </select>

                {/* URL入力 */}
                <input 
                    type="text"
                    value={localUrl}
                    readOnly={isReadOnly}
                    onChange={(e) => setLocalUrl(e.target.value)}
                    onBlur={saveRequestLine} // フォーカスが外れたら保存
                    className={`flex-1 bg-transparent outline-none ${isReadOnly ? 'cursor-default text-neutral-400' : 'text-neutral-200 focus:text-white'}`}
                />

                {/* プロトコルバージョン (今のところ固定) */}
                <span className="text-neutral-500 select-none">HTTP/1.1</span>
              </div>
            </div> {/* ★修正箇所: ここに </div> が抜けていました */ }

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-semibold text-neutral-400">Headers</label>
                {/* 読み取り専用でない場合のみ追加ボタンを表示 */}
                {!isReadOnly && (
                  <button
                    onClick={handleAddHeader}
                    className="p-1 hover:bg-neutral-800 rounded text-blue-400 transition-colors"
                    title="Add Header"
                  >
                    <Plus className="w-3 h-3" />
                  </button>
                )}
              </div>
              <div className="space-y-1">
                {localHeaders.map((h, i) => (
                  <div key={i} className="flex gap-2 items-center">
                    <input
                      className={`flex-1 min-w-0 bg-neutral-950 border border-neutral-800 rounded px-2 py-1 text-xs font-mono focus:outline-none ${
                        isReadOnly
                          ? 'text-blue-300 cursor-default'
                          : 'text-blue-400 focus:border-blue-600'
                      }`}
                      value={h.name}
                      readOnly={isReadOnly}
                      placeholder="Name"
                      onChange={(e) => handleHeaderChange(i, 'name', e.target.value)}
                      onBlur={saveHeaders}
                    />
                    <span className="text-neutral-600">:</span>
                    <input
                      className={`flex-[2] min-w-0 bg-neutral-950 border border-neutral-800 rounded px-2 py-1 text-xs font-mono focus:outline-none ${
                        isReadOnly
                          ? 'text-neutral-300 cursor-default'
                          : 'text-neutral-300 focus:border-blue-600'
                      }`}
                      value={h.value}
                      readOnly={isReadOnly}
                      placeholder="Value"
                      onChange={(e) => handleHeaderChange(i, 'value', e.target.value)}
                      onBlur={saveHeaders}
                    />
                    {/* 読み取り専用でない場合のみ削除ボタンを表示 */}
                    {!isReadOnly && (
                      <button
                        onClick={() => handleDeleteHeader(i)}
                        className="p-1.5 text-neutral-500 hover:text-red-400 hover:bg-neutral-800 rounded transition-colors"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>

            <div>
              <label className="text-xs font-semibold text-neutral-400 block mb-1">Body</label>
              <textarea
                value={localBody}
                readOnly={isReadOnly}
                onChange={(e) => setLocalBody(e.target.value)}
                onBlur={() => request && !isReadOnly && updateRequestBody(request.id, localBody)}
                className={`w-full h-24 font-mono text-xs bg-neutral-950 p-2 rounded border border-neutral-800 resize-none focus:outline-none ${
                    isReadOnly
                        ? 'text-neutral-400 cursor-default'
                        : 'text-neutral-300 focus:border-blue-500'
                }`}
                placeholder={isReadOnly ? "(Empty body)" : "Request body (if any)"}
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}