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
  it("adapts exact daemon bootstrap, nested task detail, and numeric/toolResult transcript shapes", async () => {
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
              },
            ],
            tasks: [
              {
                key: "ACME-10",
                project_id: "proj-acme",
                title: "Webhook goal",
                phase: "building",
                paused: false,
                created_at: "2026-12-17T15:00:00.000Z",
                updated_at: "2026-12-17T18:00:00.000Z",
              },
              {
                key: "ACME-12",
                project_id: "proj-acme",
                parent_key: "ACME-10",
                title: "Backoff worker",
                phase: "building",
                stage: "verify",
                pipeline_id: "default-build",
                paused: false,
                worker_thread_id: "thr-acme-12",
                created_at: "2026-12-17T16:00:00.000Z",
                updated_at: "2026-12-17T18:20:00.000Z",
              },
              {
                key: "ACME-13",
                project_id: "proj-acme",
                parent_key: "ACME-10",
                title: "Dead-letter replay",
                phase: "merging",
                paused: false,
                created_at: "2026-12-17T17:00:00.000Z",
                updated_at: "2026-12-17T18:22:00.000Z",
              },
            ],
            openCards: [
              {
                id: "card-person",
                task_key: "ACME-12",
                title: "Pick retry window",
                summary: "Choose retention window",
                question: "How long to retry?",
                kind: "decision",
                holder: "person",
                status: "open",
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
                title: "Agent internal check",
                summary: "Held by delegate",
                question: "Verify migration",
                kind: "review",
                holder: "agent",
                status: "open",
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
                threadId: "thr-acme-delegate",
                project_id: "proj-acme",
                targetLabel: "acme-lead",
                role: "delegate",
                model: "claude-sonnet-4",
                state: "running",
                tokens: { input: 900, output: 150, total: 1050 },
                started_at: "2026-12-17T18:00:00.000Z",
                updated_at: "2026-12-17T18:15:00.000Z",
              },
              {
                threadId: "thr-acme-12",
                project_id: "proj-acme",
                task_key: "ACME-12",
                targetLabel: "ACME-12 Builder",
                role: "builder",
                model: "claude-sonnet-4",
                state: "waiting",
                tokens: 1500,
                started_at: "2026-12-17T17:00:00.000Z",
                updated_at: "2026-12-17T18:25:00.000Z",
              },
            ],
            pipelines: [
              {
                pipeline: {
                  id: "default-build",
                  name: "Build & Verify",
                  stages: [{ name: "Build" }, { name: "Verify" }],
                },
                builtin: true,
                defaultFor: ["task"],
              },
            ],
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
              phase: "building",
              paused: false,
              branch: "factory/acme-12",
              worker_thread_id: "thr-acme-12",
              brief: "Add bounded exponential backoff.",
              proofs_json: JSON.stringify([
                "Schedules backoff up to 15m",
                "Moves exhausted events to dead-letter queue",
              ]),
              evidence_json: JSON.stringify({
                "1": { result: "Verified in unit tests.", evidence: "6 passed" },
              }),
              depends_on_json: JSON.stringify(["ACME-11"]),
              created_at: "2026-12-17T16:00:00.000Z",
              updated_at: "2026-12-17T18:20:00.000Z",
            },
            pipeline: {
              pipeline: {
                id: "default-build",
                name: "Build & Verify",
                stages: [{ name: "Build" }, { name: "Verify" }],
              },
              builtin: true,
            },
            stage: { name: "Verify" },
            runs: [
              {
                round: 1,
                stage_index: 1,
                status: "passed",
                started_at: "2026-12-17T18:10:00.000Z",
                results: [
                  {
                    kind: "check",
                    item_id: "checks-1",
                    outcome: "passed",
                    output: "All passed",
                  },
                  {
                    kind: "review",
                    item_id: "rev-1",
                    outcome: "approved",
                    respondent: "Reviewer",
                    output: "Looks clean.",
                  },
                ],
              },
            ],
            cards: [
              {
                id: "card-person",
                task_key: "ACME-12",
                title: "Pick retry window",
                summary: "Choose retention window",
                question: "How long to retry?",
                holder: "person",
                status: "open",
                options_json: JSON.stringify([{ id: "24h", label: "24 hours", suggested: true }]),
                threadId: "thr-acme-12",
                created_at: "2026-12-17T18:24:00.000Z",
              },
              {
                id: "card-answered",
                task_key: "ACME-12",
                title: "Old answered card",
                summary: "Already closed",
                question: "Old question",
                holder: "person",
                status: "answered",
                options_json: JSON.stringify([{ id: "yes", label: "Yes" }]),
                created_at: "2026-12-17T17:00:00.000Z",
              },
              {
                id: "card-cancelled",
                task_key: "ACME-12",
                title: "Old cancelled card",
                summary: "Cancelled",
                question: "Cancelled question",
                holder: "person",
                status: "cancelled",
                options_json: JSON.stringify([{ id: "no", label: "No" }]),
                created_at: "2026-12-17T17:05:00.000Z",
              },
            ],
            threads: [
              {
                threadId: "thr-acme-12",
                project_id: "proj-acme",
                task_key: "ACME-12",
                targetLabel: "ACME-12 Builder",
                role: "builder",
                model: "claude-sonnet-4",
                state: "waiting",
                tokens: 1500,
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
            targetLabel: "ACME-12 Builder",
            role: "builder",
            model: "claude-sonnet-4",
            live: { state: "running" },
            messages: [
              {
                id: "msg-1",
                timestamp: 1765994400000,
                role: "toolResult",
                toolName: "run_command",
                content: "6 tests passed",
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
    expect(bootstrap.source).toBe("live");
    expect(bootstrap.projects[0]!.keyPrefix).toBe("ACME");
    expect(bootstrap.projects[0]!.openCardCount).toBe(1);
    expect(bootstrap.projects[0]!.delegate?.name).toBe("acme-lead");
    expect(bootstrap.projects[0]!.delegate?.elapsedSeconds).toBe(900);

    // Goal inferred from parent_key children; building/merging map to running; worker_thread_id mapped
    expect(bootstrap.tasks[0]!.kind).toBe("goal");
    expect(bootstrap.tasks[1]!.phase).toBe("running");
    expect(bootstrap.tasks[1]!.activeThreadId).toBe("thr-acme-12");
    expect(bootstrap.tasks[2]!.phase).toBe("running");

    // Card projectId resolved via task_key
    expect(bootstrap.openCards[0]!.projectId).toBe("proj-acme");
    expect(bootstrap.openCards[0]!.options).toHaveLength(2);
    expect(bootstrap.openCards[1]!.holder).toBe("agent");

    // Threads use state, targetLabel, and tokens
    expect(bootstrap.threads[0]!.status).toBe("running");
    expect(bootstrap.threads[0]!.title).toBe("acme-lead");
    expect(bootstrap.threads[0]!.totalTokens).toBe(1050);
    expect(bootstrap.threads[1]!.totalTokens).toBe(1500);

    // Pipelines unwrapped from { pipeline, builtin, defaultFor }
    expect(bootstrap.pipelines[0]!.id).toBe("default-build");
    expect(bootstrap.pipelines[0]!.name).toBe("Build & Verify");
    expect(bootstrap.pipelines[0]!.stages).toEqual(["Build", "Verify"]);

    // TaskDetail uses proofs_json, evidence_json, depends_on_json, runs[].results, and filters closed cards
    const detail = await client.getTaskDetail("ACME-12");
    expect(detail.source).toBe("live");
    expect(detail.pipeline).toBe("Build & Verify");
    expect(detail.stage).toBe("Verify");
    expect(detail.acceptanceCriteria).toHaveLength(2);
    expect(detail.acceptanceCriteria[0]!.result).toBe("Verified in unit tests.");
    expect(detail.acceptanceCriteria[0]!.evidence).toBe("6 passed");
    expect(detail.dependencies).toEqual([
      { key: "ACME-11", title: "ACME-11", phase: "queued", relation: "blocked_by" },
    ]);
    expect(detail.gateRuns).toHaveLength(1);
    expect(detail.gateRuns[0]!.stage).toBe("Verify");
    expect(detail.gateRuns[0]!.checks[0]!.outcome).toBe("passed");
    expect(detail.gateRuns[0]!.reviews[0]!.reviewer).toBe("Reviewer");
    expect(detail.gateRuns[0]!.reviews[0]!.outcome).toBe("approved");
    expect(detail.openCards).toHaveLength(1);
    expect(detail.openCards[0]!.id).toBe("card-person");

    // Transcript handles numeric timestamps, toolResult role, and live object with state
    const transcript = await client.getThreadTranscript("thr-acme-12");
    expect(transcript.live).toBe(true);
    expect(transcript.status).toBe("running");
    expect(transcript.entries).toHaveLength(1);
    expect(transcript.entries[0]!.kind).toBe("tool");
    expect(transcript.entries[0]!.timestamp).toBe(new Date(1765994400000).toISOString());
  });

  it("maps all daemon operation wire bodies accurately and enforces source binding", async () => {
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

    const created = await client.runOperation(
      "create-task",
      {
        projectId: "proj-acme",
        title: "Add metrics",
        brief: "Track retry counts",
        pipeline: "default-build",
        parentKey: "ACME-10",
      },
      "live",
    );
    expect(created.taskKey).toBe("ACME-42");

    await client.runOperation("create-ticket", {
      projectId: "proj-acme",
      title: "Fix header",
      request: "Include UTF-8 header",
    });
    await client.runOperation("decide", { cardId: "card-1", optionId: "24h" });
    await client.runOperation("pause", { taskKey: "ACME-12" });
    await client.runOperation("resume", { taskKey: "ACME-12" });
    await client.runOperation("tell", { threadId: "thr-1", text: "Check timeout" });
    await client.runOperation("steer", {
      taskKey: "ACME-12",
      text: "Focus on retry cap",
      threadId: "thr-1",
    });
    await client.runOperation("message", { taskKey: "ACME-12", text: "Status update" });
    await client.runOperation("swap-thread", {
      taskKey: "ACME-12",
      threadId: "thr-1",
      provider: "anthropic",
      model: "claude-sonnet-4",
      reason: "quota",
    });
    await client.runOperation("tell-person", {
      projectId: "proj-acme",
      text: "Ready for review",
      taskKey: "ACME-12",
    });

    expect(sentBodies).toEqual([
      {
        url: "http://127.0.0.1:4310/api/op/create-task",
        body: {
          project: "proj-acme",
          title: "Add metrics",
          brief: "Track retry counts",
          pipelineId: "default-build",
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
        body: { thread: "thr-1", text: "Check timeout" },
      },
      {
        url: "http://127.0.0.1:4310/api/op/steer",
        body: { key: "ACME-12", text: "Focus on retry cap", thread: "thr-1" },
      },
      {
        url: "http://127.0.0.1:4310/api/op/message",
        body: { key: "ACME-12", text: "Status update" },
      },
      {
        url: "http://127.0.0.1:4310/api/op/swap-thread",
        body: {
          task: "ACME-12",
          thread: "thr-1",
          provider: "anthropic",
          model: "claude-sonnet-4",
          reason: "quota",
        },
      },
      {
        url: "http://127.0.0.1:4310/api/op/tell-person",
        body: { project: "proj-acme", text: "Ready for review", key: "ACME-12" },
      },
    ]);

    // Rejects a demo-bound action if the client is currently live
    const countBefore = sentBodies.length;
    await expect(
      client.runOperation("decide", { cardId: "card-demo", optionId: "24h" }, "demo"),
    ).rejects.toMatchObject({ status: 409 });
    expect(sentBodies).toHaveLength(countBefore);

    // Rejects ok: false responses
    await expect(client.runOperation("cancel", { taskKey: "ACME-11" })).rejects.toThrow(
      "Task already merged",
    );

    // Rejects unimplemented operations in demo mode
    const demoClient = new FactoryClient({ demo: true });
    await expect(
      demoClient.runOperation("swap-thread", {
        taskKey: "ACME-12",
        provider: "anthropic",
        model: "claude-sonnet-4",
        reason: "quota",
      }),
    ).rejects.toThrow(/not supported in demo mode/);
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
    expect(fallbackBoot.source).toBe("demo");

    daemonUp = true;
    const liveBoot = await recoverableClient.getBootstrap();
    expect(recoverableClient.isOfflineFallback()).toBe(false);
    expect(liveBoot.source).toBe("live");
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

      handle.subscribeThread("thr-b");
      expect(MockWebSocket.instances[0]!.sent).toEqual([
        { type: "subscribe_thread", threadId: "thr-a" },
        { type: "unsubscribe_thread", threadId: "thr-a" },
        { type: "subscribe_thread", threadId: "thr-b" },
      ]);

      MockWebSocket.instances[0]!.emitClose();
      expect(states).toContain("reconnecting");
      vi.advanceTimersByTime(499);
      expect(MockWebSocket.instances).toHaveLength(1);
      vi.advanceTimersByTime(1);
      expect(MockWebSocket.instances).toHaveLength(2);

      MockWebSocket.instances[1]!.emitClose();
      vi.advanceTimersByTime(999);
      expect(MockWebSocket.instances).toHaveLength(2);
      vi.advanceTimersByTime(1);
      expect(MockWebSocket.instances).toHaveLength(3);

      MockWebSocket.instances[2]!.emitOpen();
      expect(handle.getState()).toBe("connected");
      expect(MockWebSocket.instances[2]!.sent).toEqual([
        { type: "subscribe_thread", threadId: "thr-b" },
      ]);

      MockWebSocket.instances[2]!.emitMessage({
        type: "event",
        event: {
          id: "ev-live",
          kind: "merged",
          body: "ACME-12 merged",
          task_key: "ACME-12",
          created_at: "2026-12-17T18:40:00.000Z",
        },
      });
      expect(frames).toHaveLength(1);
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
