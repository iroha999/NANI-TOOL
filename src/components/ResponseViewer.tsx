import type { ResponsePayload } from '../types';

export default function ResponseViewer({ response }: { response: ResponsePayload | null }) {
  const isBinaryContent = (response?: ResponsePayload) => {
    if (!response) return false;
    const contentType = response.headers.find((h) => h.name.toLowerCase() === 'content-type')?.value || '';
    return /^(image|video|audio|application\/(pdf|octet-stream))/.test(contentType.toLowerCase());
  };

  return (
    <div className="h-full flex flex-col bg-neutral-900 border-t border-neutral-800">
      <div className="px-2 py-2 border-b border-neutral-800 bg-neutral-950">
        <h2 className="text-xs font-semibold text-neutral-400 uppercase tracking-wider">Response</h2>
      </div>
      <div className="p-2 text-xs overflow-auto flex-1">
        {response ? (
          <div className="space-y-2">
            {/* ステータスコードに応じて色を変える: 200-299=緑, 300-399=黄, 400以上=赤 */}
            <div className={`font-mono text-xs bg-neutral-950 p-2 rounded border border-neutral-800 ${response.statusCode < 300 ? 'text-green-400' : response.statusCode < 400 ? 'text-yellow-400' : 'text-red-400'}`}>
              HTTP/1.1 {response.statusCode} {response.statusText}
            </div>
            <div className="space-y-1">
              {response.headers.map((h) => (
                <div key={h.name} className="font-mono text-xs text-neutral-300 bg-neutral-950 p-1.5 rounded border border-neutral-800">
                  <span className="text-blue-400">{h.name}:</span> {h.value}
                </div>
              ))}
            </div>
            {isBinaryContent(response) ? (
              <div className="p-4 text-center text-neutral-400">
                <div className="text-xs mb-2">Binary content detected</div>
                <div className="text-[10px] text-neutral-500">
                  The browser handles rendering of binary content directly.
                  <br />
                  Content-Type: {response.headers.find((h) => h.name.toLowerCase() === 'content-type')?.value}
                </div>
              </div>
            ) : (
              <pre className="font-mono text-[11px] bg-neutral-950 p-2 rounded border border-neutral-800 text-neutral-300 overflow-x-auto whitespace-pre-wrap break-words max-h-40">
                {response.body || '(empty body)'}
              </pre>
            )}
          </div>
        ) : (
          <div className="text-neutral-500">No response</div>
        )}
      </div>
    </div>
  );
}
