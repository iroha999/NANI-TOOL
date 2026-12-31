// Zustand ストアの純粋な状態遷移のテスト(Vitest)
//
// ネットワーク(fetch)や window に依存しないアクションのみを対象とする。
// ストアは React 外から getState()/setState() で直接操作できる。

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { useAppStore } from './store';
import type { RequestPayload, ResponsePayload } from '../types';

// --- テスト用ファクトリ ---
function makeRequest(over: Partial<RequestPayload> = {}): RequestPayload {
  return {
    id: 'r1',
    timestamp: 1,
    method: 'GET',
    url: 'http://t.test/',
    protocol: 'http',
    headers: [],
    body: '',
    intercepted: false,
    modified: false,
    tags: [],
    ...over,
  };
}

function makeResponse(over: Partial<ResponsePayload> = {}): ResponsePayload {
  return {
    id: 'resp1',
    requestId: 'r1',
    timestamp: 1,
    statusCode: 200,
    statusText: 'OK',
    headers: [],
    body: 'hi',
    ...over,
  };
}

// 各テスト前に state を既知の初期状態へ戻す(モジュール単一インスタンスのため)
beforeEach(() => {
  useAppStore.setState({
    interceptEnabled: false,
    requests: [],
    responses: [],
    logs: [],
    selectedRequestId: null,
    selectedResponseId: null,
    lastProcessedRequestId: null,
    errorMessage: null,
    apiPort: 8081,
    proxyPort: 18080,
    repeaterTabs: [],
    activeRepeaterTabId: null,
  });
});

describe('addRequest', () => {
  it('新規リクエストを追加し、request ログを 1件積む', () => {
    useAppStore.getState().addRequest(makeRequest({ id: 'a' }));
    const s = useAppStore.getState();
    expect(s.requests).toHaveLength(1);
    expect(s.logs.filter((l) => l.type === 'request')).toHaveLength(1);
  });

  it('pending リクエストは自動選択される', () => {
    useAppStore.getState().addRequest(makeRequest({ id: 'p', pending: true }));
    expect(useAppStore.getState().selectedRequestId).toBe('p');
  });

  it('同一 id の再投入は追加ではなくマージ(件数は増えずログも増えない)', () => {
    const add = useAppStore.getState().addRequest;
    add(makeRequest({ id: 'dup', pending: true }));
    add(makeRequest({ id: 'dup', pending: false, body: 'updated' }));
    const s = useAppStore.getState();
    expect(s.requests).toHaveLength(1);
    expect(s.requests[0].body).toBe('updated');
    expect(s.logs.filter((l) => l.type === 'request')).toHaveLength(1);
  });
});

describe('addResponse', () => {
  it('レスポンスをリクエストに紐付け、response ログを積む', () => {
    const st = useAppStore.getState();
    st.addRequest(makeRequest({ id: 'r1', pending: true }));
    st.addResponse(makeResponse({ id: 'resp1', requestId: 'r1' }));
    const s = useAppStore.getState();
    expect(s.responses).toHaveLength(1);
    expect(s.requests[0].linkedResponseId).toBe('resp1');
    expect(s.logs.filter((l) => l.type === 'response')).toHaveLength(1);
  });

  it('表示中リクエストのレスポンスなら selectedResponseId が設定される', () => {
    const st = useAppStore.getState();
    st.addRequest(makeRequest({ id: 'r1', pending: true })); // 自動選択
    st.addResponse(makeResponse({ id: 'resp1', requestId: 'r1' }));
    expect(useAppStore.getState().selectedResponseId).toBe('resp1');
  });
});

describe('removeRequest', () => {
  it('削除し、選択中なら次の pending へ選択を移す', () => {
    const st = useAppStore.getState();
    st.addRequest(makeRequest({ id: 'r1', pending: true }));
    st.addRequest(makeRequest({ id: 'r2', pending: true }));
    // r1 を選択中(最初の pending)。r1 を消すと r2 が選択される
    useAppStore.setState({ selectedRequestId: 'r1' });
    st.removeRequest('r1');
    const s = useAppStore.getState();
    expect(s.requests.map((r) => r.id)).toEqual(['r2']);
    expect(s.selectedRequestId).toBe('r2');
  });
});

describe('selectRequest', () => {
  it('選択時に紐付くレスポンスがあれば selectedResponseId も更新する', () => {
    const st = useAppStore.getState();
    st.addRequest(makeRequest({ id: 'r1', linkedResponseId: 'resp9' }));
    st.selectRequest('r1');
    const s = useAppStore.getState();
    expect(s.selectedRequestId).toBe('r1');
    expect(s.selectedResponseId).toBe('resp9');
  });
});

describe('ポート設定', () => {
  it('setPorts が反映され getApiBaseUrl に効く', () => {
    useAppStore.getState().setPorts(9000, 19000);
    const s = useAppStore.getState();
    expect(s.apiPort).toBe(9000);
    expect(s.proxyPort).toBe(19000);
    expect(s.getApiBaseUrl()).toBe('http://127.0.0.1:9000');
  });
});

describe('Repeater タブ', () => {
  it('作成すると追加されアクティブになる', () => {
    useAppStore.getState().createRepeaterTab({ method: 'POST', url: 'http://api.test/login' });
    const s = useAppStore.getState();
    expect(s.repeaterTabs).toHaveLength(1);
    expect(s.activeRepeaterTabId).toBe(s.repeaterTabs[0].id);
    expect(s.repeaterTabs[0].request.method).toBe('POST');
  });

  it('アクティブなタブを閉じると別のタブへアクティブが移る', () => {
    const st = useAppStore.getState();
    st.createRepeaterTab();
    st.createRepeaterTab();
    const first = useAppStore.getState().repeaterTabs[0].id;
    const second = useAppStore.getState().repeaterTabs[1].id;
    // 2番目がアクティブ。これを閉じると1番目に戻る
    st.closeRepeaterTab(second);
    const s = useAppStore.getState();
    expect(s.repeaterTabs.map((t) => t.id)).toEqual([first]);
    expect(s.activeRepeaterTabId).toBe(first);
  });
});

describe('resetAll', () => {
  it('全状態を初期化し resetTrigger を増やす(backend 通知は握りつぶす)', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ ok: true }) });
    vi.stubGlobal('fetch', fetchMock);

    const st = useAppStore.getState();
    st.addRequest(makeRequest({ id: 'r1', pending: true }));
    st.createRepeaterTab();
    const beforeTrigger = useAppStore.getState().resetTrigger;

    await st.resetAll();

    const s = useAppStore.getState();
    expect(s.requests).toHaveLength(0);
    expect(s.repeaterTabs).toHaveLength(0);
    expect(s.selectedRequestId).toBeNull();
    expect(s.resetTrigger).toBe(beforeTrigger + 1);

    vi.unstubAllGlobals();
  });
});
