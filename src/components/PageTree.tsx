import { ChevronRight, ChevronDown, Globe, Lock, Link2, ExternalLink, RefreshCw, Search, Eye, EyeOff } from 'lucide-react';
import { useState, useMemo, useRef, useCallback } from 'react';
import { useAppStore } from '../store/store';

interface PageNode {
  id: string;
  label: string;
  fullPath: string;
  method?: string;
  requestId?: string;
  pending?: boolean;
  count?: number;
  children?: PageNode[];
}

interface CrawledLink {
  href: string;
  text: string;
  absolute_url: string;
}

function PageNodeComponent({ node, level = 0 }: { node: PageNode; level?: number }) {
  const [isOpen, setIsOpen] = useState(true);
  const hasChildren = !!(node.children && node.children.length);
  const selectRequest = useAppStore((s) => s.selectRequest);
  const selectedRequestId = useAppStore((s) => s.selectedRequestId);
  const isSelected = node.requestId === selectedRequestId;
  const isPending = node.pending;
  
  return (
    <div>
      <div
        className={`flex items-center gap-1.5 px-2 py-1 cursor-pointer text-xs group transition-colors ${
          isSelected
            ? 'bg-blue-900 border-l-2 border-blue-500'
            : isPending
            ? 'bg-yellow-900/40 hover:bg-yellow-900/60'
            : 'hover:bg-neutral-800'
        }`}
        style={{ paddingLeft: `${level * 12 + 8}px` }}
        onClick={() => (hasChildren ? setIsOpen(!isOpen) : node.requestId && selectRequest(node.requestId))}
      >
        {hasChildren ? (
          isOpen ? (
            <ChevronDown className="w-3 h-3 flex-shrink-0 text-neutral-600" />
          ) : (
            <ChevronRight className="w-3 h-3 flex-shrink-0 text-neutral-600" />
          )
        ) : (
          <span className="w-3" />
        )}
        {node.requestId && node.method && node.method !== 'GET' ? (
          <Lock className={`w-3 h-3 flex-shrink-0 ${
            isPending ? 'text-yellow-400' : 'text-orange-400'
          }`} />
        ) : (
          <Globe className="w-3 h-3 flex-shrink-0 text-neutral-600" />
        )}
        <span className={`flex-1 truncate transition-colors ${
          isSelected ? 'text-blue-100 font-medium' : isPending ? 'text-yellow-200' : 'text-neutral-300 group-hover:text-neutral-100'
        }`}>
          {node.label}
        </span>
        {node.method && (
          <span className="text-xs font-mono flex-shrink-0 text-neutral-500">{node.method}</span>
        )}
        {node.count && node.count > 1 && (
          <span className="ml-2 text-xs font-medium text-neutral-400">×{node.count}</span>
        )}
      </div>
      {isOpen && hasChildren && (
        <div>
          {node.children!.map((child) => (
            <PageNodeComponent key={child.id} node={child} level={level + 1} />
          ))}
        </div>
      )}
    </div>
  );
}

// Crawlerコンポーネント
function Crawler() {
  const currentBrowserUrl = useAppStore((s) => s.currentBrowserUrl);
  const apiPort = useAppStore((s) => s.apiPort);
  const [links, setLinks] = useState<CrawledLink[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [lastCrawledUrl, setLastCrawledUrl] = useState<string | null>(null);

  const crawlCurrentPage = useCallback(async () => {
    if (!currentBrowserUrl) {
      setError('ブラウザでページを開いてください');
      return;
    }

    setIsLoading(true);
    setError(null);
    setLinks([]);

    try {
      const response = await fetch(`http://127.0.0.1:${apiPort}/api/crawler/links`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: currentBrowserUrl }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || 'クロールに失敗しました');
      }

      setLinks(data.links || []);
      setLastCrawledUrl(currentBrowserUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'クロールに失敗しました');
    } finally {
      setIsLoading(false);
    }
  }, [currentBrowserUrl, apiPort]);

  // フィルタリングされたリンク
  const filteredLinks = useMemo(() => {
    if (!searchTerm) return links;
    const term = searchTerm.toLowerCase();
    return links.filter(
      (link) =>
        link.absolute_url.toLowerCase().includes(term) ||
        link.text.toLowerCase().includes(term)
    );
  }, [links, searchTerm]);

  // ドメイン別にグループ化
  const groupedLinks = useMemo(() => {
    const groups: Record<string, CrawledLink[]> = {};
    filteredLinks.forEach((link) => {
      try {
        const url = new URL(link.absolute_url);
        const domain = url.hostname;
        if (!groups[domain]) {
          groups[domain] = [];
        }
        groups[domain].push(link);
      } catch {
        // 無効なURLはスキップ
      }
    });
    return groups;
  }, [filteredLinks]);

  return (
    <div className="h-full flex flex-col bg-neutral-900">
      {/* ヘッダー部分 */}
      <div className="p-2 border-b border-neutral-800 space-y-2">
        <div className="flex items-center gap-2">
          <button
            onClick={crawlCurrentPage}
            disabled={isLoading || !currentBrowserUrl}
            className={`flex-1 flex items-center justify-center gap-2 px-3 py-1.5 rounded text-xs font-medium transition-colors ${
              isLoading || !currentBrowserUrl
                ? 'bg-neutral-700 text-neutral-500 cursor-not-allowed'
                : 'bg-blue-600 hover:bg-blue-500 text-white'
            }`}
          >
            <RefreshCw className={`w-3 h-3 ${isLoading ? 'animate-spin' : ''}`} />
            {isLoading ? 'クロール中...' : 'リンクを取得'}
          </button>
        </div>
        
        {currentBrowserUrl && (
          <div className="text-xs text-neutral-500 truncate" title={currentBrowserUrl}>
            対象: {currentBrowserUrl}
          </div>
        )}
        
        {links.length > 0 && (
          <div className="relative">
            <Search className="absolute left-2 top-1/2 -translate-y-1/2 w-3 h-3 text-neutral-500" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="リンクを検索..."
              className="w-full pl-7 pr-2 py-1 bg-neutral-800 border border-neutral-700 rounded text-xs text-neutral-200 placeholder-neutral-600 focus:outline-none focus:border-blue-500"
            />
          </div>
        )}
      </div>

      {/* リンク一覧 */}
      <div className="flex-1 overflow-y-auto">
        {error && (
          <div className="p-3 m-2 bg-red-900/30 border border-red-800 rounded text-xs text-red-300">
            {error}
          </div>
        )}

        {!currentBrowserUrl && !error && (
          <div className="p-4 text-center text-xs text-neutral-500">
            ブラウザでページを開いて「リンクを取得」をクリックしてください
          </div>
        )}

        {currentBrowserUrl && links.length === 0 && !isLoading && !error && lastCrawledUrl && (
          <div className="p-4 text-center text-xs text-neutral-500">
            リンクが見つかりませんでした
          </div>
        )}

        {currentBrowserUrl && links.length === 0 && !isLoading && !error && !lastCrawledUrl && (
          <div className="p-4 text-center text-xs text-neutral-500">
            「リンクを取得」ボタンをクリックして、現在のページからリンクを抽出します
          </div>
        )}

        {Object.entries(groupedLinks).map(([domain, domainLinks]) => (
          <DomainLinkGroup key={domain} domain={domain} links={domainLinks} />
        ))}
      </div>

      {/* フッター（統計） */}
      {links.length > 0 && (
        <div className="px-2 py-1.5 border-t border-neutral-800 bg-neutral-950">
          <div className="text-xs text-neutral-500">
            {filteredLinks.length === links.length
              ? `${links.length} 件のリンク`
              : `${filteredLinks.length} / ${links.length} 件`}
          </div>
        </div>
      )}
    </div>
  );
}

// ドメイン別リンクグループ
function DomainLinkGroup({ domain, links }: { domain: string; links: CrawledLink[] }) {
  const [isOpen, setIsOpen] = useState(true);

  return (
    <div>
      <div
        className="flex items-center gap-1.5 px-2 py-1.5 cursor-pointer text-xs bg-neutral-800/50 hover:bg-neutral-800 transition-colors sticky top-0"
        onClick={() => setIsOpen(!isOpen)}
      >
        {isOpen ? (
          <ChevronDown className="w-3 h-3 flex-shrink-0 text-neutral-500" />
        ) : (
          <ChevronRight className="w-3 h-3 flex-shrink-0 text-neutral-500" />
        )}
        <Globe className="w-3 h-3 flex-shrink-0 text-blue-400" />
        <span className="flex-1 truncate text-neutral-300 font-medium">{domain}</span>
        <span className="text-neutral-500">{links.length}</span>
      </div>
      {isOpen && (
        <div>
          {links.map((link, index) => (
            <LinkItem key={`${link.absolute_url}-${index}`} link={link} />
          ))}
        </div>
      )}
    </div>
  );
}

// 個別リンクアイテム
function LinkItem({ link }: { link: CrawledLink }) {
  const [showCopied, setShowCopied] = useState(false);
  const highlightedLinkUrl = useAppStore((s) => s.highlightedLinkUrl);
  const setHighlightedLinkUrl = useAppStore((s) => s.setHighlightedLinkUrl);
  
  const isHighlighted = highlightedLinkUrl === link.absolute_url;

  const handleCopy = async (e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(link.absolute_url);
      setShowCopied(true);
      setTimeout(() => setShowCopied(false), 1500);
    } catch {
      // コピー失敗
    }
  };

  const handleOpenExternal = (e: React.MouseEvent) => {
    e.stopPropagation();
    window.open(link.absolute_url, '_blank');
  };

  // リンクをクリックしてWebView内で強調表示
  const handleHighlight = () => {
    if (isHighlighted) {
      // 既にハイライト中の場合は解除
      setHighlightedLinkUrl(null);
    } else {
      // ハイライトを設定
      setHighlightedLinkUrl(link.absolute_url);
    }
  };

  // URLからパス部分を取得
  let displayPath = link.href;
  try {
    const url = new URL(link.absolute_url);
    displayPath = url.pathname + url.search + url.hash;
  } catch {
    // 無効なURLの場合はhrefをそのまま使用
  }

  return (
    <div
      className={`group flex items-center gap-1.5 px-2 py-1 pl-8 cursor-pointer transition-colors text-xs ${
        isHighlighted
          ? 'bg-blue-900/50 border-l-2 border-blue-500'
          : 'hover:bg-neutral-800'
      }`}
      onClick={handleHighlight}
    >
      <Link2 className={`w-3 h-3 flex-shrink-0 ${isHighlighted ? 'text-blue-400' : 'text-neutral-600'}`} />
      <div className="flex-1 min-w-0">
        <div className={`truncate ${isHighlighted ? 'text-blue-100' : 'text-neutral-300 group-hover:text-neutral-100'}`} title={link.absolute_url}>
          {displayPath || '/'}
        </div>
        {link.text && (
          <div className="truncate text-neutral-500 text-[10px]" title={link.text}>
            {link.text}
          </div>
        )}
      </div>
      <div className={`flex items-center gap-1 ${isHighlighted ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'} transition-opacity`}>
        {isHighlighted ? (
          <button
            onClick={(e) => { e.stopPropagation(); setHighlightedLinkUrl(null); }}
            className="p-1 hover:bg-neutral-700 rounded transition-colors"
            title="ハイライト解除"
          >
            <EyeOff className="w-3 h-3 text-blue-400" />
          </button>
        ) : (
          <button
            onClick={(e) => { e.stopPropagation(); setHighlightedLinkUrl(link.absolute_url); }}
            className="p-1 hover:bg-neutral-700 rounded transition-colors"
            title="WebView内でハイライト"
          >
            <Eye className="w-3 h-3 text-neutral-400" />
          </button>
        )}
        <button
          onClick={handleCopy}
          className="p-1 hover:bg-neutral-700 rounded transition-colors"
          title="URLをコピー"
        >
          {showCopied ? (
            <span className="text-green-400 text-[10px]">✓</span>
          ) : (
            <span className="text-neutral-400 text-[10px]">📋</span>
          )}
        </button>
        <button
          onClick={handleOpenExternal}
          className="p-1 hover:bg-neutral-700 rounded transition-colors"
          title="外部ブラウザで開く"
        >
          <ExternalLink className="w-3 h-3 text-neutral-400" />
        </button>
      </div>
    </div>
  );
}

export default function PageTree() {
  const [activeTab, setActiveTab] = useState<'tree' | 'crawler'>('tree');
  const requests = useAppStore((s) => s.requests);
  // Cache URL parsing between renders to avoid repeated new URL() calls
  const parsedUrlCache = useRef<Record<string, URL | null>>({});

  const tree = useMemo<PageNode[]>(() => {
    // Build host -> path segment hierarchy
    const hostMap: Record<string, PageNode> = {};
    requests.forEach((r) => {
      try {
        let u = parsedUrlCache.current[r.url];
        if (u === undefined) {
          try {
            u = new URL(r.url);
          } catch {
            u = null;
          }
          parsedUrlCache.current[r.url] = u;
        }
        if (!u) return;
        if (!hostMap[u.host]) {
          hostMap[u.host] = {
            id: u.host,
            label: u.host,
            fullPath: u.host,
            children: [],
          };
        }
        const hostNode = hostMap[u.host];
        const segments = u.pathname.split('/').filter(Boolean);
        let current = hostNode;
        segments.forEach((seg) => {
          const existing = current.children?.find((c) => c.label === seg);
          if (existing) {
            current = existing;
          } else {
            const newNode: PageNode = {
              id: `${current.id}/${seg}`,
              label: seg,
              fullPath: `${current.fullPath}/${seg}`,
              children: [],
            };
            current.children!.push(newNode);
            current = newNode;
          }
        });
        // Leaf request node: aggregate multiple requests for the same URL
        const leafLabel = `${r.method} ${segments.length ? segments[segments.length - 1] : '/'}`;
        (current.children ||= []);
        const existingLeaf = current.children.find((c) => c.fullPath === r.url);
        if (existingLeaf) {
          existingLeaf.pending = existingLeaf.pending || r.pending;
          existingLeaf.requestId = r.id; // keep latest request id for selection
          existingLeaf.count = (existingLeaf.count || 1) + 1;
        } else {
          const leaf: PageNode = {
            id: r.id,
            label: leafLabel,
            fullPath: r.url,
            method: r.method,
            requestId: r.id,
            pending: r.pending,
            count: 1,
          };
          current.children.push(leaf);
        }
      } catch {
        // ignore malformed URL
      }
    });
    return Object.values(hostMap);
  }, [requests]);

  return (
    <div className="h-full flex flex-col bg-neutral-900 border-r border-neutral-800">
      {/* タブヘッダー */}
      <div className="flex border-b border-neutral-800 bg-neutral-950">
        <button
          onClick={() => setActiveTab('tree')}
          className={`flex-1 px-2 py-2 text-xs font-semibold uppercase tracking-wider transition-colors ${
            activeTab === 'tree'
              ? 'text-blue-400 border-b-2 border-blue-500 bg-neutral-900'
              : 'text-neutral-500 hover:text-neutral-300'
          }`}
        >
          Page Tree
        </button>
        <button
          onClick={() => setActiveTab('crawler')}
          className={`flex-1 px-2 py-2 text-xs font-semibold uppercase tracking-wider transition-colors ${
            activeTab === 'crawler'
              ? 'text-blue-400 border-b-2 border-blue-500 bg-neutral-900'
              : 'text-neutral-500 hover:text-neutral-300'
          }`}
        >
          Crawler
        </button>
      </div>
      
      {/* タブコンテンツ */}
      <div className="flex-1 overflow-hidden">
        {activeTab === 'tree' ? (
          <div className="h-full overflow-y-auto">
            {tree.map((node) => (
              <PageNodeComponent key={node.id} node={node} />
            ))}
          </div>
        ) : (
          <Crawler />
        )}
      </div>
    </div>
  );
}
