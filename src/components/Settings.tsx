import { X, Settings as SettingsIcon, AlertTriangle, CheckCircle, ChevronRight } from 'lucide-react';
import { useState, useEffect } from 'react';
import { useAppStore } from '../store/store';

interface SettingsProps {
  onClose: () => void;
}

interface SettingItem {
  id: string;
  title: string;
  description: string;
  icon: React.ReactNode;
}

const settingItems: SettingItem[] = [
  {
    id: 'ports',
    title: 'ポート設定',
    description: 'APIサーバとプロキシのポート番号を変更',
    icon: <SettingsIcon className="w-4 h-4" />
  }
];

export default function Settings({ onClose }: SettingsProps) {
  const [selectedItem, setSelectedItem] = useState<string>('ports');

  const renderContent = () => {
    switch (selectedItem) {
      case 'ports':
        return <PortSettings onClose={onClose} />;
      default:
        return <div>設定項目を選択してください</div>;
    }
  };

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
      <div className="bg-neutral-800 border border-neutral-700 rounded-lg w-full max-w-4xl h-[600px] mx-4 overflow-hidden">
        <div className="flex items-center justify-between p-6 border-b border-neutral-700">
          <div className="flex items-center gap-2">
            <SettingsIcon className="w-5 h-5 text-neutral-300" />
            <h3 className="text-lg font-semibold text-neutral-100">Settings</h3>
          </div>
          <button
            onClick={onClose}
            className="text-neutral-400 hover:text-neutral-200"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex h-full">
          {/* 左側: 設定項目リスト */}
          <div className="w-64 border-r border-neutral-700 p-4">
            <div className="space-y-2">
              {settingItems.map((item) => (
                <button
                  key={item.id}
                  onClick={() => setSelectedItem(item.id)}
                  className={`w-full flex items-center gap-3 p-3 rounded-lg text-left transition-colors ${
                    selectedItem === item.id
                      ? 'bg-blue-600 text-white'
                      : 'text-neutral-300 hover:bg-neutral-700'
                  }`}
                >
                  {item.icon}
                  <div className="flex-1">
                    <div className="font-medium">{item.title}</div>
                    <div className={`text-xs mt-1 ${
                      selectedItem === item.id ? 'text-blue-100' : 'text-neutral-500'
                    }`}>
                      {item.description}
                    </div>
                  </div>
                  {selectedItem === item.id && (
                    <ChevronRight className="w-4 h-4" />
                  )}
                </button>
              ))}
            </div>
          </div>

          {/* 右側: 設定内容 */}
          <div className="flex-1 p-6 overflow-y-auto">
            {renderContent()}
          </div>
        </div>
      </div>
    </div>
  );
}

function PortSettings({ onClose }: { onClose: () => void }) {
  const store = useAppStore.getState();
  const { apiPort, proxyPort, setPorts, restartBackend } = store;
  const [localApiPort, setLocalApiPort] = useState(apiPort.toString());
  const [localProxyPort, setLocalProxyPort] = useState(proxyPort.toString());
  const [isRestarting, setIsRestarting] = useState(false);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Update local state when store ports change
  useEffect(() => {
    setLocalApiPort(apiPort.toString());
    setLocalProxyPort(proxyPort.toString());
  }, [apiPort, proxyPort]);

  const validatePort = (port: string): boolean => {
    const num = parseInt(port);
    return !isNaN(num) && num >= 1024 && num <= 65535;
  };

  const checkPortAvailable = async (port: number): Promise<boolean> => {
    try {
      // 何らかのHTTP応答が返れば、そのポートで何かが待ち受けている＝使用中とみなす
      // （ステータスコードの内容は問わない。404等でも「応答した」事実が重要）
      await fetch(`http://127.0.0.1:${port}/api/intercept/mode`, {
        method: 'GET',
        signal: AbortSignal.timeout(1000)
      });
      return false; // 応答あり → 使用中
    } catch {
      // 接続拒否/タイムアウト → 空きとみなす
      return true;
    }
  };

  const handleSave = async () => {
    const apiNum = parseInt(localApiPort);
    const proxyNum = parseInt(localProxyPort);

    if (!validatePort(localApiPort) || !validatePort(localProxyPort)) {
      setMessage({ type: 'error', text: 'ポート番号は1024-65535の範囲で入力してください。' });
      return;
    }

    if (apiNum === proxyNum) {
      setMessage({ type: 'error', text: 'APIポートとプロキシポートは異なる値を設定してください。' });
      return;
    }

    // Update CSP headers for new ports before checking availability
    try {
      await window.electronAPI.updateCSPHeaders(apiNum, proxyNum);
    } catch (error) {
      console.error('Failed to update CSP headers:', error);
      setMessage({ type: 'error', text: 'CSPヘッダーの更新に失敗しました。' });
      return;
    }

    // Check if new ports are available (skip if same as current)
    if (apiNum !== apiPort) {
      const apiAvailable = await checkPortAvailable(apiNum);
      if (!apiAvailable) {
        setMessage({ type: 'error', text: `ポート ${apiNum} は既に使用されています。` });
        return;
      }
    }

    if (proxyNum !== proxyPort) {
      const proxyAvailable = await checkPortAvailable(proxyNum);
      if (!proxyAvailable) {
        setMessage({ type: 'error', text: `ポート ${proxyNum} は既に使用されています。` });
        return;
      }
    }

    setIsRestarting(true);
    setMessage(null);

    try {
      setPorts(apiNum, proxyNum);

      // Save ports to config file BEFORE restarting backend
      await window.electronAPI.savePorts({ apiPort: apiNum, proxyPort: proxyNum });

      await restartBackend();

      // WebSocketの再接続は App 側の effect が apiPort の変化を検知して自動で行う
      // （ここでは setPorts により apiPort を更新済み）。バックエンド起動待ちは
      // 再接続ループ側でリトライされる。
      await new Promise(resolve => setTimeout(resolve, 2000));

      // Update local state to reflect the new ports
      setLocalApiPort(apiNum.toString());
      setLocalProxyPort(proxyNum.toString());
      setMessage({ type: 'success', text: 'ポート設定を変更し、バックエンドを再起動しました。' });
      // Close the modal after successful update
      setTimeout(() => onClose(), 2000);
    } catch (error) {
      console.error('Backend restart failed:', error);
      setMessage({ type: 'error', text: 'バックエンドの再起動に失敗しました。' });
    } finally {
      setIsRestarting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h4 className="text-lg font-semibold text-neutral-100 mb-2">ポート設定</h4>
        <p className="text-neutral-400 text-sm">
          NANI TOOLのAPIサーバとプロキシサーバのポート番号を変更できます。
        </p>
      </div>

      <div className="space-y-4">
        <div>
          <label className="block text-sm font-medium text-neutral-300 mb-2">
            APIサーバポート
          </label>
          <input
            type="number"
            value={localApiPort}
            onChange={(e) => setLocalApiPort(e.target.value)}
            disabled={isRestarting}
            className="w-full px-3 py-2 bg-neutral-900 border border-neutral-700 rounded text-neutral-100 focus:border-blue-500 outline-none disabled:opacity-50 disabled:cursor-not-allowed"
            placeholder="8081"
            min="1024"
            max="65535"
          />
          <p className="text-xs text-neutral-500 mt-1">
            通信ハブ（API）のポート番号（デフォルト: 8081）
          </p>
        </div>

        <div>
          <label className="block text-sm font-medium text-neutral-300 mb-2">
            プロキシポート
          </label>
          <input
            type="number"
            value={localProxyPort}
            onChange={(e) => setLocalProxyPort(e.target.value)}
            disabled={isRestarting}
            className="w-full px-3 py-2 bg-neutral-900 border border-neutral-700 rounded text-neutral-100 focus:border-blue-500 outline-none disabled:opacity-50 disabled:cursor-not-allowed"
            placeholder="18080"
            min="1024"
            max="65535"
          />
          <p className="text-xs text-neutral-500 mt-1">
            mitmproxyのポート番号（デフォルト: 18080）
          </p>
        </div>

        {message && (
          <div className={`flex items-center gap-2 p-3 rounded ${
            message.type === 'success'
              ? 'bg-green-900/20 border border-green-700 text-green-300'
              : 'bg-red-900/20 border border-red-700 text-red-300'
          }`}>
            {message.type === 'success' ? (
              <CheckCircle className="w-4 h-4" />
            ) : (
              <AlertTriangle className="w-4 h-4" />
            )}
            <span className="text-sm">{message.text}</span>
          </div>
        )}

        <div className="flex gap-3 justify-end pt-4">
          <button
            onClick={() => {
              setLocalApiPort('8081');
              setLocalProxyPort('18080');
            }}
            className="px-4 py-2 bg-neutral-600 text-white rounded hover:bg-neutral-700 transition-colors"
          >
            デフォルトに戻す
          </button>
          <button
            onClick={handleSave}
            disabled={isRestarting}
            className="px-4 py-2 bg-blue-600 text-white rounded hover:bg-blue-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {isRestarting ? '再起動中...' : '保存して再起動'}
          </button>
        </div>
      </div>
    </div>
  );
}
