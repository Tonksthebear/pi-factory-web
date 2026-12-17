import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, waitFor } from "@testing-library/react";
import { createElement, useState } from "react";
import { describe, expect, it, vi } from "vitest";
import {
  FactoryApiError,
  FactoryClient,
  FactoryClientProvider,
  factoryQueryKeys,
  useBootstrap,
  useFactoryRealtime,
  type WsFrame,
} from "../src/api";

class MockWebSocket {
  static instances: MockWebSocket[] = [];
  readonly url: string;
  readonly sent: Array<Record<string, unknown>> = [];
  onopen: ((ev: Event) => void) | null = null;
  onmessage: ((ev: MessageEvent) => void) | null = null;
  onerror: ((ev: Event) => void) | null = null;
  onclose: ((ev: CloseEvent) => void) | null = null;
  closed = false;

  constructor(url: string) {
    this.url = url;
    MockWebSocket.instances.push(this);
  }

  send(data: string) {
    this.sent.push(JSON.parse(data) as Record<string, unknown>);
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

describe("FactoryClient daemon contract and WebSocket layer", () => {
  it("adapts daemon-shaped bootstrap, nested task detail, and messages/live transcript", async () => {
    const fetchMock: typeof fetch = async (input) => {
      const url = String(input);

      if (url.endsWith("/api/bootstrap")) {
        return new Response(
          JSON.stringify({
            version: "2.0.0",
            projects: [
              {
                id: "proj-acme",
                name: "acme-api",
                key_prefix: "ACME",
                active_task_count: 1,
                open_card_count: 2,
                delegate: {
                  name: "acme-lead",
                  status: "active",
                  elapsed_seconds: 900,
                },
              },
            ],
            tasks: [
              {
                key: "ACME-10",
                project_id: "proj-acme",
                title: "Webhook goal",
                kind: "goal",
                phase: "active",
                paused: false,
                created_at: "2026-12-17T15:00:00.000Z",
                updated_at: "2026-12-17T18:00:00.000Z",
              },
              {
                key: "ACME-12",
                project_id: "proj-acme",
                parent_key: "ACME-10",
                title: "Backoff worker",
                kind: "task",
                phase: "working",
                stage: "verify",
                pipeline_id: "standard",
                paused: false,
                threadId: "thr-acme-12",
                created_at: "2026-12-17T16:00:00.000Z",
                updated_at: "2026-12-17T18:20:00.000Z",
              },
            ],
            openCards: [
              {
                id: "card-person",
                task_key: "ACME-12",
                project_id: "proj-acme",
                title: "Pick retry window",
                summary: "Choose retention window",
                question: "How long to retry?",
                kind: "decision",
                holder: "person",
                options_json: JSON.stringify([
                  { id: "24h", label: "24 hours", suggested: true },
                  { id: "72h", label: "72 hours" },
                ]),
                threadId: "thr-acme-12",
                created_at: "2026-12-17T18:24:00.000Z",
              },
              {
                id: "card-agent",
                task_key: "ACME-12",
                project_id: "proj-acme",
                title: "Agent internal check",
                summary: "Held by delegate",
                question: "Verify migration",
                kind: "review",
                holder: "agent",
                options_json: JSON.stringify([{ id: "ok", label: "OK" }]),
                threadId: "thr-acme-12",
                created_at: "2026-12-17T18:20:00.000Z",
              },
            ],
            delegateNotes: [
              {
                id: "n-1",
                project_id: "proj-acme",
                project_name: "acme-api",
                delegate_name: "acme-lead",
                body: "Round 2 checks passed.",
                task_key: "ACME-12",
                created_at: "2026-12-17T18:25:00.000Z",
              },
            ],
            threads: [
              {
                threadId: "thr-acme-12",
                project_id: "proj-acme",
                task_key: "ACME-12",
                title: "ACME-12 Builder",
                role: "builder",
                model: "claude-sonnet-4",
                status: "waiting",
                input_tokens: 1200,
                output_tokens: 300,
                started_at: "2026-12-17T17:00:00.000Z",
                updated_at: "2026-12-17T18:25:00.000Z",
              },
            ],
            pipelines: [{ id: "standard", name: "standard", stages: ["build", "verify"] }],
          }),
          { status: 200 },
        );
      }

      if (url.endsWith("/api/tasks/ACME-12")) {
        return new Response(
          JSON.stringify({
            task: {
              key: "ACME-12",
              project_id: "proj-acme",
              parent_key: "ACME-10",
              title: "Backoff worker",
              kind: "task",
              phase: "working",
              paused: false,
              branch: "factory/acme-12",
              brief: "Add bounded exponential backoff.",
              created_at: "2026-12-17T16:00:00.000Z",
              updated_at: "2026-12-17T18:20:00.000Z",
            },
            pipeline: { id: "standard", name: "standard" },
            stage: { name: "verify" },
            criteria: [
              {
                number: 1,
                text: "Schedules backoff up to 15m",
                status: "passed",
                result: "Verified in unit tests.",
                evidence: "6 passed",
              },
            ],
            runs: [
              {
                round: 1,
                stage: "verify",
                status: "passed",
                started_at: "2026-12-17T18:10:00.000Z",
                checks: [
                  {
                    id: "c1",
                    name: "Tests",
                    command: "npm test",
                    outcome: "pass",
                    duration_ms: 1200,
                    output: "All passed",
                  },
                ],
                reviews: [
                  {
                    id: "r1",
                    reviewer: "Reviewer",
                    verdict: "approved",
                    summary: "Looks clean.",
                  },
                ],
              },
            ],
            cards: [
              {
                id: "card-person",
                task_key: "ACME-12",
                project_id: "proj-acme",
                title: "Pick retry window",
                summary: "Choose retention window",
                question: "How long to retry?",
                holder: "person",
                options_json: JSON.stringify([{ id: "24h", label: "24 hours", suggested: true }]),
                threadId: "thr-acme-12",
                created_at: "2026-12-17T18:24:00.000Z",
              },
            ],
            threadLinks: [
              {
                threadId: "thr-acme-12",
                project_id: "proj-acme",
                task_key: "ACME-12",
                title: "ACME-12 Builder",
                role: "builder",
                model: "claude-sonnet-4",
                status: "waiting",
                total_tokens: 1500,
              },
            ],
          }),
          { status: 200 },
        );
      }

      if (url.endsWith("/api/threads/thr-acme-12/transcript")) {
        return new Response(
          JSON.stringify({
            threadId: "thr-acme-12",
            title: "ACME-12 Builder",
            role: "builder",
            model: "claude-sonnet-4",
            live: true,
            messages: [
              {
                id: "msg-1",
                created_at: "2026-12-17T18:00:00.000Z",
                role: "assistant",
                author: "Builder",
                body: "Backoff schedule implemented.",
              },
            ],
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
    expect(bootstrap.projects[0]!.keyPrefix).toBe("ACME");
    expect(bootstrap.projects[0]!.openCardCount).toBe(1);
    expect(bootstrap.tasks[1]!.projectId).toBe("proj-acme");
    expect(bootstrap.tasks[1]!.parentKey).toBe("ACME-10");
    expect(bootstrap.tasks[1]!.activeThreadId).toBe("thr-acme-12");
    expect(bootstrap.openCards[0]!.options).toHaveLength(2);
    expect(bootstrap.openCards[0]!.holder).toBe("person");
    expect(bootstrap.openCards[1]!.holder).toBe("agent");
    expect(bootstrap.delegateNotes[0]!.message).toBe("Round 2 checks passed.");
    expect(bootstrap.threads[0]!.id).toBe("thr-acme-12");
    expect(bootstrap.threads[0]!.totalTokens).toBe(1500);

    const detail = await client.getTaskDetail("ACME-12");
    expect(detail.key).toBe("ACME-12");
    expect(detail.pipeline).toBe("standard");
    expect(detail.stage).toBe("verify");
    expect(detail.acceptanceCriteria).toHaveLength(1);
    expect(detail.acceptanceCriteria[0]!.evidence).toBe("6 passed");
    expect(detail.gateRuns).toHaveLength(1);
    expect(detail.gateRuns[0]!.checks[0]!.outcome).toBe("passed");
    expect(detail.gateRuns[0]!.reviews[0]!.outcome).toBe("approved");
    expect(detail.openCards).toHaveLength(1);
    expect(detail.openCards[0]!.options[0]!.label).toBe("24 hours");
    expect(detail.threads[0]!.id).toBe("thr-acme-12");

    const transcript = await client.getThreadTranscript("thr-acme-12");
    expect(transcript.live).toBe(true);
    expect(transcript.entries).toHaveLength(1);
    expect(transcript.entries[0]!.content).toBe("Backoff schedule implemented.");
  });

  it("maps outgoing operation bodies to daemon wire format and decodes { ok, result, text }", async () => {
    const sentBodies: Array<{ url: string; body: Record<string, unknown> }> = [];
    const fetchMock: typeof fetch = async (input, init) => {
      const url = String(input);
      const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
      sentBodies.push({ url, body });

      if (url.endsWith("/api/op/create-task")) {
        return new Response(
          JSON.stringify({ ok: true, result: { key: "ACME-42" }, text: "Created ACME-42" }),
          { status: 200 },
        );
      }
      if (url.endsWith("/api/op/cancel")) {
        return new Response(
          JSON.stringify({ ok: false, text: "Task already merged" }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({ ok: true, result: {}, text: "Done" }), { status: 200 });
    };

    const client = new FactoryClient({
      baseUrl: "http://127.0.0.1:4310",
      demo: false,
      allowDemoFallback: false,
      fetchImpl: fetchMock,
    });

    const created = await client.runOperation("create-task", {
      projectId: "proj-acme",
      title: "Add metrics",
      brief: "Track retry counts",
      pipeline: "standard",
      parentKey: "ACME-10",
    });
    expect(created.taskKey).toBe("ACME-42");
    expect(created.text).toBe("Created ACME-42");

    await client.runOperation("create-ticket", {
      projectId: "proj-acme",
      title: "Fix header",
      request: "Include UTF-8 header",
    });
    await client.runOperation("decide", { cardId: "card-1", optionId: "24h" });
    await client.runOperation("pause", { taskKey: "ACME-12" });
    await client.runOperation("resume", { taskKey: "ACME-12" });
    await client.runOperation("tell", {
      threadId: "thr-1",
      taskKey: "ACME-12",
      message: "Check timeout",
    });

    expect(sentBodies).toEqual([
      {
        url: "http://127.0.0.1:4310/api/op/create-task",
        body: {
          project: "proj-acme",
          title: "Add metrics",
          brief: "Track retry counts",
          pipelineId: "standard",
          parentKey: "ACME-10",
        },
      },
      {
        url: "http://127.0.0.1:4310/api/op/create-ticket",
        body: {
          project: "proj-acme",
          title: "Fix header",
          request: "Include UTF-8 header",
        },
      },
      {
        url: "http://127.0.0.1:4310/api/op/decide",
        body: { card: "card-1", option: "24h" },
      },
      {
        url: "http://127.0.0.1:4310/api/op/pause",
        body: { key: "ACME-12" },
      },
      {
        url: "http://127.0.0.1:4310/api/op/resume",
        body: { key: "ACME-12" },
      },
      {
        url: "http://127.0.0.1:4310/api/op/tell",
        body: { threadId: "thr-1", key: "ACME-12", message: "Check timeout" },
      },
    ]);

    // Rejects ok: false responses
    await expect(client.runOperation("cancel", { taskKey: "ACME-11" })).rejects.toThrow(
      "Task already merged",
    );

    // Rejects unimplemented operations in demo mode
    const demoClient = new FactoryClient({ demo: true });
    await expect(demoClient.runOperation("swap-thread", { taskKey: "ACME-12", threadId: "t" })).rejects.toThrow(
      /not supported in demo mode/,
    );
  });

  it("surfaces 401 auth errors and recovers automatically from transient network fallback", async () => {
    const authClient = new FactoryClient({
      baseUrl: "http://127.0.0.1:4310",
      demo: false,
      allowDemoFallback: true,
      fetchImpl: async () =>
        new Response(JSON.stringify({ error: "Unauthorized" }), {
          status: 401,
          statusText: "Unauthorized",
        }),
    });

    await expect(authClient.getBootstrap()).rejects.toBeInstanceOf(FactoryApiError);
    expect(authClient.isDemoMode()).toBe(false);

    let daemonUp = false;
    const recoverableClient = new FactoryClient({
      baseUrl: "http://127.0.0.1:4310",
      demo: false,
      allowDemoFallback: true,
      fetchImpl: async () => {
        if (!daemonUp) {
          throw new TypeError("Failed to fetch");
        }
        return new Response(
          JSON.stringify({
            projects: [],
            tasks: [],
            openCards: [],
            delegateNotes: [],
            threads: [],
            pipelines: [],
            version: "2.1.0-live",
          }),
          { status: 200 },
        );
      },
    });

    const fallbackBoot = await recoverableClient.getBootstrap();
    expect(recoverableClient.isOfflineFallback()).toBe(true);
    expect(fallbackBoot.version).toContain("demo");

    daemonUp = true;
    const liveBoot = await recoverableClient.getBootstrap();
    expect(recoverableClient.isOfflineFallback()).toBe(false);
    expect(liveBoot.version).toBe("2.1.0-live");
  });

  it("subscribes to selected thread, restores subscription after backoff reconnect, and refreshes queries", async () => {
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

      handle.subscribeThread("thr-a");
      expect(MockWebSocket.instances).toHaveLength(1);
      MockWebSocket.instances[0]!.emitOpen();
      expect(MockWebSocket.instances[0]!.sent).toEqual([
        { type: "subscribe_thread", threadId: "thr-a" },
      ]);

      // Switching threads unsubscribes old and subscribes new
      handle.subscribeThread("thr-b");
      expect(MockWebSocket.instances[0]!.sent).toEqual([
        { type: "subscribe_thread", threadId: "thr-a" },
        { type: "unsubscribe_thread", threadId: "thr-a" },
        { type: "subscribe_thread", threadId: "thr-b" },
      ]);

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

      // Reconnect restores subscribe_thread for thr-b
      MockWebSocket.instances[2]!.emitOpen();
      expect(handle.getState()).toBe("connected");
      expect(MockWebSocket.instances[2]!.sent).toEqual([
        { type: "subscribe_thread", threadId: "thr-b" },
      ]);

      // Daemon event frame with kind "card" and body text
      MockWebSocket.instances[2]!.emitMessage({
        type: "event",
        event: {
          id: "ev-live",
          kind: "card",
          body: "Confirm retry window",
          task_key: "ACME-12",
          created_at: "2026-12-17T18:40:00.000Z",
        },
      });
      expect(frames).toHaveLength(1);
      expect(frames[0]!.type).toBe("event");
      if (frames[0]!.type === "event") {
        expect(frames[0]!.event.kind).toBe("card");
        expect(frames[0]!.event.summary).toBe("Confirm retry window");
        expect(frames[0]!.event.taskKey).toBe("ACME-12");
      }

      handle.close();
      expect(MockWebSocket.instances[2]!.closed).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("refreshes active queries after disconnect and reconnect so missed changes appear", async () => {
    MockWebSocket.instances = [];
    let versionNum = 1;

    const fetchMock: typeof fetch = async (input) => {
      const url = String(input);
      if (url.endsWith("/api/bootstrap")) {
        return new Response(
          JSON.stringify({
            projects: [],
            tasks: [],
            openCards: [],
            delegateNotes: [],
            threads: [],
            pipelines: [],
            version: `1.0.${versionNum}`,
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
      reconnectBaseDelayMs: 10,
    });

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");

    function Harness() {
      const [threadId, setThreadId] = useState<string | null>("thr-1");
      const { data } = useBootstrap();
      const { connectionState } = useFactoryRealtime(threadId);
      return createElement(
        "button",
        { onClick: () => setThreadId("thr-2") },
        `${connectionState}:${data?.version ?? "loading"}`,
      );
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

    const firstSocket = MockWebSocket.instances[0]!;
    act(() => {
      firstSocket.emitOpen();
    });
    expect(firstSocket.sent).toContainEqual({ type: "subscribe_thread", threadId: "thr-1" });

    // Disconnect while a server change occurs (versionNum becomes 2)
    versionNum = 2;
    vi.useFakeTimers();
    try {
      act(() => {
        firstSocket.emitClose();
        vi.advanceTimersByTime(10);
      });
    } finally {
      vi.useRealTimers();
    }

    const secondSocket = MockWebSocket.instances[1]!;
    act(() => {
      secondSocket.emitOpen();
    });

    expect(secondSocket.sent).toContainEqual({ type: "subscribe_thread", threadId: "thr-1" });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: factoryQueryKeys.all });

    await waitFor(() => {
      expect(getByText(/1\.0\.2/)).toBeInTheDocument();
    });
  });
});
