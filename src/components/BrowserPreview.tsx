import { Globe, ArrowLeft, ArrowRight, RotateCw, ZoomIn, ZoomOut } from 'lucide-react';
import { useState, useEffect, useRef } from 'react';
import { useAppStore } from '../store/store';

// TypeScript用の型定義拡張
declare global {
  interface HTMLWebViewElement extends HTMLElement {
    src: string;
    partition: string;
    addEventListener(type: 'did-start-loading', listener: () => void): void;
    addEventListener(type: 'did-stop-loading', listener: () => void): void;
    addEventListener(type: 'dom-ready', listener: () => void): void;
    addEventListener(type: 'did-fail-load', listener: (event: Event) => void): void; // エラー用に追加
    addEventListener(type: 'console-message', listener: (event: { level: number; message: string; line: number; sourceId: string }) => void): void;
    removeEventListener(type: 'did-start-loading', listener: () => void): void;
    removeEventListener(type: 'did-stop-loading', listener: () => void): void;
    removeEventListener(type: 'dom-ready', listener: () => void): void;
    removeEventListener(type: 'did-fail-load', listener: (event: Event) => void): void;
    removeEventListener(type: 'console-message', listener: (event: { level: number; message: string; line: number; sourceId: string }) => void): void;
    reload(): void;
    goBack(): void;
    goForward(): void;
    canGoBack(): boolean;
    canGoForward(): boolean;
    getURL(): string;
    setZoomFactor(factor: number): void;
    insertCSS(css: string): void;
    openDevTools(): void;
    executeJavaScript(code: string): Promise<unknown>;
  }
}

export default function BrowserPreview() {
  const [url, setUrl] = useState('');
  const [currentSrc, setCurrentSrc] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [zoom, setZoom] = useState(100);
  
  // <webview> の ref 型。上の declare global で Electron 用メソッドを拡張している。
  const [webview, setWebview] = useState<HTMLWebViewElement | null>(null);
  
  // WebViewのDOM準備完了フラグ
  const [isDomReady, setIsDomReady] = useState(false);

  //  入力欄への参照 (フォーカス用)
  const inputRef = useRef<HTMLInputElement>(null);
  
  // Store に現在のURLを保存する関数
  const setCurrentBrowserUrl = useAppStore((s) => s.setCurrentBrowserUrl);
  
  // 強調表示するリンクURL
  const highlightedLinkUrl = useAppStore((s) => s.highlightedLinkUrl);

  //  ショートカットでWebviewの開発者ツールを開く
  useEffect(() => {
    const handleToggleDevTools = () => {
      if (webview && typeof webview.openDevTools === 'function') {
        webview.openDevTools();
      }
    };

    if (window.electronAPI && window.electronAPI.onToggleWebviewDevTools) {
      window.electronAPI.onToggleWebviewDevTools(handleToggleDevTools);
    }

    return () => {
      // クリーンアップが必要ならここで
    };
  }, [webview]);


  const handleNavigate = () => {
    let targetUrl = url.trim();
    if (!targetUrl) return; // URLが空の場合は何もしない
    if (!targetUrl.startsWith('http://') && !targetUrl.startsWith('https://')) {
        targetUrl = 'http://' + targetUrl;
        setUrl(targetUrl);
    }
    if (!isValidUrl(targetUrl)) return; // 無効なURLの場合は何もしない
    setIsLoading(true);
    setCurrentSrc(targetUrl);
  };

  // URLが有効かどうかをチェックする関数
  const isValidUrl = (urlString: string) => {
    try {
      new URL(urlString);
      return true;
    } catch {
      return false;
    }
  };

  const handleRefresh = () => {
    if (webview) {
        setIsLoading(true);
        webview.reload();
    }
  };

  const handleGoBack = () => {
    if (webview && webview.canGoBack()) {
        webview.goBack();
    }
  };

  const handleGoForward = () => {
      if (webview && webview.canGoForward()) {
          webview.goForward();
      }
  };

  //  ズーム変更をwebviewに反映させる処理
  useEffect(() => {
    const wv = webview;
    if (wv && typeof wv.setZoomFactor === 'function') {
      // dom-readyイベントが発生しているかチェック
      try {
        // 100% = 1.0, 50% = 0.5 に変換して設定
        wv.setZoomFactor(zoom / 100);
      } catch {
        // webviewが準備できていない場合は無視
        console.log('WebView not ready for zoom, will apply on dom-ready');
      }
    }
  }, [zoom, webview]);

  //  dom-ready（読み込み完了）時にもズームを適用するようイベントリスナーを追加

  useEffect(() => {
    const wv = webview;
    if (!wv) return;

    const startLoad = () => {
        setIsLoading(true);
        setIsDomReady(false); // ロード開始時はDOM準備完了フラグをリセット
    };
    const stopLoad = () => {
        setIsLoading(false);
        try {
            const currentUrl = wv.getURL();
            setUrl(currentUrl);
            // Store に現在のURLを保存（Crawler機能用）
            setCurrentBrowserUrl(currentUrl);
        } catch {
            // ignore errors when getting URL
        }
    };

    // 読み込み失敗時の処理
    const handleFailLoad = (event: Event) => {
        console.error('Webview failed to load:', event);
        setIsLoading(false);
        setIsDomReady(false);
    };
    
    // 読み込み完了時やDOM準備完了時に現在のズーム倍率を適用し直す
    const applyZoom = () => {
        if (typeof wv.setZoomFactor === 'function') {
            wv.setZoomFactor(zoom / 100);
        }
    };

    // スクロールバースタイルを適用
    const applyScrollbarStyle = () => {
        const css = `
            ::-webkit-scrollbar {
                width: 8px;
                height: 8px;
            }
            ::-webkit-scrollbar-track {
                background: #374151;
                border-radius: 4px;
            }
            ::-webkit-scrollbar-thumb {
                background: #6b7280;
                border-radius: 4px;
            }
            ::-webkit-scrollbar-thumb:hover {
                background: #9ca3af;
            }
            ::-webkit-scrollbar-corner {
                background: #374151;
            }
        `;
        wv.insertCSS(css);
    };

    //  Webview内のコンソールログを、アプリのコンソールに出力する
    const handleConsoleMessage = (event: { level: number; message: string; line: number; sourceId: string }) => {
        // level 0: log, 1: warning, 2: error
        const level = event.level;
        const message = `[Webview] ${event.message}`;
        if (level === 0) console.log(message);
        else if (level === 1) console.warn(message);
        else if (level === 2) console.error(message);
    };

    const handleDomReady = () => {
        console.log('[BrowserPreview] dom-ready event fired');
        applyZoom();
        applyScrollbarStyle();
        stopLoad();
        setIsDomReady(true); // DOM準備完了フラグをセット
    };

    wv.addEventListener('did-start-loading', startLoad);
    wv.addEventListener('did-stop-loading', stopLoad);
    wv.addEventListener('dom-ready', handleDomReady); // 統合した関数を登録
    wv.addEventListener('did-fail-load', handleFailLoad);
    //  コンソールメッセージの転送
    wv.addEventListener('console-message', handleConsoleMessage);

    return () => {
        wv.removeEventListener('did-start-loading', startLoad);
        wv.removeEventListener('did-stop-loading', stopLoad);
        wv.removeEventListener('dom-ready', handleDomReady);
        wv.removeEventListener('did-fail-load', handleFailLoad);
        //  解除
        wv.removeEventListener('console-message', handleConsoleMessage);
    };
  }, [zoom, webview, setCurrentBrowserUrl]); // zoomが変わったときもリスナー再登録

  // 強調表示するリンクが変更されたときにWebView内のリンクをハイライト
  useEffect(() => {
    // WebViewが準備できていない場合は何もしない
    if (!webview || !isDomReady) {
      console.log('[BrowserPreview] Skipping highlight: webview or isDomReady not ready', { webview: !!webview, isDomReady });
      return;
    }

    const executeHighlight = async () => {
      const highlightScript = `
        (function() {
          console.log('[NANI Highlight] Starting highlight script');
          
          // 以前のハイライトをクリア
          const previousHighlights = document.querySelectorAll('[data-nani-highlighted="true"]');
          console.log('[NANI Highlight] Clearing', previousHighlights.length, 'previous highlights');
          previousHighlights.forEach(el => {
            el.style.outline = '';
            el.style.outlineOffset = '';
            el.style.backgroundColor = '';
            el.style.boxShadow = '';
            el.removeAttribute('data-nani-highlighted');
          });

          ${highlightedLinkUrl ? `
          // 指定されたURLを持つリンクをハイライト
          const targetUrl = ${JSON.stringify(highlightedLinkUrl)};
          console.log('[NANI Highlight] Looking for URL:', targetUrl);
          const links = document.querySelectorAll('a[href]');
          console.log('[NANI Highlight] Found', links.length, 'links on page');
          let found = false;
          let matchCount = 0;
          
          links.forEach(link => {
            const href = link.href;
            if (href === targetUrl) {
              matchCount++;
              link.style.outline = '3px solid #3b82f6';
              link.style.outlineOffset = '2px';
              link.style.backgroundColor = 'rgba(59, 130, 246, 0.2)';
              link.style.boxShadow = '0 0 10px rgba(59, 130, 246, 0.5)';
              link.setAttribute('data-nani-highlighted', 'true');
              
              // 最初に見つかった要素にスクロール
              if (!found) {
                link.scrollIntoView({ behavior: 'smooth', block: 'center' });
                found = true;
              }
            }
          });
          console.log('[NANI Highlight] Highlighted', matchCount, 'matching links');
          return { found, matchCount };
          ` : `
          console.log('[NANI Highlight] No URL to highlight (cleared)');
          return { found: false, matchCount: 0 };
          `}
        })();
      `;

      try {
        console.log('[BrowserPreview] Executing highlight script for URL:', highlightedLinkUrl);
        const result = await webview.executeJavaScript(highlightScript);
        console.log('[BrowserPreview] Highlight script result:', result);
      } catch (err) {
        console.error('[BrowserPreview] Failed to execute highlight script:', err);
      }
    };

    executeHighlight();
  }, [highlightedLinkUrl, webview, isDomReady]);

  return (
    <div className="h-full flex flex-col bg-neutral-900">
      <div className="bg-neutral-950 border-b border-neutral-800 p-2 space-y-2">
        <div className="flex items-center gap-1">
          {/* 戻る・進むボタンが有効化できます */}
          <button onClick={handleGoBack} className="p-1.5 hover:bg-neutral-800 rounded transition-colors text-neutral-400">
            <ArrowLeft className="w-4 h-4" />
          </button>
          <button onClick={handleGoForward} className="p-1.5 hover:bg-neutral-800 rounded transition-colors text-neutral-400">
            <ArrowRight className="w-4 h-4" />
          </button>
          <button onClick={handleRefresh} className="p-1.5 hover:bg-neutral-800 rounded transition-colors">
            <RotateCw className={`w-4 h-4 text-neutral-400 ${isLoading ? 'animate-spin' : ''}`} />
          </button>
          <input
            ref={inputRef} //  refを割り当て
            type="text"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && handleNavigate()}
            // disabled={disabled} // ★削除
            className="flex-1 px-2 py-1 bg-neutral-800 border border-neutral-700 rounded text-xs text-neutral-200 placeholder-neutral-600 focus:outline-none focus:border-blue-500 font-mono"
            placeholder="http://example.com"
          />
          <div className="ml-2 flex items-center gap-1 border-l border-neutral-700 pl-2">
            <button
              onClick={() => setZoom(Math.max(25, zoom - 10))}
              className="p-1.5 hover:bg-neutral-800 rounded transition-colors"
              title="Zoom out"
            >
              <ZoomOut className="w-4 h-4 text-neutral-400" />
            </button>
            <span className="text-xs text-neutral-400 min-w-[3rem] text-center">{zoom}%</span>
            <button
              onClick={() => setZoom(Math.min(200, zoom + 10))}
              className="p-1.5 hover:bg-neutral-800 rounded transition-colors"
              title="Zoom in"
            >
              <ZoomIn className="w-4 h-4 text-neutral-400" />
            </button>
            <button
              onClick={() => setZoom(100)}
              className="px-2 py-1 text-xs hover:bg-neutral-800 rounded transition-colors text-neutral-400"
              title="Reset zoom"
            >
              Reset
            </button>
          </div>
        </div>
      </div>

      <div className="flex-1 overflow-hidden bg-white relative">
        <div className="w-full h-full">
          {isValidUrl(currentSrc) && currentSrc ? (
            <webview
                ref={setWebview}
                src={currentSrc}
                className="w-full h-full"
                partition="persist:nani-proxy"
                style={{ width: '100%', height: '100%' }}
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center "> 
              <img src="logo.png" alt="Browser Placeholder" />
              {/* <div className="text-neutral-400">Enter a URL to start</div> */}
            </div>
          )}
        </div>
        
        {isLoading && (
            <div className="absolute inset-0 bg-neutral-900/10 flex items-center justify-center pointer-events-none">
                <Globe className="w-12 h-12 text-blue-500 animate-pulse" />
            </div>
        )}
      </div>
    </div>
  );
}
