import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import {
  FactoryClient,
  FactoryClientProvider,
  type CardItem,
  type TaskSummary,
  type ThreadSummary,
} from "../src/api";
import { App } from "../src/App";
import { classifyDiffLines, CodeBlock } from "../src/components/CodeBlock";
import { parseMarkdownBlocks, RichTranscriptText } from "../src/components/RichTranscriptText";
import {
  resolveComposerRoute,
  ThreadConsole,
  toDaemonSwapRole,
} from "../src/components/ThreadConsole";
import { ThemeProvider, useTheme } from "../src/lib/theme";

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

  close() {
    this.closed = true;
  }
}

function makeThread(overrides: Partial<ThreadSummary> = {}): ThreadSummary {
  return {
    id: "thr-acme-12-build",
    projectId: "proj-acme",
    taskKey: "ACME-12",
    title: "ACME-12 Builder",
    role: "builder",
    model: "claude-sonnet-4",
    status: "running",
    inputTokens: 12000,
    outputTokens: 3200,
    totalTokens: 15200,
    startedAt: "2026-12-17T18:00:00.000Z",
    updatedAt: "2026-12-17T18:20:00.000Z",
    ...overrides,
  };
}

function makeTask(overrides: Partial<TaskSummary> = {}): TaskSummary {
  return {
    key: "ACME-12",
    projectId: "proj-acme",
    title: "Backoff worker",
    kind: "task",
    phase: "running",
    paused: false,
    openCardCount: 1,
    activeThreadId: "thr-acme-12-build",
    createdAt: "2026-12-17T17:00:00.000Z",
    updatedAt: "2026-12-17T18:20:00.000Z",
    ...overrides,
  };
}

function makeOpenCard(overrides: Partial<CardItem> = {}): CardItem {
  return {
    id: "card-1",
    taskKey: "ACME-12",
    projectId: "proj-acme",
    title: "Pick retry window",
    summary: "Choose max retry retention.",
    question: "How long should failed webhooks retry?",
    kind: "decision",
    holder: "person",
    options: [
      { id: "24h", label: "24 hours", suggested: true },
      { id: "72h", label: "72 hours" },
    ],
    threadId: "thr-acme-12-build",
    createdAt: "2026-12-17T18:15:00.000Z",
    ...overrides,
  };
}

function renderWithProviders(
  ui: React.ReactElement,
  client: FactoryClient,
  queryClient?: QueryClient,
) {
  const qc =
    queryClient ??
    new QueryClient({
      defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
    });
  return {
    queryClient: qc,
    ...render(
      <QueryClientProvider client={qc}>
        <FactoryClientProvider client={client}>
          <ThemeProvider>{ui}</ThemeProvider>
        </FactoryClientProvider>
      </QueryClientProvider>,
    ),
  };
}

afterEach(() => {
  MockWebSocket.instances = [];
  window.localStorage.clear();
  document.documentElement.removeAttribute("data-theme");
});

describe("CodeBlock & RichTranscriptText: Markdown blocks, fence indent, Shiki, and multi-file diffs", () => {
  it("highlights backtick/tilde fences, preserves 4-space indented backticks inside source, and classifies multi-file diffs without git headers", () => {
    window.localStorage.setItem("pi-factory-theme", "light");

    const markdown = [
      "## Summary",
      "- First **bold** item",
      "- Second `inline` item",
      "",
      "1. Ordered step",
      "",
      "> Quoted note",
      "",
      "~~~ts",
      "const tildeFence = true;",
      "~~~",
      "",
      "```ts",
      "const template = [",
      "    ```",
      "  'still inside code'",
      "];",
      "```",
    ].join("\n");

    const parsed = parseMarkdownBlocks(markdown);
    const codeBlocks = parsed.filter((b) => b.type === "code");
    expect(codeBlocks).toHaveLength(2);
    expect(codeBlocks[1]!.content).toContain("    ```");
    expect(codeBlocks[1]!.content).toContain("'still inside code'");

    // Multi-file unified diff WITHOUT `diff --git` headers: hunk counts detect end of hunk 1
    const multiFileDiff = [
      "--- a/first.ts",
      "+++ b/first.ts",
      "@@ -1,1 +1,1 @@",
      "---count;",
      "+++count;",
      "--- a/second.ts",
      "+++ b/second.ts",
      "@@ -1,1 +1,1 @@",
      "-oldVal",
      "+newVal",
    ].join("\n");

    expect(classifyDiffLines(multiFileDiff.split("\n"))).toEqual([
      "meta",
      "meta",
      "hunk",
      "remove",
      "add",
      "meta",
      "meta",
      "hunk",
      "remove",
      "add",
    ]);

    function Harness() {
      const { toggleTheme } = useTheme();
      return (
        <div>
          <button type="button" onClick={toggleTheme}>
            Toggle theme
          </button>
          <RichTranscriptText content={markdown} />
          <CodeBlock code={multiFileDiff} lang="diff" />
        </div>
      );
    }

    const { container } = render(
      <ThemeProvider>
        <Harness />
      </ThemeProvider>,
    );

    expect(screen.getByRole("heading", { level: 2, name: "Summary" })).toBeInTheDocument();
    expect(container.querySelectorAll("ul li")).toHaveLength(2);
    expect(container.querySelectorAll("ol li")).toHaveLength(1);
    expect(container.querySelector("blockquote")).toHaveTextContent("Quoted note");

    const blocks = container.querySelectorAll("[data-shiki-block='true']");
    expect(blocks).toHaveLength(3);
    expect(blocks[0]).toHaveAttribute("data-shiki-lang", "typescript");
    expect(blocks[0]).toHaveAttribute("data-shiki-theme", "github-light");
    expect(blocks[2]).toHaveAttribute("data-diff", "true");

    fireEvent.click(screen.getByRole("button", { name: "Toggle theme" }));
    expect(blocks[0]).toHaveAttribute("data-shiki-theme", "github-dark");
    expect(blocks[2]).toHaveAttribute("data-shiki-theme", "github-dark");
  });
});

describe("ThreadConsole daemon contract, live state, virtualization, and workspace integration", () => {
  it("correlates daemon callId + toolCallId, respects live tool status/output, clears activeTools: [], and does not pulse on unspecified historical calls", async () => {
    const fetchMock: typeof fetch = async (input) => {
      const url = String(input);
      if (url.endsWith("/api/threads/thr-daemon/transcript")) {
        return new Response(
          JSON.stringify({
            threadId: "thr-daemon",
            targetLabel: "ACME-12 Builder",
            role: "builder",
            model: "claude-sonnet-4",
            live: {
              state: "running",
              streamingThinking: "Checking backoff cap edge cases...",
              streamingText: "Applying the final patch now.",
              activeTools: [
                {
                  callId: "tc-live-done",
                  name: "read_file",
                  args: { path: "src/config.ts" },
                  status: "done",
                  output: "export const MAX = 15;",
                },
                {
                  callId: "tc-live-sleep",
                  name: "run_command",
                  args: { command: "factory_wait" },
                  status: "sleeping",
                },
                {
                  callId: "tc-live-run",
                  name: "run_command",
                  args: { command: "npm test" },
                  status: "running",
                },
              ],
            },
            messages: [
              {
                id: "asst-1",
                timestamp: 1765994400000,
                role: "assistant",
                thinking: "First I will update the backoff formula.",
                content: "Updating the retry worker.",
                toolCalls: [
                  {
                    callId: "tc-edit-1",
                    name: "edit_file",
                    arguments: { path: "src/retry.ts" },
                  },
                  {
                    callId: "tc-orphan-hist",
                    name: "read_file",
                    arguments: { path: "README.md" },
                  },
                ],
              },
              {
                id: "res-1",
                timestamp: 1765994402000,
                role: "toolResult",
                toolCallId: "tc-edit-1",
                diff: "--- a/src/retry.ts\n+++ b/src/retry.ts\n@@ -1 +1 @@\n-const cap = 5;\n+const cap = 15;",
                output: "Edited src/retry.ts",
                durationMs: 65,
              },
            ],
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

    const { container } = renderWithProviders(
      <ThreadConsole
        thread={makeThread({ id: "thr-daemon" })}
        task={makeTask({ activeThreadId: "thr-daemon" })}
        onOpenTask={() => undefined}
      />,
      client,
    );

    const ws = MockWebSocket.instances[0]!;
    act(() => ws.emitOpen());

    // Assistant thinking, assistant text, and callId <-> toolCallId correlated tool card all appear
    expect(
      await screen.findByRole("button", { name: /First I will update the backoff formula/ }),
    ).toBeInTheDocument();
    expect(screen.getByText("Updating the retry worker.")).toBeInTheDocument();

    const editBtn = screen.getByRole("button", { name: /Edited src\/retry\.ts ✓/ });
    fireEvent.click(editBtn);
    expect(container.textContent).toContain("src/retry.ts");
    expect(container.querySelector("[data-shiki-block='true'][data-diff='true']")).not.toBeNull();

    // Live slot with status: "done" + output renders as done (not running) and exposes its output
    const doneLiveBtn = screen.getByRole("button", { name: /Read src\/config\.ts ✓/ });
    expect(doneLiveBtn.closest("[data-tool-status]")).toHaveAttribute("data-tool-status", "done");
    fireEvent.click(doneLiveBtn);
    expect(container.textContent).toContain("export const MAX = 15;");

    // Live slot with status: "sleeping" renders sleeping status + badge, NOT "Ran" and NOT in running pulse
    const sleepLiveBtn = screen.getByRole("button", { name: /Sleeping factory_wait/ });
    expect(sleepLiveBtn.closest("[data-tool-status]")).toHaveAttribute("data-tool-status", "sleeping");
    expect(within(sleepLiveBtn).getByText("sleeping")).toBeInTheDocument();

    // Unresolved historical call stays unspecified even after repeated snapshot refresh
    const orphanBtn = screen.getByRole("button", { name: /Read README\.md/ });
    expect(orphanBtn.closest("[data-tool-status]")).toHaveAttribute("data-tool-status", "unspecified");

    // Pulse bar lists ONLY the running tool (run_command), not the done or sleeping tools
    expect(screen.getByRole("status")).toHaveTextContent("Running run_command...");

    // Repeat the unresolved tool call in a thread_subscribed refresh -> MUST stay unspecified (not done!)
    act(() => {
      ws.emitMessage({
        type: "thread_subscribed",
        threadId: "thr-daemon",
        snapshot: {
          threadId: "thr-daemon",
          targetLabel: "ACME-12 Builder",
          role: "builder",
          model: "claude-sonnet-4",
          live: { state: "active", activeTools: [], streamingText: "Finishing summary..." },
          messages: [
            {
              id: "asst-1",
              timestamp: 1765994400000,
              role: "assistant",
              content: "Updating the retry worker.",
              toolCalls: [
                { callId: "tc-orphan-hist", name: "read_file", arguments: { path: "README.md" } },
              ],
            },
          ],
        },
      });
    });

    await waitFor(() => {
      expect(screen.getByRole("status")).toHaveTextContent("Streaming reply...");
    });
    expect(
      screen.getByRole("button", { name: /Read README\.md/ }).closest("[data-tool-status]"),
    ).toHaveAttribute("data-tool-status", "unspecified");

    // Idle update -> pulse disappears even though tc-orphan-hist had no recorded result or status
    act(() => {
      ws.emitMessage({
        type: "thread_update",
        threadId: "thr-daemon",
        update: {
          live: { state: "idle", activeTools: [] },
        },
      });
    });

    await waitFor(() => {
      expect(screen.queryByRole("status")).not.toBeInTheDocument();
    });
  });

  it("uses one WS subscription owner in Workspace, preserves ordered history across reconnects, and handles slow HTTP without clobbering WS", async () => {
    let resolveSlowHttp!: (res: Response) => void;

    const fetchMock: typeof fetch = async (input) => {
      const url = String(input);
      if (url.endsWith("/api/bootstrap")) {
        return new Response(
          JSON.stringify({
            version: "2.0.0",
            projects: [{ id: "proj-acme", name: "acme-api", key_prefix: "ACME" }],
            tasks: [
              {
                key: "ACME-12",
                project_id: "proj-acme",
                title: "Backoff worker",
                phase: "building",
                paused: false,
                worker_thread_id: "thr-1",
              },
            ],
            openCards: [],
            delegateNotes: [],
            threads: [
              {
                threadId: "thr-1",
                project_id: "proj-acme",
                task_key: "ACME-12",
                targetLabel: "ACME-12 Builder",
                role: "builder",
                model: "claude-sonnet-4",
                state: "running",
                tokens: 1500,
              },
              {
                threadId: "thr-2",
                project_id: "proj-acme",
                task_key: "ACME-12",
                targetLabel: "ACME-12 Reviewer",
                role: "reviewer",
                model: "gpt-5",
                state: "idle",
                tokens: 500,
              },
            ],
            pipelines: [],
          }),
          { status: 200 },
        );
      }
      if (url.endsWith("/api/threads/thr-1/transcript")) {
        return new Promise<Response>((resolve) => {
          resolveSlowHttp = resolve;
        });
      }
      if (url.endsWith("/api/threads/thr-2/transcript")) {
        return new Response(
          JSON.stringify({
            threadId: "thr-2",
            targetLabel: "ACME-12 Reviewer",
            role: "reviewer",
            model: "gpt-5",
            live: { state: "idle" },
            messages: [{ id: "r-1", timestamp: 1765994400000, role: "assistant", content: "Review ready" }],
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

    render(<App client={client} />);

    fireEvent.click(await screen.findByRole("tab", { name: /Agents/ }));
    fireEvent.click(screen.getByText("ACME-12 Builder"));

    const ws = MockWebSocket.instances[0]!;
    act(() => ws.emitOpen());

    // Single subscribe_thread, zero spurious unsubscribe on socket open
    expect(ws.sent).toEqual([{ type: "subscribe_thread", threadId: "thr-1" }]);

    // Daemon sends thread_subscribed snapshot + thread_update BEFORE slow HTTP resolves
    act(() => {
      ws.emitMessage({
        type: "thread_subscribed",
        threadId: "thr-1",
        snapshot: {
          threadId: "thr-1",
          targetLabel: "ACME-12 Builder",
          role: "builder",
          model: "claude-sonnet-4",
          live: { state: "running" },
          messages: [
            { id: "m-1", timestamp: 1765994400000, role: "assistant", content: "Older message 1" },
            { id: "m-2", timestamp: 1765994405000, role: "assistant", content: "Snapshot message 2" },
          ],
        },
      });
      ws.emitMessage({
        type: "thread_update",
        threadId: "thr-1",
        update: {
          appendedMessages: [
            { id: "m-3", timestamp: 1765994410000, role: "assistant", content: "Live WS message 3" },
          ],
          live: { state: "running" },
        },
      });
    });

    const consoleAside = await screen.findByRole("complementary", { name: "Thread ACME-12 Builder" });
    expect(await within(consoleAside).findByText("Live WS message 3")).toBeInTheDocument();

    // Slow HTTP snapshot returns an overlapping mid-window [m-2, m-3] while cache already has [m-1, m-2, m-3]
    // -> MUST NOT reorder [m-2, m-3] ahead of m-1!
    await act(async () => {
      resolveSlowHttp(
        new Response(
          JSON.stringify({
            threadId: "thr-1",
            targetLabel: "ACME-12 Builder",
            role: "builder",
            model: "claude-sonnet-4",
            live: { state: "running" },
            messages: [
              { id: "m-2", timestamp: 1765994405000, role: "assistant", content: "Snapshot message 2" },
              { id: "m-3", timestamp: 1765994410000, role: "assistant", content: "Live WS message 3" },
            ],
          }),
          { status: 200 },
        ),
      );
    });

    const textAfterSlowHttp = consoleAside.textContent ?? "";
    expect(textAfterSlowHttp.indexOf("Older message 1")).toBeGreaterThan(-1);
    expect(textAfterSlowHttp.indexOf("Older message 1")).toBeLessThan(
      textAfterSlowHttp.indexOf("Snapshot message 2"),
    );
    expect(textAfterSlowHttp.indexOf("Snapshot message 2")).toBeLessThan(
      textAfterSlowHttp.indexOf("Live WS message 3"),
    );

    // Reconnect snapshot only includes recent [m-3, m-4] -> older m-1 and m-2 remain preserved in order!
    act(() => {
      ws.emitMessage({
        type: "thread_subscribed",
        threadId: "thr-1",
        snapshot: {
          threadId: "thr-1",
          targetLabel: "ACME-12 Builder",
          role: "builder",
          model: "claude-sonnet-4",
          live: { state: "running" },
          messages: [
            { id: "m-3", timestamp: 1765994410000, role: "assistant", content: "Live WS message 3" },
            { id: "m-4", timestamp: 1765994420000, role: "assistant", content: "Reconnect message 4" },
          ],
        },
      });
    });

    expect(await within(consoleAside).findByText("Reconnect message 4")).toBeInTheDocument();
    const consoleText = consoleAside.textContent ?? "";
    expect(consoleText.indexOf("Older message 1")).toBeGreaterThan(-1);
    expect(consoleText.indexOf("Older message 1")).toBeLessThan(consoleText.indexOf("Live WS message 3"));
    expect(consoleText.indexOf("Live WS message 3")).toBeLessThan(consoleText.indexOf("Reconnect message 4"));

    // Switch to thr-2 and close pane -> clean single unsubscribe/subscribe sequence
    fireEvent.click(screen.getByText("ACME-12 Reviewer"));
    expect(await screen.findByText("Review ready")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Close thread pane" }));
    expect(ws.sent).toEqual([
      { type: "subscribe_thread", threadId: "thr-1" },
      { type: "unsubscribe_thread", threadId: "thr-1" },
      { type: "subscribe_thread", threadId: "thr-2" },
      { type: "unsubscribe_thread", threadId: "thr-2" },
    ]);
  });

  it("pins scroll position on live height growth and after Jump to latest, and virtualizes long transcripts", async () => {
    const fetchMock: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          threadId: "thr-scroll",
          targetLabel: "ACME-12 Builder",
          role: "builder",
          model: "claude-sonnet-4",
          live: { state: "running", streamingText: "Step 1" },
          messages: Array.from({ length: 40 }, (_, i) => ({
            id: `m-${i}`,
            timestamp: 1765994400000 + i * 1000,
            role: "assistant",
            content: `Message line #${i}`,
          })),
        }),
        { status: 200 },
      );

    const client = new FactoryClient({
      baseUrl: "http://127.0.0.1:4310",
      demo: false,
      allowDemoFallback: false,
      fetchImpl: fetchMock,
      webSocketImpl: MockWebSocket as unknown as typeof WebSocket,
    });

    renderWithProviders(
      <ThreadConsole thread={makeThread({ id: "thr-scroll" })} onOpenTask={() => undefined} />,
      client,
    );

    const ws = MockWebSocket.instances[0]!;
    act(() => ws.emitOpen());

    const scrollEl = await screen.findByTestId("thread-scroll-container");
    await waitFor(() => {
      const renderedRows = scrollEl.querySelectorAll("[data-index]");
      expect(renderedRows.length).toBeGreaterThan(0);
      expect(renderedRows.length).toBeLessThan(40);
    });

    let currentScrollHeight = 4000;
    Object.defineProperty(scrollEl, "scrollHeight", {
      configurable: true,
      get: () => currentScrollHeight,
    });
    Object.defineProperty(scrollEl, "clientHeight", { configurable: true, value: 600 });
    Object.defineProperty(scrollEl, "scrollTop", { configurable: true, writable: true, value: 3400 });

    currentScrollHeight = 4400;
    act(() => {
      ws.emitMessage({
        type: "thread_update",
        threadId: "thr-scroll",
        update: {
          live: { state: "running", streamingText: "Step 1\nStep 2\nStep 3\nStep 4" },
        },
      });
    });

    await waitFor(() => {
      expect(scrollEl.scrollTop).toBe(4400);
    });

    scrollEl.scrollTop = 200;
    fireEvent.scroll(scrollEl);

    const jumpButton = screen.getByRole("button", { name: /Jump to latest/ });
    expect(jumpButton).toBeInTheDocument();

    currentScrollHeight = 4600;
    act(() => {
      ws.emitMessage({
        type: "thread_update",
        threadId: "thr-scroll",
        update: {
          live: { state: "running" },
          appendedMessages: [
            { id: "m-41", timestamp: 1765995000000, role: "assistant", content: "New line 41" },
          ],
        },
      });
    });

    await waitFor(() => {
      expect(within(jumpButton).getByTestId("unread-count")).toHaveTextContent("(1)");
    });

    fireEvent.click(jumpButton);
    expect(scrollEl.scrollTop).toBe(4600);
    expect(screen.queryByRole("button", { name: /Jump to latest/ })).not.toBeInTheDocument();
  });

  it("exercises steer, message, and tell through the composer with strict binding rules and retires matched optimistic echoes", async () => {
    const sentOps: Array<{ url: string; body: Record<string, unknown> }> = [];
    const fetchMock: typeof fetch = async (input, init) => {
      const url = String(input);
      if (url.includes("/api/op/")) {
        const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
        sentOps.push({ url, body });
        return new Response(JSON.stringify({ ok: true, result: {} }), { status: 200 });
      }
      return new Response(
        JSON.stringify({
          threadId: "thr-worker",
          targetLabel: "ACME-12 Builder",
          role: "builder",
          model: "claude-sonnet-4",
          live: { state: "idle" },
          messages: [
            { id: "hist-1", timestamp: 1765994000000, role: "user", content: "ping" },
          ],
        }),
        { status: 200 },
      );
    };

    const client = new FactoryClient({
      baseUrl: "http://127.0.0.1:4310",
      demo: false,
      allowDemoFallback: false,
      fetchImpl: fetchMock,
      webSocketImpl: MockWebSocket as unknown as typeof WebSocket,
    });

    const task = makeTask({
      key: "ACME-12",
      activeThreadId: "thr-worker",
      orchestratorThreadId: "thr-orch",
    });

    // Strict binding checks (including replaced orchestrator, detached worker, and no-task thread)
    expect(
      resolveComposerRoute(
        makeThread({ id: "thr-worker", role: "builder", status: "idle", taskKey: "ACME-12" }),
        task,
      ),
    ).toBe("steer");
    expect(
      resolveComposerRoute(
        makeThread({ id: "thr-orch", role: "orchestrator", status: "idle", taskKey: "ACME-12" }),
        task,
      ),
    ).toBe("message");
    expect(
      resolveComposerRoute(
        makeThread({ id: "thr-orch-retired", role: "orchestrator", status: "running", taskKey: "ACME-12" }),
        task,
      ),
    ).toBe("tell");
    expect(
      resolveComposerRoute(
        makeThread({ id: "thr-worker-detached", role: "builder", status: "running", taskKey: "ACME-12" }),
        task,
      ),
    ).toBe("tell");
    expect(
      resolveComposerRoute(
        makeThread({ id: "thr-worker", role: "builder", status: "running", taskKey: "ACME-12" }),
        null,
      ),
    ).toBe("tell");

    // 1) Active worker binding -> POST /api/op/steer + optimistic echo retirement
    const { rerender, queryClient } = renderWithProviders(
      <ThreadConsole
        thread={makeThread({ id: "thr-worker", status: "idle" })}
        task={task}
        source="live"
        onOpenTask={() => undefined}
      />,
      client,
    );

    const ws1 = MockWebSocket.instances[0]!;
    act(() => ws1.emitOpen());

    await screen.findByText("ping");
    expect(screen.getByTestId("composer-route-badge")).toHaveTextContent("steer");

    const textarea = screen.getByLabelText("Send message to thread");
    fireEvent.change(textarea, { target: { value: "ping" } });
    fireEvent.keyDown(textarea, { key: "Enter" });

    await waitFor(() => expect(sentOps).toHaveLength(1));
    expect(sentOps[0]).toEqual({
      url: "http://127.0.0.1:4310/api/op/steer",
      body: { key: "ACME-12", thread: "thr-worker", text: "ping" },
    });
    expect(await screen.findByText("Delivered")).toBeInTheDocument();
    expect(screen.getAllByText("ping")).toHaveLength(2);

    // Server acknowledges with srv-new-1 -> echo is permanently retired
    act(() => {
      ws1.emitMessage({
        type: "thread_update",
        threadId: "thr-worker",
        update: {
          appendedMessages: [
            { id: "srv-new-1", timestamp: 1765995000000, role: "user", content: "ping" },
          ],
        },
      });
    });

    await waitFor(() => {
      expect(screen.queryByText("Delivered")).not.toBeInTheDocument();
    });

    // Even if cache later drops srv-new-1, the retired echo NEVER reappears
    act(() => {
      queryClient.setQueryData(
        ["factory", "live", "thread", "thr-worker"],
        {
          source: "live",
          threadId: "thr-worker",
          title: "ACME-12 Builder",
          role: "builder",
          model: "claude-sonnet-4",
          status: "idle",
          live: false,
          entries: [{ id: "m-later", timestamp: "2026-12-17T18:30:00.000Z", kind: "assistant", author: "Agent", content: "Later message" }],
        },
      );
    });
    expect(await screen.findByText("Later message")).toBeInTheDocument();
    expect(screen.queryByText("ping")).not.toBeInTheDocument();

    // 2) Active orchestrator binding -> POST /api/op/message through composer
    rerender(
      <QueryClientProvider client={queryClient}>
        <FactoryClientProvider client={client}>
          <ThemeProvider>
            <ThreadConsole
              thread={makeThread({ id: "thr-orch", role: "orchestrator", status: "idle", taskKey: "ACME-12" })}
              task={task}
              source="live"
              onOpenTask={() => undefined}
            />
          </ThemeProvider>
        </FactoryClientProvider>
      </QueryClientProvider>,
    );

    expect(screen.getByTestId("composer-route-badge")).toHaveTextContent("message");
    fireEvent.change(textarea, { target: { value: "Prioritize tests" } });
    fireEvent.keyDown(textarea, { key: "Enter" });
    await waitFor(() => expect(sentOps).toHaveLength(2));
    expect(sentOps[1]).toEqual({
      url: "http://127.0.0.1:4310/api/op/message",
      body: { key: "ACME-12", thread: "thr-orch", text: "Prioritize tests" },
    });

    // 3) Retired orchestrator (not current binding) -> POST /api/op/tell through composer
    rerender(
      <QueryClientProvider client={queryClient}>
        <FactoryClientProvider client={client}>
          <ThemeProvider>
            <ThreadConsole
              thread={makeThread({ id: "thr-orch-old", role: "orchestrator", status: "idle", taskKey: "ACME-12" })}
              task={task}
              source="live"
              onOpenTask={() => undefined}
            />
          </ThemeProvider>
        </FactoryClientProvider>
      </QueryClientProvider>,
    );

    expect(screen.getByTestId("composer-route-badge")).toHaveTextContent("tell");
    fireEvent.change(textarea, { target: { value: "Archive note" } });
    fireEvent.keyDown(textarea, { key: "Enter" });
    await waitFor(() => expect(sentOps).toHaveLength(3));
    expect(sentOps[2]).toEqual({
      url: "http://127.0.0.1:4310/api/op/tell",
      body: { thread: "thr-orch-old", text: "Archive note" },
    });
  });

  it("sends single-target swap-thread with role/project disambiguation and tracks concurrent pending card decisions independently", async () => {
    const pendingDecides: Record<string, (res: Response) => void> = {};
    const swapBodies: Array<Record<string, unknown>> = [];

    const fetchMock: typeof fetch = async (input, init) => {
      const url = String(input);
      const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};

      if (url.endsWith("/api/bootstrap")) {
        return new Response(
          JSON.stringify({
            version: "2.0.0",
            projects: [{ id: "proj-acme", name: "acme-api", key_prefix: "ACME" }],
            tasks: [
              {
                key: "ACME-12",
                project_id: "proj-acme",
                title: "Backoff worker",
                phase: "building",
                paused: false,
                worker_thread_id: "thr-1",
              },
            ],
            openCards: [
              {
                id: "card-1",
                task_key: "ACME-12",
                title: "Card One",
                summary: "First decision",
                question: "Pick option for card one?",
                holder_kind: "person",
                status: "open",
                threadId: "thr-1",
                options_json: JSON.stringify([{ id: "opt-1", label: "Approve One", suggested: true }]),
              },
              {
                id: "card-2",
                task_key: "ACME-12",
                title: "Card Two",
                summary: "Second decision",
                question: "Pick option for card two?",
                holder_kind: "person",
                status: "open",
                threadId: "thr-1",
                options_json: JSON.stringify([{ id: "opt-2", label: "Approve Two" }]),
              },
            ],
            delegateNotes: [],
            threads: [
              {
                threadId: "thr-1",
                project_id: "proj-acme",
                task_key: "ACME-12",
                targetLabel: "ACME-12 Builder",
                role: "builder",
                model: "claude-sonnet-4",
                state: "waiting",
                tokens: 1000,
              },
            ],
            pipelines: [],
          }),
          { status: 200 },
        );
      }

      if (url.endsWith("/api/threads/thr-1/transcript")) {
        return new Response(
          JSON.stringify({
            threadId: "thr-1",
            targetLabel: "ACME-12 Builder",
            role: "builder",
            model: "claude-sonnet-4",
            live: { state: "waiting" },
            messages: [],
          }),
          { status: 200 },
        );
      }

      if (url.endsWith("/api/op/swap-thread")) {
        swapBodies.push(body);
        if (body.task && body.thread) {
          return new Response(
            JSON.stringify({ ok: false, error: "Specify either task or thread, not both" }),
            { status: 400 },
          );
        }
        const allowedRoles = new Set(["worker", "respondent", "orchestrator", "delegate", "lead"]);
        if (body.role !== undefined && !allowedRoles.has(String(body.role))) {
          return new Response(
            JSON.stringify({ ok: false, error: `Invalid swap-thread role: ${String(body.role)}` }),
            { status: 400 },
          );
        }
        return new Response(JSON.stringify({ ok: true, result: { threadId: body.thread } }), {
          status: 200,
        });
      }

      if (url.endsWith("/api/op/decide")) {
        const cardId = String(body.card ?? "");
        return new Promise<Response>((resolve) => {
          pendingDecides[cardId] = resolve;
        });
      }

      return new Response(JSON.stringify({ ok: true, result: {} }), { status: 200 });
    };

    const client = new FactoryClient({
      baseUrl: "http://127.0.0.1:4310",
      demo: false,
      allowDemoFallback: false,
      fetchImpl: fetchMock,
      webSocketImpl: MockWebSocket as unknown as typeof WebSocket,
    });

    render(<App client={client} />);

    fireEvent.click(await screen.findByText("Card One"));
    await screen.findByRole("complementary", { name: "Thread ACME-12 Builder" });

    // Verify daemon role alias mapping
    expect(toDaemonSwapRole("builder")).toBe("worker");
    expect(toDaemonSwapRole("reviewer")).toBe("respondent");
    expect(toDaemonSwapRole("orchestrator")).toBe("orchestrator");
    expect(toDaemonSwapRole("delegate")).toBe("delegate");
    expect(toDaemonSwapRole("lead")).toBe("lead");
    expect(toDaemonSwapRole("unknown-role")).toBeUndefined();

    // 1. Model swap sends ONLY `thread` (never `task`) plus daemon wire `role: "worker"` and `project`
    fireEvent.keyDown(window, { key: "s" });
    const swapDialog = await screen.findByRole("dialog", { name: "Swap thread model" });
    fireEvent.click(within(swapDialog).getByRole("button", { name: "Gemini 2.5 Pro" }));
    fireEvent.click(within(swapDialog).getByRole("button", { name: "Swap model" }));

    await waitFor(() => expect(swapBodies).toHaveLength(1));
    expect(swapBodies[0]).toEqual({
      thread: "thr-1",
      project: "proj-acme",
      role: "worker",
      provider: "google",
      model: "gemini-2.5-pro",
      reason: "Operator requested model swap",
    });
    expect(swapBodies[0]).not.toHaveProperty("task");

    // 2. Concurrent card decisions: starting Card 2 keeps BOTH cards disabled in Console AND on TodayTab!
    fireEvent.keyDown(window, { key: "c" });
    const cardDialog = await screen.findByRole("dialog", { name: "Answer open card" });
    const note1 = within(cardDialog).getByLabelText("Decision note for Card One");
    const note2 = within(cardDialog).getByLabelText("Decision note for Card Two");

    fireEvent.change(note1, { target: { value: "Note only for card 1" } });
    expect(note2).toHaveValue("");

    const btn1 = within(cardDialog).getByRole("button", { name: "Approve One" });
    const btn2 = within(cardDialog).getByRole("button", { name: "Approve Two" });
    fireEvent.click(btn1);
    expect(btn1).toBeDisabled();
    expect(btn2).not.toBeDisabled();

    // Start Card 2 while Card 1 is still pending -> BOTH remain disabled in dialog AND on TodayTab
    fireEvent.click(btn2);
    expect(btn1).toBeDisabled();
    expect(btn2).toBeDisabled();
    const allApproveOneButtons = screen.getAllByRole("button", { name: "Approve One" });
    const allApproveTwoButtons = screen.getAllByRole("button", { name: "Approve Two" });
    for (const btn of [...allApproveOneButtons, ...allApproveTwoButtons]) {
      expect(btn).toBeDisabled();
    }

    await waitFor(() => {
      expect(pendingDecides["card-1"]).toBeDefined();
      expect(pendingDecides["card-2"]).toBeDefined();
    });

    // Reject Card 1 -> Card 1 re-enables with note preserved, while Card 2 stays disabled!
    await act(async () => {
      pendingDecides["card-1"]?.(
        new Response(JSON.stringify({ ok: false, error: "Card locked" }), { status: 409 }),
      );
    });

    await waitFor(() => {
      expect(btn1).not.toBeDisabled();
    });
    expect(btn2).toBeDisabled();
    expect(screen.getByRole("dialog", { name: "Answer open card" })).toBeInTheDocument();
    expect(note1).toHaveValue("Note only for card 1");

    // Resolve Card 2 -> Card 2 re-enables
    await act(async () => {
      pendingDecides["card-2"]?.(
        new Response(JSON.stringify({ ok: true, result: { cardId: "card-2" } }), { status: 200 }),
      );
    });
    await waitFor(() => {
      expect(btn2).not.toBeDisabled();
    });
  });

  it("toggles zoom mode with z and Escape without firing while typing in composer", async () => {
    const client = new FactoryClient({ demo: true });
    renderWithProviders(
      <ThreadConsole
        thread={makeThread({ id: "thr-acme-12-build", status: "waiting" })}
        task={makeTask({ key: "ACME-12", paused: false })}
        openCards={[makeOpenCard()]}
        source="demo"
        onOpenTask={() => undefined}
      />,
      client,
    );

    const aside = await screen.findByRole("complementary", { name: "Thread ACME-12 Builder" });
    expect(aside).toHaveAttribute("data-zoomed", "false");

    fireEvent.keyDown(window, { key: "z" });
    expect(aside).toHaveAttribute("data-zoomed", "true");
    fireEvent.keyDown(window, { key: "Escape" });
    expect(aside).toHaveAttribute("data-zoomed", "false");

    const textarea = screen.getByLabelText("Send message to thread");
    fireEvent.keyDown(textarea, { key: "z" });
    expect(aside).toHaveAttribute("data-zoomed", "false");
  });
});
