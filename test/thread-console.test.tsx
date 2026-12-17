import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  FactoryClient,
  FactoryClientProvider,
  type CardItem,
  type TaskSummary,
  type ThreadSummary,
} from "../src/api";
import { App } from "../src/App";
import { classifyDiffLines, CodeBlock, RichTranscriptText } from "../src/components/CodeBlock";
import { resolveComposerRoute, ThreadConsole } from "../src/components/ThreadConsole";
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

describe("CodeBlock Markdown blocks, Shiki highlighting, and unified diff classification", () => {
  it("highlights backtick and tilde fences, renders Markdown headings/lists/quotes, and adapts to light/dark themes", () => {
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
    ].join("\n");

    function Harness() {
      const { toggleTheme } = useTheme();
      return (
        <div>
          <button type="button" onClick={toggleTheme}>
            Toggle theme
          </button>
          <RichTranscriptText content={markdown} />
          <CodeBlock
            code={[
              "diff --git a/src/counter.ts b/src/counter.ts",
              "--- a/src/counter.ts",
              "+++ b/src/counter.ts",
              "@@ -1,2 +1,2 @@",
              "---count;",
              "+++count;",
            ].join("\n")}
            lang="diff"
          />
        </div>
      );
    }

    const { container } = render(
      <ThemeProvider>
        <Harness />
      </ThemeProvider>,
    );

    // Markdown block structure
    expect(screen.getByRole("heading", { level: 2, name: "Summary" })).toBeInTheDocument();
    expect(container.querySelectorAll("ul li")).toHaveLength(2);
    expect(container.querySelectorAll("ol li")).toHaveLength(1);
    expect(container.querySelector("blockquote")).toHaveTextContent("Quoted note");

    // Shiki tilde fence + unified diff
    const blocks = container.querySelectorAll("[data-shiki-block='true']");
    expect(blocks).toHaveLength(2);
    expect(blocks[0]).toHaveAttribute("data-shiki-lang", "typescript");
    expect(blocks[0]).toHaveAttribute("data-shiki-theme", "github-light");
    expect(blocks[1]).toHaveAttribute("data-diff", "true");

    // Hunk lines starting with +++ or --- are classified as add/remove, NOT meta
    const diffLines = blocks[1]!.querySelectorAll("[data-diff-line]");
    expect(Array.from(diffLines).map((el) => el.getAttribute("data-diff-line"))).toEqual([
      "meta",
      "meta",
      "meta",
      "hunk",
      "remove",
      "add",
    ]);
    expect(classifyDiffLines(["--- a/x.ts", "+++ b/x.ts", "@@ -1 +1 @@", "+++count"])).toEqual([
      "meta",
      "meta",
      "hunk",
      "add",
    ]);

    fireEvent.click(screen.getByRole("button", { name: "Toggle theme" }));
    expect(blocks[0]).toHaveAttribute("data-shiki-theme", "github-dark");
    expect(blocks[1]).toHaveAttribute("data-shiki-theme", "github-dark");
  });
});

describe("ThreadConsole daemon contract, live state, virtualization, and workspace integration", () => {
  it("renders daemon thinking + toolCalls + toolResult linked by toolCallId and streams ThreadLiveState", async () => {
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
                { id: "tc-live", name: "run_command", args: { command: "npm test" } },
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
                    id: "tc-edit-1",
                    name: "edit_file",
                    arguments: { path: "src/retry.ts" },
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

    // Assistant thinking, assistant text, and correlated tool call + result all appear
    const thinkingBtn = await screen.findByRole("button", {
      name: /First I will update the backoff formula/,
    });
    expect(thinkingBtn).toBeInTheDocument();
    expect(screen.getByText("Updating the retry worker.")).toBeInTheDocument();

    const editBtn = screen.getByRole("button", { name: /Edited src\/retry\.ts ✓/ });
    expect(editBtn).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(editBtn);
    expect(container.textContent).toContain("src/retry.ts");
    expect(container.querySelector("[data-shiki-block='true'][data-diff='true']")).not.toBeNull();

    // Live ThreadLiveState: streamingThinking, streamingText, activeTools, and pulse bar
    expect(screen.getByText("Checking backoff cap edge cases...")).toBeInTheDocument();
    expect(screen.getByText("Applying the final patch now.")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Running run_command...");
  });

  it("uses one WS subscription owner in Workspace, handles thread_subscribed before slow HTTP, and never resubscribes on socket open", async () => {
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

    // Open Agents tab and click ACME-12 Builder BEFORE WS socket opens
    fireEvent.click(await screen.findByRole("tab", { name: /Agents/ }));
    fireEvent.click(screen.getByText("ACME-12 Builder"));

    const ws = MockWebSocket.instances[0]!;
    act(() => {
      ws.emitOpen();
    });

    // Exactly ONE subscribe_thread, ZERO spurious unsubscribe_thread on socket open
    expect(ws.sent).toEqual([{ type: "subscribe_thread", threadId: "thr-1" }]);

    // Daemon sends thread_subscribed snapshot followed by thread_update BEFORE slow HTTP resolves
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
            { id: "m-1", timestamp: 1765994400000, role: "assistant", content: "Snapshot message 1" },
          ],
        },
      });
      ws.emitMessage({
        type: "thread_update",
        threadId: "thr-1",
        update: {
          appendedMessages: [
            { id: "m-2", timestamp: 1765994410000, role: "assistant", content: "Live WS message 2" },
          ],
          live: { state: "running" },
        },
      });
    });

    const consoleAside = await screen.findByRole("complementary", { name: "Thread ACME-12 Builder" });
    expect(await within(consoleAside).findByText("Live WS message 2")).toBeInTheDocument();

    // Now the stale HTTP snapshot (taken before m-2) finishes -> MUST NOT clobber m-2!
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
              { id: "m-1", timestamp: 1765994400000, role: "assistant", content: "Snapshot message 1" },
            ],
          }),
          { status: 200 },
        ),
      );
    });

    expect(within(consoleAside).getByText("Live WS message 2")).toBeInTheDocument();

    // Switch to thr-2 -> clean single unsubscribe thr-1 + subscribe thr-2 on the SAME socket
    fireEvent.click(screen.getByText("ACME-12 Reviewer"));
    expect(await screen.findByText("Review ready")).toBeInTheDocument();
    expect(ws.sent).toEqual([
      { type: "subscribe_thread", threadId: "thr-1" },
      { type: "unsubscribe_thread", threadId: "thr-1" },
      { type: "subscribe_thread", threadId: "thr-2" },
    ]);

    // Close thread pane -> clean single unsubscribe thr-2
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

    // Live streaming text grows (row count unchanged) -> scrollTop stays pinned to new scrollHeight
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

    // User scrolls up -> pauses auto-follow and shows Jump to latest
    scrollEl.scrollTop = 200;
    fireEvent.scroll(scrollEl);

    const jumpButton = screen.getByRole("button", { name: /Jump to latest/ });
    expect(jumpButton).toBeInTheDocument();

    // New message arrives while paused -> unread count child displays (1)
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

    // Clicking Jump to latest pins scrollTop to scrollHeight and hides button
    fireEvent.click(jumpButton);
    expect(scrollEl.scrollTop).toBe(4600);
    expect(screen.queryByRole("button", { name: /Jump to latest/ })).not.toBeInTheDocument();
  });

  it("routes by active worker/orchestrator binding and reconciles duplicate optimistic echoes only against new server IDs", async () => {
    const sentOps: Array<{ url: string; body: Record<string, unknown> }> = [];
    const fetchMock: typeof fetch = async (input, init) => {
      const url = String(input);
      if (url.includes("/api/op/")) {
        const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
        sentOps.push({ url, body });
        return new Response(JSON.stringify({ ok: true, result: { threadId: "thr-worker" } }), {
          status: 200,
        });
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

    // Binding-based routing (independent of execution status):
    // 1. Idle worker that owns task.activeThreadId -> steer
    expect(
      resolveComposerRoute(
        makeThread({ id: "thr-worker", role: "builder", status: "idle", taskKey: "ACME-12" }),
        task,
      ),
    ).toBe("steer");
    // 2. Running reviewer -> tell (NOT steer!)
    expect(
      resolveComposerRoute(
        makeThread({ id: "thr-rev", role: "reviewer", status: "running", taskKey: "ACME-12" }),
        task,
      ),
    ).toBe("tell");
    // 3. Orchestrator binding -> message
    expect(
      resolveComposerRoute(
        makeThread({ id: "thr-orch", role: "orchestrator", status: "idle", taskKey: "ACME-12" }),
        task,
      ),
    ).toBe("message");
    // 4. Lead / delegate -> tell (NOT message!)
    expect(
      resolveComposerRoute(
        makeThread({ id: "thr-lead", role: "lead", status: "running", taskKey: "ACME-12" }),
        task,
      ),
    ).toBe("tell");

    renderWithProviders(
      <ThreadConsole
        thread={makeThread({ id: "thr-worker", status: "idle" })}
        task={task}
        source="live"
        onOpenTask={() => undefined}
      />,
      client,
    );

    const ws = MockWebSocket.instances[0]!;
    act(() => ws.emitOpen());

    await screen.findByText("ping");
    expect(screen.getByTestId("composer-route-badge")).toHaveTextContent("steer");

    const textarea = screen.getByLabelText("Send message to thread");

    // Send "ping" again (same text as historical hist-1) -> echo MUST NOT vanish against hist-1
    fireEvent.change(textarea, { target: { value: "ping" } });
    fireEvent.keyDown(textarea, { key: "Enter" });

    await waitFor(() => {
      expect(sentOps).toHaveLength(1);
    });
    expect(sentOps[0]).toEqual({
      url: "http://127.0.0.1:4310/api/op/steer",
      body: { key: "ACME-12", thread: "thr-worker", text: "ping" },
    });

    // Both historical "ping" and newly delivered optimistic "ping" are present
    await waitFor(() => {
      expect(screen.getAllByText("ping")).toHaveLength(2);
    });
    expect(screen.getByText("Delivered")).toBeInTheDocument();

    // Send a second identical "ping" -> now 3 total (1 historical + 2 optimistic)
    fireEvent.change(textarea, { target: { value: "ping" } });
    fireEvent.keyDown(textarea, { key: "Enter" });
    await waitFor(() => {
      expect(screen.getAllByText("ping")).toHaveLength(3);
    });

    // One new server user message arrives -> reconciles ONLY ONE echo (still 3 total, 1 Delivered remaining)
    act(() => {
      ws.emitMessage({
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
      expect(screen.getAllByText("Delivered")).toHaveLength(1);
    });
    expect(screen.getAllByText("ping")).toHaveLength(3);
  });

  it("validates swap-thread single target through daemon client, scopes card notes, disables busy cards, and preserves dialog/note on failure", async () => {
    let failNextDecide = true;
    let resolvePendingDecide: ((res: Response) => void) | null = null;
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
        return new Response(JSON.stringify({ ok: true, result: { threadId: body.thread } }), {
          status: 200,
        });
      }

      if (url.endsWith("/api/op/decide")) {
        if (failNextDecide) {
          return new Promise<Response>((resolve) => {
            resolvePendingDecide = resolve;
          });
        }
        return new Response(JSON.stringify({ ok: true, result: { cardId: body.card } }), {
          status: 200,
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

    // 1. Model swap sends ONLY `thread` (never both `task` and `thread`)
    fireEvent.keyDown(window, { key: "s" });
    const swapDialog = await screen.findByRole("dialog", { name: "Swap thread model" });
    fireEvent.click(within(swapDialog).getByRole("button", { name: "Gemini 2.5 Pro" }));
    fireEvent.click(within(swapDialog).getByRole("button", { name: "Swap model" }));

    await waitFor(() => {
      expect(swapBodies).toHaveLength(1);
    });
    expect(swapBodies[0]).toEqual({
      thread: "thr-1",
      provider: "google",
      model: "gemini-2.5-pro",
      reason: "Operator requested model swap",
    });
    expect(swapBodies[0]).not.toHaveProperty("task");

    // 2. Open inline card dialog with 2 cards: notes are scoped per card
    fireEvent.keyDown(window, { key: "c" });
    const cardDialog = await screen.findByRole("dialog", { name: "Answer open card" });
    const note1 = within(cardDialog).getByLabelText("Decision note for Card One");
    const note2 = within(cardDialog).getByLabelText("Decision note for Card Two");

    fireEvent.change(note1, { target: { value: "Note only for card 1" } });
    expect(note1).toHaveValue("Note only for card 1");
    expect(note2).toHaveValue("");

    // Click Approve One -> Card One options disable while pending, Card Two stays enabled
    const btn1 = within(cardDialog).getByRole("button", { name: "Approve One" });
    const btn2 = within(cardDialog).getByRole("button", { name: "Approve Two" });
    fireEvent.click(btn1);
    expect(btn1).toBeDisabled();
    expect(btn2).not.toBeDisabled();

    await waitFor(() => {
      expect(resolvePendingDecide).not.toBeNull();
    });

    // Daemon refuses Card One -> dialog stays OPEN and Card One's note is PRESERVED!
    await act(async () => {
      resolvePendingDecide?.(
        new Response(JSON.stringify({ ok: false, error: "Card already locked" }), { status: 409 }),
      );
    });

    await waitFor(() => {
      expect(btn1).not.toBeDisabled();
    });
    expect(screen.getByRole("dialog", { name: "Answer open card" })).toBeInTheDocument();
    expect(note1).toHaveValue("Note only for card 1");

    // Retry when daemon accepts -> note clears on success
    failNextDecide = false;
    fireEvent.click(btn1);
    await waitFor(() => {
      expect(note1).toHaveValue("");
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
