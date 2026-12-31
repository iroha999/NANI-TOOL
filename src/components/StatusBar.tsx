import { AlertTriangle, Wifi, WifiOff } from 'lucide-react';
import { useAppStore, useInterceptedCount } from '../store/store';

export default function StatusBar() {
  const intercepted = useInterceptedCount();
  const requests = useAppStore((s) => s.requests);
  const interceptEnabled = useAppStore((s) => s.interceptEnabled);
  const errorMessage = useAppStore((s) => s.errorMessage);
  const wsConnected = useAppStore((s) => s.wsConnected);
  return (
    <div className="h-6 text-[10px] font-mono bg-neutral-950 border-t border-neutral-800 flex items-center px-3 gap-6 text-neutral-400 select-none">
      <span>Proxy: {interceptEnabled ? 'INTERCEPT' : 'PASS'}</span>
      <span>Total Requests: {requests.length}</span>
      <span>Pending: {intercepted}</span>
      {errorMessage && (
        <span className="flex items-center gap-1 text-red-400 font-semibold animate-pulse">
          <AlertTriangle className="w-3 h-3" />
          {errorMessage}
        </span>
      )}
      <span className="ml-auto flex items-center gap-1">
        {wsConnected ? (
          <>
            <Wifi className="w-3 h-3 text-green-500" />
            <span className="text-green-500">Backend Connected</span>
          </>
        ) : (
          <>
            <WifiOff className="w-3 h-3 text-red-500" />
            <span className="text-red-500">Backend Offline</span>
          </>
        )}
      </span>
    </div>
  );
}
