import { useEffect, useState } from 'react';
import { Panel, PanelGroup, PanelResizeHandle } from 'react-resizable-panels';
import Toolbar from './components/Toolbar';
import BrowserPreview from './components/BrowserPreview';
import PageTree from './components/PageTree';
import RequestEditor from './components/RequestEditor';
import ActivityLog from './components/ActivityLog';
import StatusBar from './components/StatusBar';
import Repeater from './components/Repeater';
import RestApiTool from './components/RestApiTool';
import ResponseViewer from './components/ResponseViewer';
import WelcomeScreen from './components/WelcomeScreen';
import { useAppStore, useSelectedRequest, useSelectedResponse, useWebSocketConnection } from './store/store';

function App() {
  const [showWelcome, setShowWelcome] = useState(true);
  const [portsLoaded, setPortsLoaded] = useState(false);
  const selectedRequest = useSelectedRequest();
  const selectedResponse = useSelectedResponse();
  const { connect } = useWebSocketConnection();
  const setPorts = useAppStore((s) => s.setPorts);
  // apiPort が変わったら WebSocket を張り直すため購読する
  const apiPort = useAppStore((s) => s.apiPort);

  // 右パネルのタブ切り替え用ステート
  const [rightTab, setRightTab] = useState<'repeater' | 'restapi'>('repeater');

  // リセットトリガーを監視
  const resetTrigger = useAppStore((s) => s.resetTrigger);

  // Load saved port configuration on startup
  useEffect(() => {
    const loadPorts = async () => {
      try {
        if (window.electronAPI?.getPorts) {
          const ports = await window.electronAPI.getPorts();
          console.log('[App] Loaded ports from config:', ports);
          setPorts(ports.apiPort, ports.proxyPort);
        }
      } catch (error) {
        console.error('[App] Failed to load ports:', error);
      }
      setPortsLoaded(true);
    };
    loadPorts();
  }, [setPorts]);

  // WebSocket接続はこのeffectが単一の所有者。
  // ポート読込後に接続し、apiPortが変わったら張り直す（旧接続は確実に破棄）。
  // これにより、ポート変更時に接続と再接続ループが多重化・リークするのを防ぐ。
  useEffect(() => {
    if (!portsLoaded) return;

    const handle = connect();
    // 現在のソケットを閉じ、再接続ループも止める(多重接続・リーク防止)
    return () => handle.cleanup();
    // connect は getState() 経由で最新ポートを読むため依存に含めない（毎renderでの再接続を避ける）
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [portsLoaded, apiPort]);

  if (showWelcome) {
    return <WelcomeScreen onStart={() => setShowWelcome(false)} />;
  }

  return (
    <div className="h-screen bg-neutral-900 text-neutral-100 flex flex-col">
      <Toolbar />
      <PanelGroup direction="vertical" autoSaveId="main-vertical-layout" className="flex-1">
        {/* 上段: 左=ページツリー + 中央=Webページ + 右=タブ切り替えパネル */}
        <Panel defaultSize={60} minSize={40}>
          <PanelGroup direction="horizontal" autoSaveId="top-row-layout">
            <Panel defaultSize={18} minSize={14} maxSize={26} collapsible>
              <PageTree />
            </Panel>
            <PanelResizeHandle className="w-px bg-neutral-800 hover:bg-blue-500 transition-colors relative z-10" />
            <Panel defaultSize={62} minSize={46}>
              <BrowserPreview key={resetTrigger} />
            </Panel>
            <PanelResizeHandle className="w-px bg-neutral-800 hover:bg-blue-500 transition-colors relative z-10" />
            <Panel defaultSize={20} minSize={16} maxSize={40}>
              <div className="h-full flex flex-col overflow-hidden">
                {/* タブUI */}
                <div className="flex border-b border-neutral-800 bg-neutral-950">
                  <button
                    onClick={() => setRightTab('repeater')}
                    className={`px-4 py-2 text-xs font-bold ${rightTab === 'repeater' ? 'border-b-2 border-blue-500 text-blue-100 bg-neutral-900' : 'border-transparent text-neutral-500 hover:text-neutral-300'}`}
                  >
                    Repeater
                  </button>
                  <button
                    onClick={() => setRightTab('restapi')}
                    className={`px-4 py-2 text-xs font-bold ${rightTab === 'restapi' ? 'border-b-2 border-blue-500 text-blue-100 bg-neutral-900' : 'border-transparent text-neutral-500 hover:text-neutral-300'}`}
                  >
                    REST API
                  </button>
                </div>
                <div className="flex-1 min-h-0 flex flex-col">
                  {rightTab === 'repeater' && <Repeater />}
                  {rightTab === 'restapi' && <RestApiTool />}
                </div>
              </div>
            </Panel>
          </PanelGroup>
        </Panel>

        <PanelResizeHandle className="h-px bg-neutral-800 hover:bg-blue-500 transition-colors relative z-10" />

        {/* 下段: 左=リクエスト編集 / 中央=レスポンス / 右=ログ */}
        <Panel defaultSize={40}>
          <PanelGroup direction="horizontal" autoSaveId="bottom-row-layout">
            <Panel defaultSize={34} minSize={26}>
              <RequestEditor request={selectedRequest} />
            </Panel>
            <PanelResizeHandle className="w-px bg-neutral-800 hover:bg-blue-500 transition-colors relative z-10" />
            <Panel defaultSize={36} minSize={26}>
              <ResponseViewer response={selectedResponse} />
            </Panel>
            <PanelResizeHandle className="w-px bg-neutral-800 hover:bg-blue-500 transition-colors relative z-10" />
            <Panel defaultSize={30} minSize={22}>
              <ActivityLog />
            </Panel>
          </PanelGroup>
        </Panel>
      </PanelGroup>
      <StatusBar />
    </div>
  );
}

export default App;
