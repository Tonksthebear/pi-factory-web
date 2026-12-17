import { DemoFactoryStore } from "./demo";
import type {
  BootstrapResponse,
  ConnectionState,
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
}

export class FactoryApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "FactoryApiError";
    this.status = status;
  }
}

export function isDemoQueryEnabled(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const params = new URLSearchParams(window.location.search);
    return params.get("demo") === "1" || params.get("demo") === "true";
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
  private demoMode: boolean;
  private readonly demoStore: DemoFactoryStore;
  private readonly demoListeners = new Set<(demo: boolean) => void>();

  constructor(options: FactoryClientOptions = {}) {
    this.baseUrl = (options.baseUrl ?? "").replace(/\/$/, "");
    this.demoMode = options.demo ?? isDemoQueryEnabled();
    this.allowDemoFallback = options.allowDemoFallback ?? true;
    this.fetchImpl = options.fetchImpl ?? ((...args) => fetch(...args));
    this.webSocketImpl =
      options.webSocketImpl ?? (typeof WebSocket !== "undefined" ? WebSocket : undefined);
    this.reconnectBaseDelayMs = options.reconnectBaseDelayMs ?? 500;
    this.reconnectMaxDelayMs = options.reconnectMaxDelayMs ?? 15_000;
    this.demoStore = new DemoFactoryStore();
  }

  isDemoMode(): boolean {
    return this.demoMode;
  }

  setDemoMode(enabled: boolean): void {
    if (this.demoMode === enabled) return;
    this.demoMode = enabled;
    for (const listener of this.demoListeners) {
      listener(enabled);
    }
  }

  onDemoModeChange(listener: (demo: boolean) => void): () => void {
    this.demoListeners.add(listener);
    return () => {
      this.demoListeners.delete(listener);
    };
  }

  getDemoStore(): DemoFactoryStore {
    return this.demoStore;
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
    const response = await this.fetchImpl(this.apiUrl(path), {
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
        const errBody = (await response.json()) as { error?: string; message?: string };
        detail = errBody.error ?? errBody.message ?? detail;
      } catch {
        // Ignore body parse failure on error responses
      }
      throw new FactoryApiError(`Request failed (${response.status}): ${detail}`, response.status);
    }

    return (await response.json()) as T;
  }

  async getBootstrap(): Promise<BootstrapResponse> {
    if (this.demoMode) {
      return this.demoStore.getBootstrap();
    }
    try {
      return await this.requestJson<BootstrapResponse>("/api/bootstrap");
    } catch (error) {
      if (this.allowDemoFallback) {
        this.setDemoMode(true);
        return this.demoStore.getBootstrap();
      }
      throw error;
    }
  }

  async getTaskDetail(key: string): Promise<TaskDetail> {
    if (this.demoMode) {
      return this.demoStore.getTaskDetail(key);
    }
    return this.requestJson<TaskDetail>(`/api/tasks/${encodeURIComponent(key)}`);
  }

  async getThreadTranscript(id: string): Promise<ThreadTranscript> {
    if (this.demoMode) {
      return this.demoStore.getThreadTranscript(id);
    }
    return this.requestJson<ThreadTranscript>(`/api/threads/${encodeURIComponent(id)}/transcript`);
  }

  async runOperation(
    name: FactoryOperationName,
    payload: OperationPayload,
  ): Promise<OperationResponse> {
    if (this.demoMode) {
      return this.demoStore.runOperation(name, payload);
    }
    return this.requestJson<OperationResponse>(`/api/op/${encodeURIComponent(name)}`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  }

  connectWebSocket(handlers: WsConnectionHandlers): WsConnectionHandle {
    let closed = false;
    let state: ConnectionState = this.demoMode ? "demo" : "connecting";
    let socket: WebSocket | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let attempt = 0;

    const updateState = (next: ConnectionState) => {
      if (state === next) return;
      state = next;
      handlers.onStateChange?.(next);
    };

    if (this.demoMode) {
      handlers.onStateChange?.("demo");
      return {
        close: () => {
          closed = true;
        },
        getState: () => state,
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
      };
    }

    const clearTimer = () => {
      if (reconnectTimer !== null) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
    };

    const scheduleReconnect = () => {
      if (closed || this.demoMode) return;
      clearTimer();
      const delay = Math.min(
        this.reconnectBaseDelayMs * 2 ** attempt,
        this.reconnectMaxDelayMs,
      );
      attempt += 1;
      updateState("reconnecting");
      reconnectTimer = setTimeout(() => {
        reconnectTimer = null;
        if (!closed && !this.demoMode) {
          connect();
        }
      }, delay);
    };

    const connect = () => {
      if (closed || this.demoMode) return;
      updateState(attempt === 0 ? "connecting" : "reconnecting");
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
        attempt = 0;
        updateState("connected");
      };

      socket.onmessage = (event: MessageEvent) => {
        if (closed || typeof event.data !== "string") return;
        try {
          const parsed = JSON.parse(event.data) as WsFrame;
          if (parsed && (parsed.type === "event" || parsed.type === "thread_update")) {
            handlers.onFrame(parsed);
          }
        } catch {
          // Ignore malformed frames
        }
      };

      socket.onerror = () => {
        // onclose will trigger reconnect
      };

      socket.onclose = () => {
        socket = null;
        if (closed) {
          updateState("disconnected");
          return;
        }
        if (this.demoMode) {
          updateState("demo");
          return;
        }
        scheduleReconnect();
      };
    };

    connect();

    return {
      close: () => {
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
        updateState("disconnected");
      },
      getState: () => state,
    };
  }
}

export const defaultFactoryClient = new FactoryClient();
