import {
  adaptBootstrap,
  adaptOperationResponse,
  adaptTaskDetail,
  adaptThreadTranscript,
  adaptWsFrame,
  formatOperationPayload,
} from "./adapters";
import { DemoFactoryStore, type DemoPreset } from "./demo";
import type {
  BootstrapResponse,
  ConnectionState,
  DataSource,
  FactoryOperationName,
  OperationPayload,
  OperationResponse,
  TaskDetail,
  ThreadTranscript,
  WsFrame,
} from "./types";

export interface FactoryClientOptions {
  baseUrl?: string;
  demo?: boolean;
  demoPreset?: DemoPreset;
  allowDemoFallback?: boolean;
  fetchImpl?: typeof fetch;
  webSocketImpl?: typeof WebSocket;
  reconnectBaseDelayMs?: number;
  reconnectMaxDelayMs?: number;
}

export interface WsConnectionHandlers {
  onFrame: (frame: WsFrame) => void;
  onStateChange?: (state: ConnectionState) => void;
}

export interface WsConnectionHandle {
  close: () => void;
  getState: () => ConnectionState;
  subscribeThread: (threadId: string | null) => void;
  unsubscribeThread: (threadId: string) => void;
}

export class FactoryApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "FactoryApiError";
    this.status = status;
  }
}

export async function requestFactoryJson<T>(
  url: string,
  init?: RequestInit,
  fetchImpl: typeof fetch = (...args) => fetch(...args),
): Promise<T> {
  const response = await fetchImpl(url, {
    ...init,
    headers: {
      Accept: "application/json",
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...(init?.headers ?? {}),
    },
  });

  if (!response.ok) {
    let detail = response.statusText;
    try {
      const errBody = (await response.json()) as {
        error?: string;
        message?: string;
        text?: string;
      };
      detail = errBody.error ?? errBody.message ?? errBody.text ?? detail;
    } catch {
      // Ignore body parse failure on error responses
    }
    throw new FactoryApiError(`Request failed (${response.status}): ${detail}`, response.status);
  }

  if (response.status === 204) {
    return {} as T;
  }

  return (await response.json()) as T;
}

export function getDemoPresetFromQuery(): DemoPreset {
  if (typeof window === "undefined") return "default";
  try {
    const params = new URLSearchParams(window.location.search);
    return params.get("demo") === "heavy" ? "heavy" : "default";
  } catch {
    return "default";
  }
}

export function isDemoQueryEnabled(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const params = new URLSearchParams(window.location.search);
    const val = params.get("demo");
    return val === "1" || val === "true" || val === "heavy";
  } catch {
    return false;
  }
}

export class FactoryClient {
  private readonly baseUrl: string;
  private readonly allowDemoFallback: boolean;
  private readonly fetchImpl: typeof fetch;
  private readonly webSocketImpl: typeof WebSocket | undefined;
  private readonly reconnectBaseDelayMs: number;
  private readonly reconnectMaxDelayMs: number;
  private readonly explicitDemoMode: boolean;
  private offlineFallback = false;
  private readonly demoStore: DemoFactoryStore;
  private readonly fallbackListeners = new Set<(fallback: boolean) => void>();

  constructor(options: FactoryClientOptions = {}) {
    this.baseUrl = (options.baseUrl ?? "").replace(/\/$/, "");
    this.explicitDemoMode = options.demo ?? isDemoQueryEnabled();
    this.allowDemoFallback = options.allowDemoFallback ?? true;
    this.fetchImpl = options.fetchImpl ?? ((...args) => fetch(...args));
    this.webSocketImpl =
      options.webSocketImpl ?? (typeof WebSocket !== "undefined" ? WebSocket : undefined);
    this.reconnectBaseDelayMs = options.reconnectBaseDelayMs ?? 500;
    this.reconnectMaxDelayMs = options.reconnectMaxDelayMs ?? 15_000;
    this.demoStore = new DemoFactoryStore(options.demoPreset ?? getDemoPresetFromQuery());
  }

  isExplicitDemoMode(): boolean {
    return this.explicitDemoMode;
  }

  isOfflineFallback(): boolean {
    return this.offlineFallback;
  }

  isDemoMode(): boolean {
    return this.explicitDemoMode || this.offlineFallback;
  }

  getDataSource(): DataSource {
    return this.isDemoMode() ? "demo" : "live";
  }

  private setOfflineFallback(enabled: boolean): void {
    if (this.offlineFallback === enabled) return;
    this.offlineFallback = enabled;
    for (const listener of this.fallbackListeners) {
      listener(enabled);
    }
  }

  onOfflineFallbackChange(listener: (fallback: boolean) => void): () => void {
    this.fallbackListeners.add(listener);
    return () => {
      this.fallbackListeners.delete(listener);
    };
  }

  private apiUrl(path: string): string {
    return `${this.baseUrl}${path}`;
  }

  private wsUrl(): string {
    if (this.baseUrl) {
      const wsBase = this.baseUrl.replace(/^http/, "ws");
      return `${wsBase}/api/ws`;
    }
    if (typeof window !== "undefined") {
      const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
      return `${protocol}//${window.location.host}/api/ws`;
    }
    return "ws://127.0.0.1/api/ws";
  }

  private async requestJson<T>(path: string, init?: RequestInit): Promise<T> {
    return requestFactoryJson<T>(this.apiUrl(path), init, this.fetchImpl);
  }

  private canFallbackOnError(error: unknown): boolean {
    if (!this.allowDemoFallback || this.explicitDemoMode) return false;
    if (error instanceof FactoryApiError) {
      return error.status >= 502;
    }
    return error instanceof TypeError;
  }

  private async fetchLiveBootstrap(): Promise<BootstrapResponse> {
    try {
      const raw = await this.requestJson<unknown>("/api/bootstrap");
      this.setOfflineFallback(false);
      return adaptBootstrap(raw);
    } catch (error) {
      if (this.canFallbackOnError(error)) {
        this.setOfflineFallback(true);
      }
      throw error;
    }
  }

  async getBootstrapForSource(source: DataSource): Promise<BootstrapResponse> {
    if (source === "demo") {
      return this.demoStore.getBootstrap();
    }
    return this.fetchLiveBootstrap();
  }

  async getBootstrap(): Promise<BootstrapResponse> {
    if (this.explicitDemoMode) {
      return this.demoStore.getBootstrap();
    }
    try {
      return await this.fetchLiveBootstrap();
    } catch (error) {
      if (this.offlineFallback) {
        return this.demoStore.getBootstrap();
      }
      throw error;
    }
  }

  async getTaskDetailForSource(source: DataSource, key: string): Promise<TaskDetail> {
    if (source === "demo") {
      return this.demoStore.getTaskDetail(key);
    }
    const raw = await this.requestJson<unknown>(`/api/tasks/${encodeURIComponent(key)}`);
    return adaptTaskDetail(raw);
  }

  async getTaskDetail(key: string): Promise<TaskDetail> {
    return this.getTaskDetailForSource(this.getDataSource(), key);
  }

  async getThreadTranscriptForSource(source: DataSource, id: string): Promise<ThreadTranscript> {
    if (source === "demo") {
      return this.demoStore.getThreadTranscript(id);
    }
    const raw = await this.requestJson<unknown>(
      `/api/threads/${encodeURIComponent(id)}/transcript`,
    );
    return adaptThreadTranscript(raw, id);
  }

  async getThreadTranscript(id: string): Promise<ThreadTranscript> {
    return this.getThreadTranscriptForSource(this.getDataSource(), id);
  }

  async runOperation(
    name: FactoryOperationName,
    payload: OperationPayload,
    expectedSource?: DataSource,
  ): Promise<OperationResponse> {
    const currentSource = this.getDataSource();
    if (expectedSource && expectedSource !== currentSource) {
      throw new FactoryApiError(
        `Workspace switched from ${expectedSource} to ${currentSource}; refresh before retrying`,
        409,
      );
    }

    if (currentSource === "demo") {
      const demoRes = this.demoStore.runOperation(name, payload);
      if (!demoRes.ok) {
        throw new FactoryApiError(demoRes.message ?? `Operation ${name} failed`, 400);
      }
      return demoRes;
    }

    const wireBody = formatOperationPayload(name, payload);
    const raw = await this.requestJson<unknown>(`/api/op/${encodeURIComponent(name)}`, {
      method: "POST",
      body: JSON.stringify(wireBody),
    });
    const normalized = adaptOperationResponse(name, raw);
    if (!normalized.ok) {
      throw new FactoryApiError(normalized.message ?? `Operation ${name} failed`, 400);
    }
    return normalized;
  }

  connectWebSocket(handlers: WsConnectionHandlers): WsConnectionHandle {
    let closed = false;
    let state: ConnectionState = this.explicitDemoMode ? "demo" : "connecting";
    let socket: WebSocket | null = null;
    let socketOpen = false;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let attempt = 0;
    let subscribedThreadId: string | null = null;

    const updateState = (next: ConnectionState) => {
      if (state === next) return;
      state = next;
      handlers.onStateChange?.(next);
    };

    const sendFrame = (frame: Record<string, unknown>) => {
      if (!socket || !socketOpen || closed) return;
      try {
        socket.send(JSON.stringify(frame));
      } catch {
        // Ignore send errors on closing sockets
      }
    };

    if (this.explicitDemoMode) {
      handlers.onStateChange?.("demo");
      return {
        close: () => {
          closed = true;
        },
        getState: () => state,
        subscribeThread: (threadId: string | null) => {
          subscribedThreadId = threadId;
        },
        unsubscribeThread: (threadId: string) => {
          if (subscribedThreadId === threadId) {
            subscribedThreadId = null;
          }
        },
      };
    }

    const WebSocketCtor = this.webSocketImpl;
    if (!WebSocketCtor) {
      updateState("disconnected");
      return {
        close: () => {
          closed = true;
        },
        getState: () => state,
        subscribeThread: (threadId: string | null) => {
          subscribedThreadId = threadId;
        },
        unsubscribeThread: (threadId: string) => {
          if (subscribedThreadId === threadId) {
            subscribedThreadId = null;
          }
        },
      };
    }

    const clearTimer = () => {
      if (reconnectTimer !== null) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
    };

    const scheduleReconnect = () => {
      if (closed) return;
      clearTimer();
      const delay = Math.min(
        this.reconnectBaseDelayMs * 2 ** attempt,
        this.reconnectMaxDelayMs,
      );
      attempt += 1;
      updateState("reconnecting");
      if (closed) return;
      reconnectTimer = setTimeout(() => {
        if (closed) return;
        reconnectTimer = null;
        connect();
      }, delay);
    };

    const connect = () => {
      if (closed) return;
      updateState(attempt === 0 ? "connecting" : "reconnecting");
      if (closed) return;
      try {
        socket = new WebSocketCtor(this.wsUrl());
      } catch {
        scheduleReconnect();
        return;
      }

      socket.onopen = () => {
        if (closed) {
          socket?.close();
          return;
        }
        socketOpen = true;
        attempt = 0;
        this.setOfflineFallback(false);
        if (closed) {
          socket?.close();
          return;
        }
        updateState("connected");
        if (closed) return;
        if (subscribedThreadId) {
          sendFrame({ type: "subscribe_thread", threadId: subscribedThreadId });
        }
      };

      socket.onmessage = (event: MessageEvent) => {
        if (closed || typeof event.data !== "string") return;
        try {
          const parsed = JSON.parse(event.data) as unknown;
          const frame = adaptWsFrame(parsed);
          if (frame) {
            handlers.onFrame(frame);
          }
        } catch {
          // Ignore malformed frames
        }
      };

      socket.onerror = () => {
        // onclose will trigger reconnect
      };

      socket.onclose = () => {
        if (closed) {
          updateState("disconnected");
          return;
        }
        socket = null;
        socketOpen = false;
        scheduleReconnect();
      };
    };

    connect();

    return {
      close: () => {
        if (subscribedThreadId && socketOpen && !closed) {
          sendFrame({ type: "unsubscribe_thread", threadId: subscribedThreadId });
        }
        subscribedThreadId = null;
        closed = true;
        clearTimer();
        if (socket) {
          socket.onopen = null;
          socket.onmessage = null;
          socket.onerror = null;
          socket.onclose = null;
          socket.close();
          socket = null;
        }
        socketOpen = false;
        updateState("disconnected");
      },
      getState: () => state,
      subscribeThread: (threadId: string | null) => {
        if (subscribedThreadId === threadId) return;
        const prev = subscribedThreadId;
        subscribedThreadId = threadId;
        if (prev) {
          sendFrame({ type: "unsubscribe_thread", threadId: prev });
        }
        if (threadId) {
          sendFrame({ type: "subscribe_thread", threadId });
        }
      },
      unsubscribeThread: (threadId: string) => {
        if (subscribedThreadId !== threadId) return;
        subscribedThreadId = null;
        sendFrame({ type: "unsubscribe_thread", threadId });
      },
    };
  }
}

export const defaultFactoryClient = new FactoryClient();
