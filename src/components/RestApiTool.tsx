import { useState, useEffect } from 'react';
import { Play, Plus, Trash2, Loader2, RotateCcw } from 'lucide-react';
import { nanoid } from 'nanoid';
import { useAppStore, useApiBaseUrl } from '../store/store';
import type { HttpHeader, ResponsePayload } from '../types';
import ResponseViewer from './ResponseViewer';

type TabType = 'body' | 'headers';

export default function RestApiTool() {
  // Get dynamic API base URL
  const baseUrl = useApiBaseUrl();
  
  // State definition
  const [method, setMethod] = useState<'GET'|'POST'|'PUT'|'DELETE'|'PATCH'|'OPTIONS'|'HEAD'>('GET');
  const [url, setUrl] = useState('https://jsonplaceholder.typicode.com/posts/1'); // 安定したテスト用API
  const [headers, setHeaders] = useState<HttpHeader[]>([
    { name: 'User-Agent', value: 'NaniTool/1.0' },
    { name: 'Content-Type', value: 'application/json' }
  ]);
  const [body, setBody] = useState('{\n  "test": "value"\n}');
  const [activeTab, setActiveTab] = useState<TabType>('body');
  
  // Response handling
  const [isLoading, setIsLoading] = useState(false);
  const [response, setResponse] = useState<ResponsePayload | null>(null);
  const [error, setError] = useState<string | null>(null);

  const addLog = useAppStore((s) => s.addLog);
  const resetTrigger = useAppStore((s) => s.resetTrigger);

  // Reset state when resetTrigger changes
  useEffect(() => {
    setMethod('GET');
    setUrl('https://jsonplaceholder.typicode.com/posts/1');
    setHeaders([
      { name: 'User-Agent', value: 'NaniTool/1.0' },
      { name: 'Content-Type', value: 'application/json' }
    ]);
    setBody('{\n  "test": "value"\n}');
    setActiveTab('body');
    setIsLoading(false);
    setResponse(null);
    setError(null);
  }, [resetTrigger]);

  // Helper: Header management
  const handleHeaderChange = (index: number, key: 'name' | 'value', val: string) => {
    const newHeaders = [...headers];
    newHeaders[index] = { ...newHeaders[index], [key]: val };
    setHeaders(newHeaders);
  };

  const addHeader = () => {
    setHeaders([...headers, { name: '', value: '' }]);
  };

  const removeHeader = (index: number) => {
    setHeaders(headers.filter((_, i) => i !== index));
  };

  const resetTool = () => {
    setResponse(null);
    setError(null);
  };

  // Execute Request
  const handleSend = async () => {
    if (!url) return;
    setIsLoading(true);
    setResponse(null);
    setError(null);

    try {
      // Convert headers array to object for backend
      const headersDict = headers.reduce((acc, h) => {
        if (h.name) acc[h.name] = h.value;
        return acc;
      }, {} as Record<string, string>);

      // Call backend API (reusing the Repeater endpoint)
      const res = await fetch(`${baseUrl}/api/repeater/execute`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          method,
          url,
          headers: headersDict,
          body: ['GET', 'HEAD'].includes(method) ? undefined : body,
        }),
      });

      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.error || 'Request failed');
      }

      // Format response for viewer
      const responsePayload: ResponsePayload = {
        id: nanoid(),
        requestId: 'manual-rest-api',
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

      setResponse(responsePayload);

      // Add to activity log
      addLog({ 
        type: 'info', 
        message: `REST API: ${method} ${url} -> ${data.statusCode}`,
        method,
        url,
        statusCode: data.statusCode,
        durationMs: data.durationMs
      });

    } catch (err) {
      console.error(err);
      setError(err instanceof Error ? err.message : 'Failed to send request');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="h-full flex flex-col bg-neutral-900 border-l border-neutral-800">
      {/* Header */}
      <div className="px-2 py-2 border-b border-neutral-800 bg-neutral-950 flex justify-between items-center">
        <h2 className="text-xs font-semibold text-neutral-400 uppercase tracking-wider">REST API Tester</h2>
        {response && (
            <button onClick={resetTool} title="Clear Response" className="text-neutral-500 hover:text-neutral-300">
                <RotateCcw className="w-3 h-3" />
            </button>
        )}
      </div>

      <div className="flex-1 flex flex-col min-h-0">
        {/* URL & Method Bar */}
        <div className="p-2 border-b border-neutral-800 bg-neutral-900 space-y-2">
            <div className="flex gap-2">
                <select
                    value={method}
                    onChange={(e) => setMethod(e.target.value as typeof method)}
                    className="px-2 py-1 bg-neutral-950 border border-neutral-700 rounded text-xs font-bold text-blue-400 focus:border-blue-500 outline-none"
                >
                    {['GET','POST','PUT','DELETE','PATCH','OPTIONS','HEAD'].map((m) => (
                    <option key={m} value={m}>{m}</option>
                    ))}
                </select>
                <input
                    value={url}
                    onChange={(e) => setUrl(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && handleSend()}
                    className="flex-1 px-2 py-1 bg-neutral-950 border border-neutral-700 rounded text-xs text-neutral-300 font-mono focus:border-blue-500 outline-none placeholder-neutral-600"
                    placeholder="https://api.example.com/v1/resource"
                />
                <button 
                    onClick={handleSend} 
                    disabled={isLoading || !url}
                    className="px-3 py-1 bg-blue-700 text-white text-xs font-bold rounded hover:bg-blue-600 flex items-center gap-1 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                >
                    {isLoading ? <Loader2 className="w-3 h-3 animate-spin" /> : <Play className="w-3 h-3" />}
                    Send
                </button>
            </div>
        </div>

        {/* Input Area (Tabs) */}
        <div className="flex-1 flex flex-col min-h-0 border-b border-neutral-800">
            <div className="flex border-b border-neutral-800 bg-neutral-950">
                <button
                    onClick={() => setActiveTab('body')}
                    className={`px-3 py-1.5 text-xs font-medium border-b-2 transition-colors ${activeTab === 'body' ? 'border-blue-500 text-blue-100 bg-neutral-900' : 'border-transparent text-neutral-500 hover:text-neutral-300'}`}
                >
                    Body
                </button>
                <button
                    onClick={() => setActiveTab('headers')}
                    className={`px-3 py-1.5 text-xs font-medium border-b-2 transition-colors ${activeTab === 'headers' ? 'border-blue-500 text-blue-100 bg-neutral-900' : 'border-transparent text-neutral-500 hover:text-neutral-300'}`}
                >
                    Headers <span className="ml-1 text-[10px] bg-neutral-800 px-1 rounded-full text-neutral-400">{headers.length}</span>
                </button>
            </div>

            <div className="flex-1 overflow-hidden relative bg-neutral-900">
                {activeTab === 'body' && (
                    <textarea
                        value={body}
                        onChange={(e) => setBody(e.target.value)}
                        className="w-full h-full p-2 bg-neutral-900 text-neutral-300 font-mono text-xs resize-none outline-none focus:bg-neutral-800/30"
                        placeholder="{ 'key': 'value' }"
                    />
                )}

                {activeTab === 'headers' && (
                    <div className="h-full flex flex-col">
                        <div className="p-1 bg-neutral-950 flex justify-end">
                             <button onClick={addHeader} className="text-xs flex items-center gap-1 text-blue-400 hover:text-blue-300 px-2 py-0.5 rounded hover:bg-neutral-900"><Plus className="w-3 h-3" /> Add Header</button>
                        </div>
                        <div className="flex-1 overflow-auto p-2 space-y-1">
                            {headers.map((h, i) => (
                                <div key={i} className="flex gap-1">
                                    <input
                                        className="flex-1 min-w-0 bg-neutral-950 border border-neutral-800 rounded px-2 py-1 text-xs font-mono text-blue-400 focus:border-blue-600 outline-none"
                                        placeholder="Key"
                                        value={h.name}
                                        onChange={(e) => handleHeaderChange(i, 'name', e.target.value)}
                                    />
                                    <input
                                        className="flex-[2] min-w-0 bg-neutral-950 border border-neutral-800 rounded px-2 py-1 text-xs font-mono text-neutral-300 focus:border-blue-600 outline-none"
                                        placeholder="Value"
                                        value={h.value}
                                        onChange={(e) => handleHeaderChange(i, 'value', e.target.value)}
                                    />
                                    <button onClick={() => removeHeader(i)} className="text-neutral-600 hover:text-red-400 px-1">
                                        <Trash2 className="w-3 h-3" />
                                    </button>
                                </div>
                            ))}
                        </div>
                    </div>
                )}
            </div>
        </div>

        {/* Response Area (Collapsible or Scrollable) */}
        <div className="h-1/2 min-h-[100px] border-t border-neutral-800 flex flex-col bg-neutral-950">
             {error ? (
                 <div className="p-4 text-red-400 text-xs font-mono">
                     <p className="font-bold mb-1">Error:</p>
                     <pre className="whitespace-pre-wrap">{error}</pre>
                 </div>
             ) : (
                <ResponseViewer response={response} />
             )}
        </div>
      </div>
    </div>
  );
}
