import { AlertCircle, Info, CheckCircle, Zap, XCircle } from 'lucide-react';
import { useAppStore } from '../store/store';
import type { LogEntry } from '../types';
import { Virtuoso } from 'react-virtuoso';

function LogEntryComponent({ log }: { log: LogEntry }) {
  // ログタイプに応じてアイコンを決定
  const getIcon = () => {
    switch (log.type) {
      case 'request':
        return <Info className="w-3 h-3 text-blue-400" />;
      case 'response':
        // レスポンスの場合、ステータスコードでアイコンを変える
        if (log.statusCode !== undefined) {
          if (log.statusCode < 300) return <CheckCircle className="w-3 h-3 text-green-400" />;
          else if (log.statusCode < 400) return <AlertCircle className="w-3 h-3 text-yellow-400" />;
          else return <XCircle className="w-3 h-3 text-red-400" />;
        } else {
          return <CheckCircle className="w-3 h-3 text-green-400" />;
        }
      case 'intercept':
        return <AlertCircle className="w-3 h-3 text-yellow-400" />;
      case 'forward':
        return <Zap className="w-3 h-3 text-orange-400" />;
      case 'info':
        return <Info className="w-3 h-3 text-neutral-500" />;
    }
  };

  const getTextColor = () => {
    switch (log.type) {
      case 'request':
        return 'text-blue-300';
      case 'response':
        return 'text-green-300';
      case 'intercept':
        return 'text-yellow-300';
      case 'forward':
        return 'text-orange-300';
    }
  };

  return (
    <div className={`flex items-start gap-2 px-2 py-1.5 text-xs hover:bg-neutral-800 border-b border-neutral-800/30 ${getTextColor()}`}>
      {getIcon()}
      <div className="flex-1 min-w-0 grid grid-cols-[auto_1fr_auto_auto_auto] gap-2 items-center">
        <span className="text-neutral-500 font-mono">{log.timestamp}</span>
        {log.method && <span className="font-bold text-[10px] text-neutral-400">{log.method}</span>}
        <span className="truncate">{log.message}</span>
        {log.statusCode !== undefined && (
          <span className={`font-mono text-[10px] ${log.statusCode < 300 ? 'text-green-400' : log.statusCode < 400 ? 'text-yellow-400' : 'text-red-400'}`}>
            {log.statusCode}
          </span>
        )}
        {log.durationMs !== undefined && (
          <span className="font-mono text-[10px] text-neutral-500">{log.durationMs}ms</span>
        )}
        {log.sizeBytes !== undefined && (
          <span className="font-mono text-[10px] text-neutral-500">{log.sizeBytes}b</span>
        )}
      </div>
    </div>
  );
}

export default function ActivityLog() {
  const logs = useAppStore((s) => s.logs);

  return (
    <div className="h-full flex flex-col bg-neutral-900 border-l border-neutral-800">
      <div className="px-2 py-2 border-b border-neutral-800 bg-neutral-950">
        <h2 className="text-xs font-semibold text-neutral-400 uppercase tracking-wider">Activity Log</h2>
      </div>
      <div className="flex-1 font-mono">
        <Virtuoso
          data={logs}
          initialTopMostItemIndex={logs.length - 1} // 最初から一番下を表示
          followOutput={'smooth'} // 新しいログが来たら自動スクロール
          itemContent={(_, log) => (
            <LogEntryComponent key={log.id} log={log} />
          )}
        />
      </div>
    </div>
  );
}
