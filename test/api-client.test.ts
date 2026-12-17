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

describe("FactoryClient daemon 26bb700 contract and WebSocket layer", () => {
  it("adapts exact daemon bootstrap, nested task detail, and numeric/toolResult transcript shapes", async () => {
    const fetchMock: typeof fetch = async (input) => {
      const url = String(input);

      if (url.endsWith("/api/bootstrap")) {
        return new Response(
          JSON.stringify({
            version: "2.0.0",
            projects: [
              { id: "proj-acme", name: "acme-api", key_prefix: "ACME" },
              { id: "proj-other", name: "other-svc", key_prefix: "OTH" },
            ],
            tasks: [
              {
                key: "ACME-10",
                project_id: "proj-acme",
                title: "Webhook goal",
                shaped_kind: "goal",
                phase: "building",
                paused: false,
                created_at: 1765983600000,
                updated_at: 1765994400000,
              },
              {
                key: "OTH-1",
                project_id: "proj-other",
                title: "Childless goal via children-done gate",
                phase: "queued",
                paused: false,
                pipeline_json: JSON.stringify({
                  stages: [
                    {
                      id: "wait",
                      label: "Children done",
                      gate: [{ id: "cd", kind: "children-done" }],
                    },
                  ],
                }),
                created_at: 1765983600000,
                updated_at: 1765994400000,
              },
              {
                key: "ACME-12",
                project_id: "proj-acme",
                parent_key: "ACME-10",
                title: "Backoff worker",
                phase: "building",
                stage: "Verify",
                pipeline_id: "default-build",
                paused: false,
                worker_thread_id: "thr-acme-12",
                created_at: 1765987200000,
                updated_at: 1765994400000,
              },
              {
                key: "ACME-13",
                project_id: "proj-acme",
                parent_key: "ACME-10",
                title: "Dead-letter replay",
                phase: "merging",
                paused: false,
                created_at: 1765990800000,
                updated_at: 1765994400000,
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
                holder_kind: "person",
                status: "open",
                options_json: JSON.stringify([
                  { id: "24h", label: "24 hours", suggested: true },
                  { id: "72h", label: "72 hours" },
                ]),
                threadId: "thr-acme-12",
                created_at: 1765994400000,
              },
              {
                id: "card-agent",
                task_key: "ACME-12",
                title: "Agent internal check",
                summary: "Held by delegate",
                question: "Verify migration",
                kind: "review",
                holder_kind: "agent",
                status: "open",
                options_json: JSON.stringify([{ id: "ok", label: "OK" }]),
                threadId: "thr-acme-12",
                created_at: 1765994400000,
              },
            ],
            delegateNotes: [
              {
                project: "proj-acme",
                author_label: "acme-lead",
                body: "Round 2 checks passed.",
                task_key: "ACME-12",
                updated_at: 1765994400000,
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
              },
              {
                threadId: "thr-other-delegate",
                project_id: "proj-other",
                targetLabel: "watching acme-api mirror",
                role: "delegate",
                model: "claude-sonnet-4",
                state: "idle",
                tokens: 200,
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
              },
            ],
            pipelines: [
              {
                pipeline: {
                  id: "default-build",
                  label: "Build & Verify",
                  stages: [
                    { id: "build", label: "Build" },
                    { id: "verify", label: "Verify" },
                  ],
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
                "1": { result: "Submitted test output.", evidence: "6 passed" },
              }),
              depends_on_json: JSON.stringify(["ACME-11"]),
              created_at: 1765987200000,
              updated_at: 1765994400000,
            },
            pipeline: {
              pipeline: {
                id: "default-build",
                label: "Build & Verify",
                stages: [
                  { id: "build", label: "Build" },
                  {
                    id: "verify",
                    label: "Verify",
                    gate: [
                      { id: "checks-1", kind: "check", label: "Unit tests", command: "npm test" },
                      {
                        id: "rev-1",
                        kind: "question",
                        label: "Independent review",
                        askedOf: { kind: "agent", role: "reviewer" },
                      },
                      {
                        id: "q-human",
                        kind: "question",
                        label: "Release sign-off",
                        askedOf: { kind: "human" },
                      },
                    ],
                  },
                ],
              },
              builtin: true,
            },
            stage: { id: "verify", label: "Verify" },
            runs: [
              {
                round: 1,
                stage_index: 1,
                status: "running",
                created_at: 1765993000000,
                ended_at: 1765993600000,
                results: [
                  {
                    kind: "check",
                    item_id: "checks-1",
                    outcome: "passed",
                    output: "All passed",
                  },
                  {
                    kind: "question",
                    item_id: "rev-1",
                    outcome: "approved",
                    respondent: "Reviewer",
                    output: "Looks clean.",
                  },
                  {
                    kind: "question",
                    item_id: "q-human",
                    outcome: "pending",
                    respondent: "Owner",
                    output: "Awaiting sign-off.",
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
                holder_kind: "person",
                status: "open",
                options_json: JSON.stringify([{ id: "24h", label: "24 hours", suggested: true }]),
                threadId: "thr-acme-12",
                created_at: 1765994400000,
              },
              {
                id: "card-answered",
                task_key: "ACME-12",
                title: "Old answered card",
                summary: "Already closed",
                question: "Old question",
                holder_kind: "person",
                status: "answered",
                options_json: JSON.stringify([{ id: "yes", label: "Yes" }]),
                created_at: 1765990000000,
              },
            ],
            threads: [
              {
                thread_id: "thr-acme-12",
                kind: "builder",
                status: { state: "waiting", model: "claude-sonnet-4" },
                usage: { input: 1000, output: 500, total: 1500 },
              },
            ],
            recentEvents: [
              {
                id: "ev-1",
                type: "gate_run",
                body: "Round 1 checks passed",
                at: 1765993500000,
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
    expect(bootstrap.projects[0]!.openCardCount).toBe(1);
    expect(bootstrap.projects[0]!.delegate?.name).toBe("acme-lead");
    expect(bootstrap.projects[0]!.delegate?.elapsedSeconds).toBeGreaterThan(0);
    // Exact project binding prevents proj-other's delegate from matching proj-acme
    expect(bootstrap.projects[1]!.delegate?.name).toBe("watching acme-api mirror");

    // Goals via shaped_kind AND children-done gate even with 0 children
    expect(bootstrap.tasks[0]!.kind).toBe("goal");
    expect(bootstrap.tasks[1]!.kind).toBe("goal");
    expect(bootstrap.tasks[2]!.phase).toBe("running");
    expect(bootstrap.tasks[2]!.activeThreadId).toBe("thr-acme-12");
    expect(bootstrap.tasks[3]!.phase).toBe("running");

    // Card holder_kind + projectId via task_key
    expect(bootstrap.openCards[0]!.holder).toBe("person");
    expect(bootstrap.openCards[0]!.projectId).toBe("proj-acme");
    expect(bootstrap.openCards[1]!.holder).toBe("agent");

    // ProjectPersonNoteRow fields
    expect(bootstrap.delegateNotes[0]!.projectId).toBe("proj-acme");
    expect(bootstrap.delegateNotes[0]!.projectName).toBe("acme-api");
    expect(bootstrap.delegateNotes[0]!.delegateName).toBe("acme-lead");
    expect(bootstrap.delegateNotes[0]!.createdAt).toBe(new Date(1765994400000).toISOString());
    expect(bootstrap.delegateNotes[0]!.id).toBe(
      `proj-acme:acme-lead:${new Date(1765994400000).toISOString()}`,
    );

    // Pipelines unwrapped with stage labels
    expect(bootstrap.pipelines[0]!.name).toBe("Build & Verify");
    expect(bootstrap.pipelines[0]!.stages).toEqual(["Build", "Verify"]);

    // TaskDetail: proofs_json/evidence_json keep evidence distinct from passed outcome,
    // gate results resolve question/askedOf + created_at/ended_at, thread_id/kind/status/usage, recentEvents + at
    const detail = await client.getTaskDetail("ACME-12");
    expect(detail.stage).toBe("Verify");
    expect(detail.acceptanceCriteria).toHaveLength(2);
    expect(detail.acceptanceCriteria[0]!.status).toBe("in_progress");
    expect(detail.acceptanceCriteria[0]!.evidence).toBe("6 passed");
    expect(detail.gateRuns[0]!.stage).toBe("Verify");
    expect(detail.gateRuns[0]!.startedAt).toBe(new Date(1765993000000).toISOString());
    expect(detail.gateRuns[0]!.finishedAt).toBe(new Date(1765993600000).toISOString());
    expect(detail.gateRuns[0]!.checks[0]!.name).toBe("Unit tests");
    expect(detail.gateRuns[0]!.checks[0]!.command).toBe("npm test");
    expect(detail.gateRuns[0]!.reviews).toHaveLength(1);
    expect(detail.gateRuns[0]!.reviews[0]!.reviewer).toBe("Reviewer");
    expect(detail.gateRuns[0]!.questions).toHaveLength(1);
    expect(detail.gateRuns[0]!.questions![0]!.label).toBe("Release sign-off");
    expect(detail.gateRuns[0]!.questions![0]!.respondent).toBe("Owner");
    expect(detail.openCards).toHaveLength(1);
    expect(detail.threads[0]!.id).toBe("thr-acme-12");
    expect(detail.threads[0]!.role).toBe("builder");
    expect(detail.threads[0]!.status).toBe("waiting");
    expect(detail.threads[0]!.totalTokens).toBe(1500);
    expect(detail.recentEvents).toHaveLength(1);
    expect(detail.recentEvents[0]!.createdAt).toBe(new Date(1765993500000).toISOString());

    const transcript = await client.getThreadTranscript("thr-acme-12");
    expect(transcript.live).toBe(true);
    expect(transcript.status).toBe("running");
    expect(transcript.entries[0]!.kind).toBe("tool");
    expect(transcript.entries[0]!.timestamp).toBe(new Date(1765994400000).toISOString());
  });

  it("maps daemon operation wire bodies, preserves extra accepted fields, and enforces source binding", async () => {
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
      return new Response(JSON.stringify({ ok: true, result: {}, text: "Done" }), { status: 200 });
    };

    const client = new FactoryClient({
      baseUrl: "http://127.0.0.1:4310",
      demo: false,
      allowDemoFallback: false,
      fetchImpl: fetchMock,
    });

    await client.runOperation(
      "create-task",
      {
        projectId: "proj-acme",
        title: "Add metrics",
        brief: "Track retry counts",
        pipeline: "default-build",
        proof: ["Metric increments on retry"],
        start: false,
      },
      "live",
    );

    await client.runOperation("swap-thread", {
      taskKey: "ACME-12",
      threadId: "thr-1",
      provider: "anthropic",
      model: "claude-sonnet-4",
      reason: "quota",
      role: "builder",
      requestId: "req-99",
    });

    await client.runOperation("tell", { threadId: "thr-1", text: "Check timeout" });
    await client.runOperation("tell-person", {
      projectId: "proj-acme",
      text: "Ready for review",
      taskKey: "ACME-12",
    });

    // Raw daemon payloads are preserved without overwriting keys with undefined
    await client.runOperation("create-task", {
      project: "proj-acme",
      title: "Raw task",
      brief: "Raw brief",
    });
    await client.runOperation("decide", { card: "c-raw", option: "opt-raw" });
    await client.runOperation("pause", { key: "ACME-12" });
    await client.runOperation("tell", { thread: "thr-raw", text: "Raw text" });

    expect(sentBodies).toEqual([
      {
        url: "http://127.0.0.1:4310/api/op/create-task",
        body: {
          project: "proj-acme",
          title: "Add metrics",
          brief: "Track retry counts",
          pipelineId: "default-build",
          proof: ["Metric increments on retry"],
          start: false,
        },
      },
      {
        url: "http://127.0.0.1:4310/api/op/swap-thread",
        body: {
          task: "ACME-12",
          thread: "thr-1",
          provider: "anthropic",
          model: "claude-sonnet-4",
          reason: "quota",
          role: "builder",
          requestId: "req-99",
        },
      },
      {
        url: "http://127.0.0.1:4310/api/op/tell",
        body: { thread: "thr-1", text: "Check timeout" },
      },
      {
        url: "http://127.0.0.1:4310/api/op/tell-person",
        body: { project: "proj-acme", text: "Ready for review", key: "ACME-12" },
      },
      {
        url: "http://127.0.0.1:4310/api/op/create-task",
        body: { project: "proj-acme", title: "Raw task", brief: "Raw brief" },
      },
      {
        url: "http://127.0.0.1:4310/api/op/decide",
        body: { card: "c-raw", option: "opt-raw" },
      },
      {
        url: "http://127.0.0.1:4310/api/op/pause",
        body: { key: "ACME-12" },
      },
      {
        url: "http://127.0.0.1:4310/api/op/tell",
        body: { thread: "thr-raw", text: "Raw text" },
      },
    ]);

    await expect(
      client.runOperation("decide", { cardId: "card-demo", optionId: "24h" }, "demo"),
    ).rejects.toMatchObject({ status: 409 });
  });

  it("keeps live/demo source queries strictly isolated and does not fallback on 401 or JSON syntax errors", async () => {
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

    await expect(authClient.getBootstrapForSource("live")).rejects.toBeInstanceOf(FactoryApiError);
    expect(authClient.isOfflineFallback()).toBe(false);

    const badJsonClient = new FactoryClient({
      baseUrl: "http://127.0.0.1:4310",
      demo: false,
      allowDemoFallback: true,
      fetchImpl: async () => new Response("{bad json", { status: 200 }),
    });

    await expect(badJsonClient.getBootstrapForSource("live")).rejects.toBeInstanceOf(SyntaxError);
    expect(badJsonClient.isOfflineFallback()).toBe(false);

    // Network error flips offlineFallback=true and rejects live source (never polluting live cache)
    const netClient = new FactoryClient({
      baseUrl: "http://127.0.0.1:4310",
      demo: false,
      allowDemoFallback: true,
      fetchImpl: async () => {
        throw new TypeError("Failed to fetch");
      },
    });

    await expect(netClient.getBootstrapForSource("live")).rejects.toBeInstanceOf(TypeError);
    expect(netClient.isOfflineFallback()).toBe(true);
    const demoBoot = await netClient.getBootstrapForSource("demo");
    expect(demoBoot.source).toBe("demo");
  });

  it("parses nested WS thread_update frames and stops scheduling timers if closed inside onStateChange", () => {
    vi.useFakeTimers();
    MockWebSocket.instances = [];
    try {
      const frames: WsFrame[] = [];
      const client = new FactoryClient({
        baseUrl: "http://127.0.0.1:4310",
        demo: false,
        webSocketImpl: MockWebSocket as unknown as typeof WebSocket,
        reconnectBaseDelayMs: 500,
      });

      let handleRef: ReturnType<FactoryClient["connectWebSocket"]> | null = null;
      handleRef = client.connectWebSocket({
        onFrame: (f) => frames.push(f),
        onStateChange: (s) => {
          if (s === "reconnecting") {
            handleRef?.close();
          }
        },
      });

      const ws = MockWebSocket.instances[0]!;
      ws.emitOpen();

      // Nested daemon thread_update frame
      ws.emitMessage({
        type: "thread_update",
        threadId: "thr-acme-12",
        update: {
          appendedMessages: [
            { id: "m-2", timestamp: 1765994500000, role: "assistant", content: "Done." },
          ],
          live: { state: "running" },
          usage: { input: 200, output: 80, total: 280 },
        },
      });

      expect(frames).toHaveLength(1);
      expect(frames[0]!.type).toBe("thread_update");
      if (frames[0]!.type === "thread_update") {
        expect(frames[0]!.live).toBe(true);
        expect(frames[0]!.status).toBe("running");
        expect(frames[0]!.totalTokens).toBe(280);
        expect(frames[0]!.appendedMessages).toHaveLength(1);
        expect(frames[0]!.entry?.content).toBe("Done.");
      }

      // Close triggers onStateChange("reconnecting"), which synchronously closes handleRef -> NO timer installed
      ws.emitClose();
      vi.advanceTimersByTime(5000);
      expect(MockWebSocket.instances).toHaveLength(1);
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

  it("recovers from demo fallback when WS stays open and guards close inside fallback listener", async () => {
    MockWebSocket.instances = [];
    let failBootstrap = true;

    const fetchMock: typeof fetch = async () => {
      if (failBootstrap) {
        throw new TypeError("Transient network error");
      }
      return new Response(
        JSON.stringify({
          projects: [],
          tasks: [],
          openCards: [],
          delegateNotes: [],
          threads: [],
          pipelines: [],
          version: "2.2.0-recovered",
        }),
        { status: 200 },
      );
    };

    const client = new FactoryClient({
      baseUrl: "http://127.0.0.1:4310",
      demo: false,
      allowDemoFallback: true,
      fetchImpl: fetchMock,
      webSocketImpl: MockWebSocket as unknown as typeof WebSocket,
    });

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    function Harness() {
      const { data } = useBootstrap();
      const { offlineFallback } = useFactoryRealtime(null);
      return createElement("div", null, `${offlineFallback ? "fallback" : "live"}:${data?.version ?? ""}`);
    }

    const { getByText } = render(
      createElement(
        QueryClientProvider,
        { client: queryClient },
        createElement(FactoryClientProvider, { client, children: createElement(Harness) }),
      ),
    );

    await waitFor(() => {
      expect(getByText(/fallback:.*demo/)).toBeInTheDocument();
    });

    // WS stays open while daemon recovers; next WS event triggers live bootstrap recovery
    failBootstrap = false;
    const ws = MockWebSocket.instances[0]!;
    act(() => {
      ws.emitMessage({
        type: "event",
        event: { id: "e-rec", kind: "task_updated", body: "Recovered" },
      });
    });

    await waitFor(() => {
      expect(getByText("live:2.2.0-recovered")).toBeInTheDocument();
    });

    // Guard check: closing inside onOfflineFallbackChange during socket.onopen blocks "connected"
    MockWebSocket.instances = [];
    const client2 = new FactoryClient({
      baseUrl: "http://127.0.0.1:4310",
      demo: false,
      allowDemoFallback: true,
      fetchImpl: async () => {
        throw new TypeError("offline");
      },
      webSocketImpl: MockWebSocket as unknown as typeof WebSocket,
    });
    await expect(client2.getBootstrapForSource("live")).rejects.toBeInstanceOf(TypeError);
    expect(client2.isOfflineFallback()).toBe(true);

    const states: string[] = [];
    let handleRef: ReturnType<FactoryClient["connectWebSocket"]> | null = null;
    client2.onOfflineFallbackChange((fallback) => {
      if (!fallback) {
        handleRef?.close();
      }
    });
    handleRef = client2.connectWebSocket({
      onFrame: () => undefined,
      onStateChange: (s) => states.push(s),
    });

    MockWebSocket.instances[0]!.emitOpen();
    expect(states).not.toContain("connected");
    expect(handleRef.getState()).toBe("disconnected");
  });
});
