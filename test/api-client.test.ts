import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, waitFor } from "@testing-library/react";
import { createElement } from "react";
import { describe, expect, it, vi } from "vitest";
import {
  FactoryClient,
  FactoryClientProvider,
  factoryQueryKeys,
  useBootstrap,
  useFactoryRealtime,
  type BootstrapResponse,
  type WsFrame,
} from "../src/api";

class MockWebSocket {
  static instances: MockWebSocket[] = [];
  readonly url: string;
  onopen: ((ev: Event) => void) | null = null;
  onmessage: ((ev: MessageEvent) => void) | null = null;
  onerror: ((ev: Event) => void) | null = null;
  onclose: ((ev: CloseEvent) => void) | null = null;
  closed = false;

  constructor(url: string) {
    this.url = url;
    MockWebSocket.instances.push(this);
  }

  emitOpen() {
    this.onopen?.(new Event("open"));
  }

  emitMessage(data: unknown) {
    this.onmessage?.(new MessageEvent("message", { data: JSON.stringify(data) }));
  }

  emitClose() {
    this.onclose?.(new CloseEvent("close"));
  }

  close() {
    this.closed = true;
  }
}

describe("FactoryClient HTTP and WebSocket layer", () => {
  it("calls GET /api/bootstrap, POST /api/op/:name, GET /api/tasks/:key, and GET /api/threads/:id/transcript", async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    const fetchMock: typeof fetch = async (input, init) => {
      const url = String(input);
      calls.push({ url, init });

      if (url.endsWith("/api/bootstrap")) {
        const body: BootstrapResponse = {
          projects: [],
          tasks: [],
          openCards: [],
          delegateNotes: [],
          threads: [],
          pipelines: [],
          version: "1.0.0",
        };
        return new Response(JSON.stringify(body), { status: 200 });
      }
      if (url.endsWith("/api/op/decide")) {
        return new Response(JSON.stringify({ ok: true, op: "decide", cardId: "c-1" }), {
          status: 200,
        });
      }
      if (url.endsWith("/api/tasks/ACME-12")) {
        return new Response(
          JSON.stringify({
            key: "ACME-12",
            projectId: "proj-acme",
            title: "Retry worker",
            kind: "task",
            phase: "running",
            paused: false,
            openCardCount: 0,
            createdAt: "2026-12-17T00:00:00.000Z",
            updatedAt: "2026-12-17T00:00:00.000Z",
            brief: "Add retries",
            acceptanceCriteria: [],
            gateRuns: [],
            children: [],
            dependencies: [],
            openCards: [],
            threads: [],
            recentEvents: [],
          }),
          { status: 200 },
        );
      }
      if (url.endsWith("/api/threads/thr-1/transcript")) {
        return new Response(
          JSON.stringify({
            threadId: "thr-1",
            title: "Builder",
            role: "builder",
            model: "test-model",
            status: "running",
            entries: [],
          }),
          { status: 200 },
        );
      }
      return new Response("Not found", { status: 404 });
    };

    const client = new FactoryClient({
      baseUrl: "http://127.0.0.1:4310",
      demo: false,
      allowDemoFallback: false,
      fetchImpl: fetchMock,
    });

    const bootstrap = await client.getBootstrap();
    expect(bootstrap.version).toBe("1.0.0");

    const op = await client.runOperation("decide", { cardId: "c-1", optionId: "opt-1" });
    expect(op.ok).toBe(true);

    const task = await client.getTaskDetail("ACME-12");
    expect(task.key).toBe("ACME-12");

    const transcript = await client.getThreadTranscript("thr-1");
    expect(transcript.threadId).toBe("thr-1");

    expect(calls.map((c) => `${c.init?.method ?? "GET"} ${c.url}`)).toEqual([
      "GET http://127.0.0.1:4310/api/bootstrap",
      "POST http://127.0.0.1:4310/api/op/decide",
      "GET http://127.0.0.1:4310/api/tasks/ACME-12",
      "GET http://127.0.0.1:4310/api/threads/thr-1/transcript",
    ]);
  });

  it("falls back to demo mode when pi-factoryd is unreachable", async () => {
    const failingFetch: typeof fetch = async () => {
      throw new TypeError("Failed to fetch");
    };

    const client = new FactoryClient({
      baseUrl: "http://127.0.0.1:4310",
      demo: false,
      allowDemoFallback: true,
      fetchImpl: failingFetch,
    });

    const bootstrap = await client.getBootstrap();
    expect(client.isDemoMode()).toBe(true);
    expect(bootstrap.projects.length).toBeGreaterThan(0);
    expect(bootstrap.openCards.length).toBeGreaterThan(0);
  });

  it("reconnects WebSocket with exponential backoff using fake timers", () => {
    vi.useFakeTimers();
    MockWebSocket.instances = [];
    try {
      const states: string[] = [];
      const frames: WsFrame[] = [];
      const client = new FactoryClient({
        baseUrl: "http://127.0.0.1:4310",
        demo: false,
        webSocketImpl: MockWebSocket as unknown as typeof WebSocket,
        reconnectBaseDelayMs: 500,
        reconnectMaxDelayMs: 4000,
      });

      const handle = client.connectWebSocket({
        onFrame: (f) => frames.push(f),
        onStateChange: (s) => states.push(s),
      });

      expect(MockWebSocket.instances).toHaveLength(1);
      expect(MockWebSocket.instances[0]!.url).toBe("ws://127.0.0.1:4310/api/ws");

      // First disconnect -> schedules reconnect in 500ms
      MockWebSocket.instances[0]!.emitClose();
      expect(states).toContain("reconnecting");

      vi.advanceTimersByTime(499);
      expect(MockWebSocket.instances).toHaveLength(1);

      vi.advanceTimersByTime(1);
      expect(MockWebSocket.instances).toHaveLength(2);

      // Second disconnect -> backoff doubles to 1000ms
      MockWebSocket.instances[1]!.emitClose();
      vi.advanceTimersByTime(999);
      expect(MockWebSocket.instances).toHaveLength(2);

      vi.advanceTimersByTime(1);
      expect(MockWebSocket.instances).toHaveLength(3);

      // Open and receive event frame
      MockWebSocket.instances[2]!.emitOpen();
      expect(handle.getState()).toBe("connected");

      MockWebSocket.instances[2]!.emitMessage({
        type: "event",
        event: {
          id: "ev-live",
          kind: "card_opened",
          summary: "New card arrived",
          taskKey: "ACME-12",
          createdAt: "2026-12-17T18:40:00.000Z",
        },
      });
      expect(frames).toHaveLength(1);
      expect(frames[0]!.type).toBe("event");

      handle.close();
      expect(MockWebSocket.instances[2]!.closed).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("invalidates React Query caches when WS event and thread_update frames arrive", async () => {
    MockWebSocket.instances = [];
    let bootstrapCount = 0;

    const fetchMock: typeof fetch = async (input) => {
      const url = String(input);
      if (url.endsWith("/api/bootstrap")) {
        bootstrapCount += 1;
        return new Response(
          JSON.stringify({
            projects: [],
            tasks: [],
            openCards: [],
            delegateNotes: [],
            threads: [],
            pipelines: [],
            version: `1.0.${bootstrapCount}`,
          }),
          { status: 200 },
        );
      }
      return new Response("{}", { status: 200 });
    };

    const client = new FactoryClient({
      baseUrl: "http://127.0.0.1:4310",
      demo: false,
      allowDemoFallback: false,
      fetchImpl: fetchMock,
      webSocketImpl: MockWebSocket as unknown as typeof WebSocket,
    });

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");

    function Harness() {
      const { data } = useBootstrap();
      const state = useFactoryRealtime();
      return createElement("div", null, `${state}:${data?.version ?? "loading"}`);
    }

    const { getByText } = render(
      createElement(
        QueryClientProvider,
        { client: queryClient },
        createElement(FactoryClientProvider, { client, children: createElement(Harness) }),
      ),
    );

    await waitFor(() => {
      expect(getByText(/1\.0\.1/)).toBeInTheDocument();
    });

    const ws = MockWebSocket.instances[0]!;
    act(() => {
      ws.emitOpen();
      ws.emitMessage({
        type: "event",
        event: {
          id: "e-1",
          kind: "task_updated",
          summary: "Updated",
          taskKey: "ACME-12",
          threadId: "thr-acme-12-build",
          createdAt: "2026-12-17T18:45:00.000Z",
        },
      });
    });

    await waitFor(() => {
      expect(bootstrapCount).toBeGreaterThanOrEqual(2);
    });

    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: factoryQueryKeys.taskDetail("ACME-12") });
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: factoryQueryKeys.threadTranscript("thr-acme-12-build"),
    });

    act(() => {
      ws.emitMessage({
        type: "thread_update",
        threadId: "thr-nstar-2-build",
        taskKey: "NSTAR-2",
        status: "running",
        updatedAt: "2026-12-17T18:46:00.000Z",
      });
    });

    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: factoryQueryKeys.threadTranscript("thr-nstar-2-build"),
    });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: factoryQueryKeys.taskDetail("NSTAR-2") });
  });
});
