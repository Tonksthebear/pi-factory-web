import { QueryClient } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { toast } from "sonner";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FactoryClient, factoryQueryKeys } from "../src/api";
import { App } from "../src/App";

function setViewportDesktop(isDesktop: boolean) {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: (query: string) => ({
      matches: query.includes("min-width: 768px") ? isDesktop : false,
      media: query,
      onchange: null,
      addListener: () => undefined,
      removeListener: () => undefined,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      dispatchEvent: () => false,
    }),
  });
}

function renderDemoApp(isDesktop = true, demoPreset: "default" | "heavy" = "default") {
  setViewportDesktop(isDesktop);
  const client = new FactoryClient({ demo: true, demoPreset });
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false, refetchOnWindowFocus: false },
    },
  });
  return {
    client,
    queryClient,
    ...render(<App client={client} queryClient={queryClient} />),
  };
}

afterEach(() => {
  setViewportDesktop(true);
  window.localStorage.clear();
  document.documentElement.removeAttribute("data-theme");
});

describe("pi-factory workspace UI", () => {
  it("renders desktop 3-pane workspace with Home button, active-only sidebar, and single New task button", async () => {
    renderDemoApp(true, "heavy");

    expect(await screen.findByRole("heading", { name: "2 cards need you" })).toBeInTheDocument();
    expect(screen.getByText("3 running")).toBeInTheDocument();

    // Single unified + New task button, no New ticket button
    expect(screen.getByRole("button", { name: "New task" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /New ticket/i })).not.toBeInTheDocument();

    const sidebar = screen.getByRole("complementary", { name: "Projects and goals" });
    expect(within(sidebar).getByRole("button", { name: /Home/ })).toBeInTheDocument();
    expect(within(sidebar).getByText("acme-api")).toBeInTheDocument();
    expect(within(sidebar).getByText("acme-lead")).toBeInTheDocument();
    expect(within(sidebar).getByText("ACME-12")).toBeInTheDocument();
    expect(within(sidebar).getByText("ACME-14")).toBeInTheDocument();
    expect(within(sidebar).getByText("northstar-web")).toBeInTheDocument();

    // Completed (done/cancelled) tasks and fully-completed goals are excluded from the sidebar
    expect(within(sidebar).queryByText("ACME-11")).not.toBeInTheDocument();
    expect(within(sidebar).queryByText("LDG-5")).not.toBeInTheDocument();
    expect(within(sidebar).queryByText("LDG-6")).not.toBeInTheDocument();
    expect(within(sidebar).queryByText("LDG-7")).not.toBeInTheDocument();

    expect(screen.getByRole("heading", { name: "Needs you" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "From delegates" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Running now" })).toBeInTheDocument();
    expect(screen.getByText("Choose webhook retry retention window")).toBeInTheDocument();
    expect(screen.queryByText("Internal delegate check on migration index")).not.toBeInTheDocument();

    expect(screen.getByRole("complementary", { name: "Thread console" })).toBeInTheDocument();
    expect(screen.getByText("No thread selected")).toBeInTheDocument();
  });

  it("hides empty Needs you section once all cards are answered and hides From delegates when empty", async () => {
    renderDemoApp(true);

    const cardTitle = await screen.findByText("Choose webhook retry retention window");
    fireEvent.click(cardTitle);

    expect(
      await screen.findByRole("complementary", { name: "Thread ACME-12 Builder" }),
    ).toBeInTheDocument();
    expect(
      await screen.findByText(/I added the bounded exponential backoff schedule/),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Retry for 24 hours (Recommended)" }));
    expect(await screen.findByRole("heading", { name: "1 card needs you" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Compact single-page table" }));
    expect(await screen.findByRole("heading", { name: "Nothing needs you" })).toBeInTheDocument();
    // Empty Needs you section is hidden once 0 cards remain
    expect(screen.queryByRole("heading", { name: "Needs you" })).not.toBeInTheDocument();

    // Filter to ledger-cli which has 0 delegate notes -> From delegates is completely hidden
    const sidebar = screen.getByRole("complementary", { name: "Projects and goals" });
    fireEvent.click(within(sidebar).getByRole("button", { name: /ledger-cli/ }));
    expect(screen.queryByRole("heading", { name: "From delegates" })).not.toBeInTheDocument();

    // Clicking Home returns to cross-project Factory overview
    fireEvent.click(within(sidebar).getByRole("button", { name: /Home/ }));
    expect(screen.getByRole("heading", { name: "From delegates" })).toBeInTheDocument();
  });

  it("opens dedicated Task Dashboard with pipeline stepper, top Agents bar, top tabs, and Home navigation", async () => {
    renderDemoApp(true);

    await screen.findByRole("heading", { name: "2 cards need you" });

    const sidebar = screen.getByRole("complementary", { name: "Projects and goals" });
    fireEvent.click(within(sidebar).getByRole("button", { name: /ACME-12/ }));

    const dashboard = await screen.findByRole("article", { name: "Task ACME-12" });
    expect(
      within(dashboard).getByText("Add exponential backoff worker for failed webhook deliveries"),
    ).toBeInTheDocument();

    // Breadcrumb
    const breadcrumb = within(dashboard).getByRole("navigation", { name: "Breadcrumb" });
    expect(within(breadcrumb).getByRole("button", { name: "Home" })).toBeInTheDocument();
    expect(within(breadcrumb).getByRole("button", { name: "acme-api" })).toBeInTheDocument();

    // Pipeline stage stepper
    const stepper = within(dashboard).getByRole("list", { name: "Pipeline stages" });
    expect(within(stepper).getByText("Shaping")).toBeInTheDocument();
    expect(within(stepper).getByText("Build")).toBeInTheDocument();
    expect(within(stepper).getByText("Checks")).toBeInTheDocument();
    expect(within(stepper).getByText("Review")).toBeInTheDocument();
    expect(within(stepper).getByText("Merge")).toBeInTheDocument();

    // Top Agents strip: Orchestrator, Builder, Reviewer with Talk vs Read-only affordance
    const agentsBar = within(dashboard).getByRole("region", { name: "Task agents" });
    expect(within(agentsBar).getByText("Orchestrator")).toBeInTheDocument();
    expect(within(agentsBar).getByText("Builder")).toBeInTheDocument();
    expect(within(agentsBar).getByText("Reviewer")).toBeInTheDocument();
    expect(within(agentsBar).getAllByText("Talk").length).toBeGreaterThanOrEqual(2);
    expect(within(agentsBar).getByText("Read-only")).toBeInTheDocument();

    // Clicking an agent pill immediately opens its Thread Console
    fireEvent.click(within(agentsBar).getByRole("button", { name: /Orchestrator/ }));
    expect(
      await screen.findByRole("complementary", { name: "Thread ACME-12 Orchestrator" }),
    ).toBeInTheDocument();

    // Overview tab (default): open cards + acceptance criteria
    const criteriaList = within(dashboard).getByRole("list", { name: "Acceptance criteria" });
    expect(within(criteriaList).getAllByRole("listitem")).toHaveLength(3);
    expect(within(dashboard).getByText("Held by agent")).toBeInTheDocument();

    // Checks & Reviews tab
    fireEvent.click(within(dashboard).getByRole("tab", { name: /Checks & Reviews/ }));
    expect(within(dashboard).getByText(/Round 2 · verify/)).toBeInTheDocument();
    expect(within(dashboard).getByText(/Round 1 · verify/)).toBeInTheDocument();

    // Related Tasks tab with visual map + one-click navigation
    fireEvent.click(within(dashboard).getByRole("tab", { name: /Related Tasks/ }));
    const relatedGraph = within(dashboard).getByLabelText("Related tasks graph");
    expect(within(relatedGraph).getByText("ACME-10")).toBeInTheDocument();
    expect(within(relatedGraph).getAllByText("ACME-11").length).toBeGreaterThanOrEqual(1);
    expect(within(relatedGraph).getAllByText("ACME-13").length).toBeGreaterThanOrEqual(1);

    // Activity tab
    fireEvent.click(within(dashboard).getByRole("tab", { name: /Activity/ }));
    expect(within(dashboard).getByText("Activity timeline")).toBeInTheDocument();

    // Home breadcrumb returns to overview
    fireEvent.click(within(breadcrumb).getByRole("button", { name: "Home" }));
    await waitFor(() => {
      expect(screen.queryByRole("article", { name: "Task ACME-12" })).not.toBeInTheDocument();
    });
  });

  it("navigates Work filters and toggles between List and Goal/Dependency Graph views", async () => {
    renderDemoApp(true);
    await screen.findByRole("heading", { name: "2 cards need you" });

    fireEvent.click(screen.getByRole("tab", { name: /Work/ }));
    expect(screen.getByRole("group", { name: "Filter work items" })).toBeInTheDocument();

    // Completed tasks are browsable in Work -> Done
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(
      screen.getByText("Export reconciled CSV totals with strict UTF-8 BOM option"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Persist signed webhook payloads with idempotency keys"),
    ).toBeInTheDocument();

    // Switch to All + Graph view
    fireEvent.click(screen.getByRole("button", { name: "All" }));
    const viewGroup = screen.getByRole("group", { name: "Work view mode" });
    fireEvent.click(within(viewGroup).getByRole("button", { name: "Graph" }));

    const graph = screen.getByLabelText("Goal and dependency graph");
    expect(within(graph).getByText("ACME-10")).toBeInTheDocument();
    expect(within(graph).getByText("depends on ACME-11")).toBeInTheDocument();
    expect(within(graph).getByText("unblocks ACME-13")).toBeInTheDocument();

    // Clicking a node in the graph opens its Task Dashboard
    fireEvent.click(
      within(graph).getByRole("button", {
        name: /ACME-12.*Add exponential backoff worker/i,
      }),
    );
    expect(await screen.findByRole("article", { name: "Task ACME-12" })).toBeInTheDocument();
  });

  it("supports unified New task free-text shaping, Structured skip-shaping disclosure, Cmd+K, and theme toggle", async () => {
    const { client, queryClient } = renderDemoApp(true);
    const runOpSpy = vi.spyOn(client, "runOperation");

    await screen.findByRole("heading", { name: "2 cards need you" });

    // Cmd+K palette has New task and no New ticket
    fireEvent.keyDown(window, { key: "k", metaKey: true });
    const palette = await screen.findByRole("dialog", { name: "Command palette" });
    expect(within(palette).queryByText("New ticket")).not.toBeInTheDocument();
    fireEvent.click(within(palette).getByText("New task"));

    // Default free-text request submits via create-ticket and preserves draft across refetches
    const requestInput = await screen.findByLabelText(/What should Factory build or fix/);
    fireEvent.change(requestInput, {
      target: { value: "Add CSV export headers to reconciled ledger downloads" },
    });

    await act(async () => {
      await queryClient.invalidateQueries({ queryKey: factoryQueryKeys.bootstrap("demo") });
    });
    expect(requestInput).toHaveValue("Add CSV export headers to reconciled ledger downloads");

    fireEvent.click(screen.getByRole("button", { name: "Create task" }));
    expect(
      await screen.findByRole("heading", {
        name: "Add CSV export headers to reconciled ledger downloads",
      }),
    ).toBeInTheDocument();
    expect(runOpSpy).toHaveBeenCalledWith(
      "create-ticket",
      expect.objectContaining({
        request: "Add CSV export headers to reconciled ledger downloads",
      }),
      "demo",
    );

    // Open New task again and toggle Structured (skip shaping) -> submits via create-task with proof & start: false
    fireEvent.click(screen.getByRole("button", { name: "New task" }));
    const dialog = await screen.findByRole("dialog");
    const toggle = within(dialog).getByRole("button", { name: "Structured (skip shaping)" });
    fireEvent.click(toggle);

    fireEvent.change(within(dialog).getByLabelText("Title"), { target: { value: "Add retry jitter cap" } });
    fireEvent.change(within(dialog).getByLabelText("Brief"), { target: { value: "Cap jitter to 30 seconds." } });
    fireEvent.change(within(dialog).getByLabelText(/Acceptance criteria/), {
      target: { value: "1. Jitter never exceeds 30s\n2. Unit test verifies upper bound" },
    });
    fireEvent.click(within(dialog).getByLabelText(/Save as draft/));
    fireEvent.click(within(dialog).getByRole("button", { name: "Save draft" }));

    expect(await screen.findByRole("heading", { name: "Add retry jitter cap" })).toBeInTheDocument();
    expect(runOpSpy).toHaveBeenCalledWith(
      "create-task",
      expect.objectContaining({
        title: "Add retry jitter cap",
        brief: "Cap jitter to 30 seconds.",
        proof: ["Jitter never exceeds 30s", "Unit test verifies upper bound"],
        start: false,
      }),
      "demo",
    );

    const initialTheme = document.documentElement.getAttribute("data-theme");
    const themeButton = screen.getByRole("button", { name: /Switch to (light|dark) theme/ });
    fireEvent.click(themeButton);
    expect(document.documentElement.getAttribute("data-theme")).not.toBe(initialTheme);
  });

  it("scopes drafts and pending sends per thread and keeps draft on failed send", async () => {
    const { client } = renderDemoApp(true);
    await screen.findByRole("heading", { name: "2 cards need you" });

    fireEvent.click(screen.getByRole("tab", { name: /Agents/ }));
    fireEvent.click(screen.getByText("ACME-12 Builder"));

    const inputA = await screen.findByLabelText("Send message to thread");
    fireEvent.change(inputA, { target: { value: "Draft for ACME-12" } });
    expect(inputA).toHaveValue("Draft for ACME-12");

    let rejectA: ((err: Error) => void) | null = null;
    const runOpSpy = vi.spyOn(client, "runOperation").mockImplementationOnce(
      () =>
        new Promise((_, reject) => {
          rejectA = reject;
        }),
    );

    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(screen.getByRole("button", { name: "Send" })).toBeDisabled();

    fireEvent.click(screen.getByText("NSTAR-2 Builder"));
    const inputB = await screen.findByLabelText("Send message to thread");
    expect(inputB).toHaveValue("");
    fireEvent.change(inputB, { target: { value: "Hello B" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));

    fireEvent.click(screen.getByText("ACME-12 Builder"));
    expect(screen.getByLabelText("Send message to thread")).toHaveValue("Draft for ACME-12");
    expect(screen.getByRole("button", { name: "Send" })).toBeDisabled();

    await act(async () => {
      rejectA?.(new Error("Daemon busy"));
    });

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Send" })).not.toBeDisabled();
    });
    expect(screen.getByLabelText("Send message to thread")).toHaveValue("Draft for ACME-12");
    expect(runOpSpy).toHaveBeenCalledWith(
      "steer",
      { taskKey: "ACME-12", threadId: "thr-acme-12-build", text: "Draft for ACME-12" },
      "demo",
    );
  });

  it("renders mobile bottom-tab navigation and clears selected task when switching tabs", async () => {
    renderDemoApp(false);

    expect(await screen.findByRole("heading", { name: "2 cards need you" })).toBeInTheDocument();

    const nav = screen.getByRole("navigation", { name: "Mobile navigation" });
    expect(within(nav).getByRole("button", { name: /Today/ })).toBeInTheDocument();
    expect(within(nav).getByRole("button", { name: /Work/ })).toBeInTheDocument();
    expect(within(nav).getByRole("button", { name: /Threads/ })).toBeInTheDocument();
    expect(within(nav).getByRole("button", { name: /Projects/ })).toBeInTheDocument();

    fireEvent.click(screen.getAllByRole("button", { name: "ACME-12" })[0]!);
    expect(await screen.findByRole("article", { name: "Task ACME-12" })).toBeInTheDocument();

    fireEvent.click(within(nav).getByRole("button", { name: /Work/ }));
    expect(screen.queryByRole("article", { name: "Task ACME-12" })).not.toBeInTheDocument();
    expect(screen.getByRole("group", { name: "Filter work items" })).toBeInTheDocument();

    fireEvent.click(within(nav).getByRole("button", { name: /Projects/ }));
    expect(screen.getByRole("complementary", { name: "Projects and goals" })).toBeInTheDocument();

    fireEvent.click(within(nav).getByRole("button", { name: /Threads/ }));
    fireEvent.click(screen.getByText("NSTAR-2 Builder"));
    expect(
      await screen.findByRole("complementary", { name: "Thread NSTAR-2 Builder" }),
    ).toBeInTheDocument();
  });

  it("notifies only for new person-held cards after refresh and fires merged WS event toasts", async () => {
    setViewportDesktop(true);
    let activeSocket: {
      onopen: ((ev: Event) => void) | null;
      onmessage: ((ev: MessageEvent) => void) | null;
      onerror: ((ev: Event) => void) | null;
      onclose: ((ev: CloseEvent) => void) | null;
      send: (d: string) => void;
      close: () => void;
    } | null = null;

    class LocalMockWs {
      onopen: ((ev: Event) => void) | null = null;
      onmessage: ((ev: MessageEvent) => void) | null = null;
      onerror: ((ev: Event) => void) | null = null;
      onclose: ((ev: CloseEvent) => void) | null = null;
      send() {}
      close() {}
      constructor() {
        activeSocket = this;
      }
    }

    const openCards: Array<Record<string, unknown>> = [];

    const client = new FactoryClient({
      baseUrl: "http://127.0.0.1:4310",
      demo: false,
      allowDemoFallback: false,
      webSocketImpl: LocalMockWs as unknown as typeof WebSocket,
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            projects: [{ id: "proj-acme", name: "acme-api", key_prefix: "ACME" }],
            tasks: [
              {
                key: "ACME-12",
                project_id: "proj-acme",
                title: "Backoff",
                phase: "building",
                paused: false,
              },
            ],
            openCards,
            delegateNotes: [],
            threads: [],
            pipelines: [],
            version: "2.0.0",
          }),
          { status: 200 },
        ),
    });

    const infoSpy = vi.spyOn(toast, "info");
    const successSpy = vi.spyOn(toast, "success");

    render(<App client={client} />);
    await screen.findByRole("heading", { name: "Nothing needs you" });

    openCards.push({
      id: "card-agent-1",
      task_key: "ACME-12",
      title: "Agent internal check",
      summary: "Held by agent",
      question: "Check index",
      holder_kind: "agent",
      status: "open",
      options_json: "[]",
    });

    act(() => {
      activeSocket?.onopen?.(new Event("open"));
      activeSocket?.onmessage?.(
        new MessageEvent("message", {
          data: JSON.stringify({
            type: "event",
            event: { id: "e-1", kind: "card", body: "Agent card", task_key: "ACME-12" },
          }),
        }),
      );
    });

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Nothing needs you" })).toBeInTheDocument();
    });
    expect(infoSpy).not.toHaveBeenCalled();

    openCards.push({
      id: "card-person-1",
      task_key: "ACME-12",
      title: "Approve database index",
      summary: "Needs human approval",
      question: "Approve index?",
      holder_kind: "person",
      status: "open",
      options_json: JSON.stringify([{ id: "yes", label: "Yes" }]),
    });

    act(() => {
      activeSocket?.onmessage?.(
        new MessageEvent("message", {
          data: JSON.stringify({
            type: "event",
            event: { id: "e-2", kind: "card", body: "Approve database index", task_key: "ACME-12" },
          }),
        }),
      );
      activeSocket?.onmessage?.(
        new MessageEvent("message", {
          data: JSON.stringify({
            type: "event",
            event: {
              id: "e-3",
              kind: "merged",
              body: "ACME-12 merged into main",
              task_key: "ACME-12",
            },
          }),
        }),
      );
    });

    await waitFor(() => {
      expect(infoSpy).toHaveBeenCalledWith("New card needs you", {
        description: "Approve database index",
      });
    });
    expect(successSpy).toHaveBeenCalledWith("Task merged", {
      description: "ACME-12 merged into main",
    });

    infoSpy.mockRestore();
    successSpy.mockRestore();
  });
});
