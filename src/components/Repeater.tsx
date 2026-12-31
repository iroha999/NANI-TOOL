import { Play, Plus, X, Trash2 } from 'lucide-react';
import { useAppStore } from '../store/store';
import ResponseViewer from './ResponseViewer'; // 既存のViewerを再利用

export default function Repeater() {
  const tabs = useAppStore((s) => s.repeaterTabs);
  const activeTabId = useAppStore((s) => s.activeRepeaterTabId);
  const closeTab = useAppStore((s) => s.closeRepeaterTab);
  const setActiveTab = useAppStore((s) => s.setActiveRepeaterTab);
  const updateRequest = useAppStore((s) => s.updateRepeaterRequest);
  const sendRequest = useAppStore((s) => s.sendRepeaterRequest);

  const activeTab = tabs.find((t) => t.id === activeTabId);

  // 初回レンダリング時、タブがなければ作成しない
  // if (tabs.length === 0) {
  //   createTab();
  // }

  const handleHeaderChange = (index: number, key: 'name' | 'value', val: string) => {
    if (!activeTab) return;
    const newHeaders = [...activeTab.request.headers];
    newHeaders[index] = { ...newHeaders[index], [key]: val };
    updateRequest(activeTab.id, { headers: newHeaders });
  };

  const addHeader = () => {
    if (!activeTab) return;
    updateRequest(activeTab.id, {
      headers: [...activeTab.request.headers, { name: '', value: '' }],
    });
  };

  const removeHeader = (index: number) => {
    if (!activeTab) return;
    updateRequest(activeTab.id, {
      headers: activeTab.request.headers.filter((_, i) => i !== index),
    });
  };

  return (
    <div className="h-full flex flex-col bg-neutral-900 border-l border-neutral-800">
      {tabs.length === 0 ? (
        <div className="flex-1 flex items-center justify-center text-neutral-500">
          <div className="text-center">
            <p className="text-xs">No requests to repeat</p>
            <p className="text-xs mt-1">Use "Send to Repeater" from Request Editor</p>
          </div>
        </div>
      ) : (
        <>
          {/* タブバー */}
          <div className="flex items-center bg-neutral-950 border-b border-neutral-800 overflow-x-auto no-scrollbar">
            {tabs.map((tab) => (
              <div
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`group flex items-center gap-2 px-3 py-2 text-xs border-r border-neutral-800 cursor-pointer min-w-[100px] max-w-[200px] select-none ${
                  activeTabId === tab.id
                    ? 'bg-neutral-800 text-blue-200 border-t-2 border-t-blue-500'
                    : 'text-neutral-500 hover:bg-neutral-900 hover:text-neutral-300 border-t-2 border-t-transparent'
                }`}
              >
                <span className="truncate flex-1">{tab.name}</span>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    closeTab(tab.id);
                  }}
                  className="opacity-0 group-hover:opacity-100 hover:text-red-400"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            ))}
          </div>

          {/* コンテンツエリア */}
          {activeTab && (
            <div className="flex-1 flex flex-col min-h-0">
              {/* リクエスト編集エリア (上半分) */}
              <div className="flex-1 flex flex-col min-h-0 border-b border-neutral-800">
                {/* URLバー */}
                <div className="p-2 flex gap-2 border-b border-neutral-800 bg-neutral-900">
                  <select
                    value={activeTab.request.method}
                    onChange={(e) => updateRequest(activeTab.id, { method: e.target.value })}
                    className="bg-neutral-950 text-neutral-300 text-xs border border-neutral-700 rounded px-2 font-bold focus:border-blue-500 outline-none"
                  >
                    {['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS', 'HEAD'].map((m) => (
                      <option key={m} value={m}>{m}</option>
                    ))}
                  </select>
                  <input
                    type="text"
                    value={activeTab.request.url}
                    onChange={(e) => updateRequest(activeTab.id, { url: e.target.value })}
                    className="flex-1 bg-neutral-950 text-neutral-300 text-xs border border-neutral-700 rounded px-2 font-mono focus:border-blue-500 outline-none"
                    placeholder="https://example.com/api"
                  />
                  <button
                    onClick={() => sendRequest(activeTab.id)}
                    disabled={activeTab.isProcessing}
                    className="bg-blue-700 hover:bg-blue-600 text-white px-4 rounded text-xs font-bold flex items-center gap-1 disabled:opacity-50"
                  >
                    <Play className="w-3 h-3" />
                    {activeTab.isProcessing ? 'Sending...' : 'Send'}
                  </button>
                </div>

                {/* ヘッダー & ボディ */}
                <div className="flex-1 flex min-h-0">
                   {/* 左: Headers */}
                  <div className="flex-1 border-r border-neutral-800 flex flex-col min-h-0">
                    <div className="px-2 py-1 bg-neutral-950 text-[10px] text-neutral-500 font-bold uppercase flex justify-between items-center">
                      Headers
                      <button onClick={addHeader}><Plus className="w-3 h-3 hover:text-blue-400" /></button>
                    </div>
                    <div className="flex-1 overflow-auto p-2 space-y-1">
                      {activeTab.request.headers.map((h, i) => (
                        <div key={i} className="flex gap-1">
                          <input
                            className="flex-1 w-0 bg-neutral-950 border border-neutral-800 rounded px-1.5 py-1 text-xs font-mono text-blue-400 focus:border-blue-600 outline-none placeholder-neutral-700"
                            placeholder="Key"
                            value={h.name}
                            onChange={(e) => handleHeaderChange(i, 'name', e.target.value)}
                          />
                          <input
                            className="flex-[2] w-0 bg-neutral-950 border border-neutral-800 rounded px-1.5 py-1 text-xs font-mono text-neutral-300 focus:border-blue-600 outline-none placeholder-neutral-700"
                            placeholder="Value"
                            value={h.value}
                            onChange={(e) => handleHeaderChange(i, 'value', e.target.value)}
                          />
                          <button onClick={() => removeHeader(i)} className="text-neutral-600 hover:text-red-400">
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* 右: Body */}
                  <div className="flex-1 flex flex-col min-h-0">
                    <div className="px-2 py-1 bg-neutral-950 text-[10px] text-neutral-500 font-bold uppercase">Body</div>
                    <textarea
                      value={activeTab.request.body}
                      onChange={(e) => updateRequest(activeTab.id, { body: e.target.value })}
                      className="flex-1 bg-neutral-900 p-2 text-xs font-mono text-neutral-300 outline-none resize-none focus:bg-neutral-800/50"
                      placeholder="(Request Body)"
                    />
                  </div>
                </div>
              </div>

              {/* レスポンスエリア (下半分 - 既存のViewerを流用) */}
              <div className="h-1/2 min-h-[100px] border-t border-neutral-800 flex flex-col">
                <ResponseViewer response={activeTab.response || null} />
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}