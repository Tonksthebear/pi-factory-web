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
import { CodeBlock } from "../src/components/CodeBlock";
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

describe("CodeBlock with Shiki highlighting and unified diffs", () => {
  it("highlights fenced code and unified diffs and adapts to light and dark themes", () => {
    window.localStorage.setItem("pi-factory-theme", "light");

    function Harness() {
      const { toggleTheme } = useTheme();
      return (
        <div>
          <button type="button" onClick={toggleTheme}>
            Toggle theme
          </button>
          <CodeBlock
            code={"const retry = 3;\nexport default retry;"}
            lang="ts"
          />
          <CodeBlock
            code={
              "--- a/src/retry.ts\n+++ b/src/retry.ts\n@@ -1,2 +1,2 @@\n-const max = 5;\n+const max = 15;"
            }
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

    const blocks = container.querySelectorAll("[data-shiki-block='true']");
    expect(blocks).toHaveLength(2);
    expect(blocks[0]).toHaveAttribute("data-shiki-lang", "typescript");
    expect(blocks[0]).toHaveAttribute("data-shiki-theme", "github-light");
    expect(blocks[1]).toHaveAttribute("data-diff", "true");
    expect(blocks[1]).toHaveAttribute("data-shiki-theme", "github-light");
    expect(blocks[1]!.querySelector("[data-diff-line='add']")).toHaveTextContent("+const max = 15;");
    expect(blocks[1]!.querySelector("[data-diff-line='remove']")).toHaveTextContent("-const max = 5;");
    expect(blocks[1]!.querySelector("[data-diff-line='hunk']")).toHaveTextContent("@@ -1,2 +1,2 @@");

    fireEvent.click(screen.getByRole("button", { name: "Toggle theme" }));
    expect(blocks[0]).toHaveAttribute("data-shiki-theme", "github-dark");
    expect(blocks[1]).toHaveAttribute("data-shiki-theme", "github-dark");
  });
});

describe("ThreadConsole live WS streaming, virtualization, cards, and composer", () => {
  it("subscribes over WS, streams live thread updates, pauses auto-follow on scroll up, and cleanly unsubscribes", async () => {
    const fetchMock: typeof fetch = async (input) => {
      const url = String(input);
      if (url.endsWith("/api/threads/thr-1/transcript")) {
        return new Response(
          JSON.stringify({
            threadId: "thr-1",
            targetLabel: "ACME-12 Builder",
            role: "builder",
            model: "claude-sonnet-4",
            live: { state: "running", activeTool: "run_command" },
            messages: Array.from({ length: 40 }, (_, i) => ({
              id: `m-${i}`,
              timestamp: 1765994400000 + i * 1000,
              role: "assistant",
              content: `Message line #${i}`,
            })),
          }),
          { status: 200 },
        );
      }
      if (url.endsWith("/api/threads/thr-2/transcript")) {
        return new Response(
          JSON.stringify({
            threadId: "thr-2",
            targetLabel: "NSTAR-2 Builder",
            role: "builder",
            model: "gemini-2.5-pro",
            live: { state: "idle" },
            messages: [
              { id: "t2-1", timestamp: 1765994400000, role: "assistant", content: "Thread 2 hello" },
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

    const thread1 = makeThread({ id: "thr-1", title: "ACME-12 Builder" });
    const thread2 = makeThread({ id: "thr-2", title: "NSTAR-2 Builder", status: "idle" });

    const { rerender, unmount, queryClient } = renderWithProviders(
      <ThreadConsole thread={thread1} onOpenTask={() => undefined} />,
      client,
    );

    const ws1 = MockWebSocket.instances[0]!;
    act(() => {
      ws1.emitOpen();
    });

    expect(ws1.sent).toContainEqual({ type: "subscribe_thread", threadId: "thr-1" });

    // Virtualization: 40 messages exist, but only a bounded window is rendered in DOM
    await waitFor(() => {
      expect(screen.getByRole("status")).toHaveTextContent("Running run_command...");
    });
    const scrollEl = screen.getByTestId("thread-scroll-container");
    const renderedRows = scrollEl.querySelectorAll("[data-index]");
    expect(renderedRows.length).toBeGreaterThan(0);
    expect(renderedRows.length).toBeLessThan(40);

    // Simulate user scrolling up -> pauses auto-follow and shows "Jump to latest"
    Object.defineProperty(scrollEl, "scrollHeight", { configurable: true, value: 4000 });
    Object.defineProperty(scrollEl, "clientHeight", { configurable: true, value: 600 });
    Object.defineProperty(scrollEl, "scrollTop", { configurable: true, writable: true, value: 200 });
    fireEvent.scroll(scrollEl);

    expect(screen.getByRole("button", { name: /Jump to latest/ })).toBeInTheDocument();

    // Live WS thread_update arrives while paused -> increments unread badge and updates tokens
    act(() => {
      ws1.emitMessage({
        type: "thread_update",
        threadId: "thr-1",
        update: {
          live: { state: "running" },
          usage: { input: 20000, output: 5000, total: 25000 },
          appendedMessages: [
            {
              id: "m-live-41",
              timestamp: 1765995000000,
              role: "assistant",
              content: "Fresh streamed update from WS",
            },
          ],
        },
      });
    });

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /Jump to latest.*\(1\)/ })).toBeInTheDocument();
    });
    expect(screen.getByText("25.0k tok")).toBeInTheDocument();

    // Clicking "Jump to latest" resumes auto-follow and hides the floating button
    fireEvent.click(screen.getByRole("button", { name: /Jump to latest/ }));
    expect(screen.queryByRole("button", { name: /Jump to latest/ })).not.toBeInTheDocument();

    // Switch thread -> unsubscribes from thr-1 and subscribes to thr-2
    rerender(
      <QueryClientProvider client={queryClient}>
        <FactoryClientProvider client={client}>
          <ThemeProvider>
            <ThreadConsole thread={thread2} onOpenTask={() => undefined} />
          </ThemeProvider>
        </FactoryClientProvider>
      </QueryClientProvider>,
    );

    expect(ws1.sent).toContainEqual({ type: "unsubscribe_thread", threadId: "thr-1" });
    const ws2 = MockWebSocket.instances[1]!;
    act(() => {
      ws2.emitOpen();
    });
    expect(ws2.sent).toContainEqual({ type: "subscribe_thread", threadId: "thr-2" });
    expect(await screen.findByText("Thread 2 hello")).toBeInTheDocument();

    // Unmount -> cleanly unsubscribes from thr-2 and closes socket
    unmount();
    expect(ws2.sent).toContainEqual({ type: "unsubscribe_thread", threadId: "thr-2" });
    expect(ws2.closed).toBe(true);
  });

  it("renders collapsible thinking and tool cards with Shiki diff expansion", async () => {
    const client = new FactoryClient({ demo: true });
    const thread = makeThread({
      id: "thr-acme-12-build",
      title: "ACME-12 Builder",
      status: "waiting",
    });

    const { container } = renderWithProviders(
      <ThreadConsole thread={thread} source="demo" onOpenTask={() => undefined} />,
      client,
    );

    // Collapsed triggers show compact summaries
    const thinkingTrigger = await screen.findByRole("button", {
      name: /Designed bounded exponential backoff schedule/,
    });
    const editTrigger = screen.getByRole("button", {
      name: /Edited src\/workers\/webhookBackoff\.ts/,
    });
    const runTrigger = screen.getByRole("button", {
      name: /Ran npm test ✓/,
    });

    expect(thinkingTrigger).toHaveAttribute("aria-expanded", "false");
    expect(editTrigger).toHaveAttribute("aria-expanded", "false");
    expect(runTrigger).toHaveAttribute("aria-expanded", "false");

    // Expand thinking block
    fireEvent.click(thinkingTrigger);
    expect(thinkingTrigger).toHaveAttribute("aria-expanded", "true");
    expect(
      screen.getByText(/Need to cap exponential backoff at 15 minutes/),
    ).toBeInTheDocument();

    // Expand edit_file tool card -> shows formatted args and Shiki highlighted diff
    fireEvent.click(editTrigger);
    expect(editTrigger).toHaveAttribute("aria-expanded", "true");
    const diffBlock = container.querySelector("[data-shiki-block='true'][data-diff='true']");
    expect(diffBlock).not.toBeNull();
    const addedLines = diffBlock!.querySelectorAll("[data-diff-line='add']");
    expect(addedLines).toHaveLength(2);
    expect(addedLines[0]).toHaveTextContent("+ const raw = 60_000 * 2 ** attempt;");
    expect(addedLines[1]).toHaveTextContent("+ return Math.min(raw, MAX_BACKOFF_MS);");

    // Expand run_command tool card -> shows stdout (syntax-tokenized by Shiki)
    fireEvent.click(runTrigger);
    expect(runTrigger).toHaveAttribute("aria-expanded", "true");
    expect(container.textContent).toContain("✓ 6 passed (142ms)");
  });

  it("routes composer messages via steer, message, and tell, and supports Shift+Enter, history recall, and optimistic echo", async () => {
    const sentOps: Array<{ url: string; body: Record<string, unknown> }> = [];
    const fetchMock: typeof fetch = async (input, init) => {
      const url = String(input);
      if (url.includes("/api/op/")) {
        const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
        sentOps.push({ url, body });
        return new Response(JSON.stringify({ ok: true, result: { threadId: "thr-active" } }), {
          status: 200,
        });
      }
      return new Response(
        JSON.stringify({
          threadId: "thr-active",
          targetLabel: "Worker",
          role: "builder",
          model: "claude-sonnet-4",
          live: { state: "running" },
          messages: [],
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

    // Unit verify pure routing logic
    expect(
      resolveComposerRoute(
        makeThread({ id: "t1", role: "builder", status: "running", taskKey: "ACME-12" }),
      ),
    ).toBe("steer");
    expect(
      resolveComposerRoute(
        makeThread({ id: "t2", role: "orchestrator", status: "idle", taskKey: "ACME-12" }),
      ),
    ).toBe("message");
    expect(
      resolveComposerRoute(
        makeThread({ id: "t3", role: "delegate", status: "running", taskKey: undefined }),
      ),
    ).toBe("tell");
    expect(
      resolveComposerRoute(
        makeThread({ id: "t4", role: "reviewer", status: "idle", taskKey: "ACME-12" }),
      ),
    ).toBe("tell");

    // 1) Active worker -> POST /api/op/steer
    const activeWorker = makeThread({
      id: "thr-active",
      role: "builder",
      status: "running",
      taskKey: "ACME-12",
    });

    const { rerender, queryClient } = renderWithProviders(
      <ThreadConsole thread={activeWorker} source="live" onOpenTask={() => undefined} />,
      client,
    );

    const textarea = await screen.findByLabelText("Send message to thread");
    expect(screen.getByTestId("composer-route-badge")).toHaveTextContent("steer");

    // Shift+Enter does NOT send
    fireEvent.change(textarea, { target: { value: "Line 1" } });
    fireEvent.keyDown(textarea, { key: "Enter", shiftKey: true });
    expect(sentOps).toHaveLength(0);

    // Enter sends via steer and renders optimistic echo + Delivered confirmation
    fireEvent.change(textarea, { target: { value: "Line 1\nLine 2" } });
    fireEvent.keyDown(textarea, { key: "Enter", shiftKey: false });

    await waitFor(() => {
      expect(sentOps).toHaveLength(1);
    });
    expect(sentOps[0]).toEqual({
      url: "http://127.0.0.1:4310/api/op/steer",
      body: { key: "ACME-12", thread: "thr-active", text: "Line 1\nLine 2" },
    });
    expect(await screen.findByText("Delivered")).toBeInTheDocument();
    expect(textarea).toHaveValue("");

    // ArrowUp recalls sent history when empty; ArrowDown clears back to empty
    fireEvent.keyDown(textarea, { key: "ArrowUp" });
    expect(textarea).toHaveValue("Line 1\nLine 2");
    fireEvent.keyDown(textarea, { key: "ArrowDown" });
    expect(textarea).toHaveValue("");

    // 2) Orchestrator -> POST /api/op/message
    const orchestrator = makeThread({
      id: "thr-orch",
      role: "orchestrator",
      status: "idle",
      taskKey: "ACME-12",
    });
    rerender(
      <QueryClientProvider client={queryClient}>
        <FactoryClientProvider client={client}>
          <ThemeProvider>
            <ThreadConsole thread={orchestrator} source="live" onOpenTask={() => undefined} />
          </ThemeProvider>
        </FactoryClientProvider>
      </QueryClientProvider>,
    );

    expect(screen.getByTestId("composer-route-badge")).toHaveTextContent("message");
    fireEvent.change(textarea, { target: { value: "Prioritize tests" } });
    fireEvent.keyDown(textarea, { key: "Enter" });
    await waitFor(() => {
      expect(sentOps).toHaveLength(2);
    });
    expect(sentOps[1]).toEqual({
      url: "http://127.0.0.1:4310/api/op/message",
      body: { key: "ACME-12", thread: "thr-orch", text: "Prioritize tests" },
    });

    // 3) Delegate / other thread -> POST /api/op/tell
    const delegateThread = makeThread({
      id: "thr-del",
      role: "delegate",
      status: "idle",
      taskKey: undefined,
    });
    rerender(
      <QueryClientProvider client={queryClient}>
        <FactoryClientProvider client={client}>
          <ThemeProvider>
            <ThreadConsole thread={delegateThread} source="live" onOpenTask={() => undefined} />
          </ThemeProvider>
        </FactoryClientProvider>
      </QueryClientProvider>,
    );

    expect(screen.getByTestId("composer-route-badge")).toHaveTextContent("tell");
    fireEvent.change(textarea, { target: { value: "Status check" } });
    fireEvent.keyDown(textarea, { key: "Enter" });
    await waitFor(() => {
      expect(sentOps).toHaveLength(3);
    });
    expect(sentOps[2]).toEqual({
      url: "http://127.0.0.1:4310/api/op/tell",
      body: { thread: "thr-del", text: "Status check" },
    });
  });

  it("supports zoom toggle (z/Escape), inline open-card answer dialog (c), model swap (s), and pause/resume (p)", async () => {
    const client = new FactoryClient({ demo: true });
    const onDecideCard = vi.fn(async () => undefined);
    const onTogglePause = vi.fn(async () => undefined);
    const onSwapModel = vi.fn(async () => undefined);

    const thread = makeThread({ id: "thr-acme-12-build", status: "waiting" });
    const task = makeTask({ key: "ACME-12", paused: false });
    const card = makeOpenCard();

    renderWithProviders(
      <ThreadConsole
        thread={thread}
        task={task}
        openCards={[card]}
        source="demo"
        onOpenTask={() => undefined}
        onDecideCard={onDecideCard}
        onTogglePause={onTogglePause}
        onSwapModel={onSwapModel}
      />,
      client,
    );

    const aside = await screen.findByRole("complementary", { name: "Thread ACME-12 Builder" });
    expect(aside).toHaveAttribute("data-zoomed", "false");

    // Keyboard 'z' toggles zoom on; Escape exits zoom
    fireEvent.keyDown(window, { key: "z" });
    expect(aside).toHaveAttribute("data-zoomed", "true");
    fireEvent.keyDown(window, { key: "Escape" });
    expect(aside).toHaveAttribute("data-zoomed", "false");

    // Typing 'z' inside textarea does NOT toggle zoom
    const textarea = screen.getByLabelText("Send message to thread");
    fireEvent.keyDown(textarea, { key: "z" });
    expect(aside).toHaveAttribute("data-zoomed", "false");

    // Keyboard 'p' triggers pause/resume
    fireEvent.keyDown(window, { key: "p" });
    expect(onTogglePause).toHaveBeenCalledWith("ACME-12", false);

    // Keyboard 'c' opens inline open-card dialog and submits decision
    fireEvent.keyDown(window, { key: "c" });
    const cardDialog = await screen.findByRole("dialog", { name: "Answer open card" });
    fireEvent.change(within(cardDialog).getByLabelText("Decision note"), {
      target: { value: "Approved for prod" },
    });
    fireEvent.click(within(cardDialog).getByRole("button", { name: "24 hours" }));
    await waitFor(() => {
      expect(onDecideCard).toHaveBeenCalledWith(card, "24h", "Approved for prod");
    });

    // Keyboard 's' opens model swap dialog and submits swap-thread payload
    fireEvent.keyDown(window, { key: "s" });
    const swapDialog = await screen.findByRole("dialog", { name: "Swap thread model" });
    fireEvent.click(within(swapDialog).getByRole("button", { name: "Gemini 2.5 Pro" }));
    fireEvent.click(within(swapDialog).getByRole("button", { name: "Swap model" }));
    await waitFor(() => {
      expect(onSwapModel).toHaveBeenCalledWith(
        expect.objectContaining({
          taskKey: "ACME-12",
          threadId: "thr-acme-12-build",
          provider: "google",
          model: "gemini-2.5-pro",
        }),
        "demo",
      );
    });
  });
});
