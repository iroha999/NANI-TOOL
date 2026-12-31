// Core domain types (frontend mock)
export interface HttpHeader { name: string; value: string; }
export interface RequestPayload {
  id: string;
  timestamp: number;
  method: string;
  url: string;
  protocol: 'http' | 'https';
  headers: HttpHeader[];
  body?: string;
  intercepted: boolean;
  modified: boolean;
  tags: string[];
  linkedResponseId?: string;
  pending?: boolean;
}
export interface ResponsePayload {
  id: string;
  requestId: string;
  timestamp: number;
  statusCode: number;
  statusText: string;
  headers: HttpHeader[];
  body?: string;
  durationMs?: number;
  sizeBytes?: number;
}
export interface LogEntry {
  id: string;
  timestamp: string; // human readable time
  type: 'request' | 'response' | 'intercept' | 'forward' | 'info';
  message: string;
  requestId?: string;
  method?: string;
  url?: string;
  statusCode?: number;
  sizeBytes?: number;
  durationMs?: number;
}
export interface ParamPreset {
  id: string;
  name: string;
  description?: string;
  category?: string;
}

// 
export interface RepeaterTab {
  id: string;
  name: string; // タブ名 (例: "1", "2", "GET /api/...")
  request: {
    method: string;
    url: string;
    headers: HttpHeader[];
    body: string;
  };
  response?: ResponsePayload | null;
  isProcessing: boolean;
}
