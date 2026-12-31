import { Power, Zap, RotateCcw, X, Settings as SettingsIcon } from 'lucide-react';
import { useState } from 'react';
import { useAppStore } from '../store/store';
import Settings from './Settings';

export default function Toolbar() {
  // Use separate selectors to avoid returning a new object each render
  const interceptEnabled = useAppStore((s) => s.interceptEnabled);
  const toggleIntercept = useAppStore((s) => s.toggleIntercept);
  const resetAll = useAppStore((s) => s.resetAll);
  const [showConfirm, setShowConfirm] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  return (
    <div className="h-14 bg-neutral-950 border-b border-neutral-800 flex items-center px-4 gap-4">
      <div className="flex items-center gap-2">
        <span className="text-sm font-semibold">NANI TOOL</span>
      </div>

      <div className="flex-1 border-l border-neutral-800 pl-4 flex items-center gap-4">
        <button
          onClick={toggleIntercept}
          className={`flex items-center gap-2 px-3 py-1.5 rounded text-xs font-medium transition-colors ${
            interceptEnabled
              ? 'bg-red-900 text-red-200 hover:bg-red-800'
              : 'bg-neutral-800 text-neutral-400 hover:bg-neutral-700'
          }`}
        >
          {interceptEnabled ? (
            <>
              <Zap className="w-3 h-3" />
              Intercept ON
            </>
          ) : (
            <>
              <Power className="w-3 h-3" />
              Intercept OFF
            </>
          )}
        </button>

        <button
          onClick={() => setShowConfirm(true)}
          className="flex items-center gap-2 px-3 py-1.5 rounded text-xs font-medium bg-neutral-800 text-neutral-400 hover:bg-neutral-700 transition-colors"
        >
          <RotateCcw className="w-3 h-3" />
          Reset All
        </button>

        <button
          onClick={() => setShowSettings(true)}
          className="flex items-center gap-2 px-3 py-1.5 rounded text-xs font-medium bg-neutral-800 text-neutral-400 hover:bg-neutral-700 transition-colors"
        >
          <SettingsIcon className="w-3 h-3" />
          Settings
        </button>
      </div>

      {/* Reset Confirmation Modal */}
      {showConfirm && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
          <div className="bg-neutral-800 border border-neutral-700 rounded-lg p-6 max-w-md w-full mx-4">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-semibold text-neutral-100">Reset All Data</h3>
              <button
                onClick={() => setShowConfirm(false)}
                className="text-neutral-400 hover:text-neutral-200"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-neutral-300 mb-6">
              Are you sure you want to reset all data? This action cannot be undone.
            </p>
            <div className="flex gap-3 justify-end">
              <button
                onClick={() => setShowConfirm(false)}
                className="px-4 py-2 bg-neutral-700 text-neutral-300 rounded hover:bg-neutral-600 transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={() => {
                  resetAll();
                  setShowConfirm(false);
                }}
                className="px-4 py-2 bg-red-600 text-white rounded hover:bg-red-700 transition-colors"
              >
                Reset All
              </button>
            </div>
          </div>
        </div>
      )}

      {showSettings && <Settings onClose={() => setShowSettings(false)} />}
    </div>
  );
}
