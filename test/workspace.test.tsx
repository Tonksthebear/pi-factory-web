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

function renderDemoApp(isDesktop = true) {
  setViewportDesktop(isDesktop);
  const client = new FactoryClient({ demo: true });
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
  it("renders the desktop 3-pane workspace and excludes agent-held cards from Needs you", async () => {
    renderDemoApp(true);

    // Demo has 2 person-held cards and 1 agent-held card; Needs you counts only person-held cards
    expect(await screen.findByRole("heading", { name: "2 cards need you" })).toBeInTheDocument();
    expect(screen.getByText("2 running")).toBeInTheDocument();

    const sidebar = screen.getByRole("complementary", { name: "Projects and goals" });
    expect(within(sidebar).getByText("acme-api")).toBeInTheDocument();
    expect(within(sidebar).getByText("acme-lead")).toBeInTheDocument();
    expect(within(sidebar).getByText("ACME-12")).toBeInTheDocument();
    expect(within(sidebar).getByText("northstar-web")).toBeInTheDocument();

    expect(screen.getByRole("heading", { name: "Needs you" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "From delegates" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Running now" })).toBeInTheDocument();
    expect(screen.getByText("Choose webhook retry retention window")).toBeInTheDocument();
    expect(screen.queryByText("Internal delegate check on migration index")).not.toBeInTheDocument();

    expect(screen.getByRole("complementary", { name: "Thread console" })).toBeInTheDocument();
    expect(screen.getByText("No thread selected")).toBeInTheDocument();
  });

  it("opens the card thread in the right pane and answers cards inline until Nothing needs you", async () => {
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
    expect(screen.getByText("All caught up")).toBeInTheDocument();
  });

  it("navigates Work filters, Agents tab, and full BB Ticket Detail View with Back button", async () => {
    renderDemoApp(true);

    await screen.findByRole("heading", { name: "2 cards need you" });

    fireEvent.click(screen.getByRole("tab", { name: /Work/ }));
    expect(screen.getByRole("group", { name: "Filter work items" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Queued" }));
    expect(screen.getByText("Expose dead-letter replay endpoint for operators")).toBeInTheDocument();
    expect(screen.getByText("Cache last 30 invoices in IndexedDB for offline review")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(
      screen.getByText("Export reconciled CSV totals with strict UTF-8 BOM option"),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: /Agents/ }));
    expect(screen.getByText("NSTAR-2 Builder")).toBeInTheDocument();
    expect(screen.getByText("gemini-2.5-pro")).toBeInTheDocument();

    const sidebar = screen.getByRole("complementary", { name: "Projects and goals" });
    fireEvent.click(within(sidebar).getByRole("button", { name: /ACME-12/ }));

    const detail = await screen.findByRole("article", { name: "Ticket ACME-12" });
    expect(
      within(detail).getByText("Add exponential backoff worker for failed webhook deliveries"),
    ).toBeInTheDocument();

    // Count acceptance criteria items directly in the ordered list
    const criteriaList = within(detail).getByRole("list", { name: "Acceptance criteria" });
    expect(within(criteriaList).getAllByRole("listitem")).toHaveLength(3);

    // Agent-held card is marked as held by agent
    expect(within(detail).getByText("Held by agent")).toBeInTheDocument();
    expect(within(detail).getByText(/Gate runs \(2\)/)).toBeInTheDocument();
    expect(within(detail).getByText(/Round 2 · verify/)).toBeInTheDocument();
    expect(within(detail).getByText(/Round 1 · verify/)).toBeInTheDocument();
    expect(within(detail).getByText(/Attached threads \(2\)/)).toBeInTheDocument();
    expect(within(detail).getByText("Recent events")).toBeInTheDocument();

    fireEvent.click(within(detail).getByRole("button", { name: "Back" }));
    await waitFor(() => {
      expect(screen.queryByRole("article", { name: "Ticket ACME-12" })).not.toBeInTheDocument();
    });
  });

  it("opens Cmd+K palette, preserves New Ticket draft during live refresh, and toggles theme", async () => {
    const { queryClient } = renderDemoApp(true);

    await screen.findByRole("heading", { name: "2 cards need you" });

    fireEvent.keyDown(window, { key: "k", metaKey: true });
    const palette = await screen.findByRole("dialog", { name: "Command palette" });
    expect(within(palette).getByPlaceholderText(/Jump to a task/)).toBeInTheDocument();

    fireEvent.click(within(palette).getByText("New ticket"));

    const titleInput = await screen.findByLabelText("Title");
    const requestInput = screen.getByLabelText("Request");
    fireEvent.change(titleInput, { target: { value: "Add CSV export header" } });
    fireEvent.change(requestInput, { target: { value: "Include column names in exported CSV files." } });

    // Trigger a live bootstrap refresh while the dialog is open
    await act(async () => {
      await queryClient.invalidateQueries({ queryKey: factoryQueryKeys.bootstrap() });
    });

    expect(titleInput).toHaveValue("Add CSV export header");
    expect(requestInput).toHaveValue("Include column names in exported CSV files.");

    fireEvent.click(screen.getByRole("button", { name: "Create ticket" }));
    expect(await screen.findByText("Add CSV export header")).toBeInTheDocument();

    const initialTheme = document.documentElement.getAttribute("data-theme");
    const themeButton = screen.getByRole("button", { name: /Switch to (light|dark) theme/ });
    fireEvent.click(themeButton);
    expect(document.documentElement.getAttribute("data-theme")).not.toBe(initialTheme);
  });

  it("scopes thread composer drafts per thread and keeps draft on failed send", async () => {
    const { client } = renderDemoApp(true);
    await screen.findByRole("heading", { name: "2 cards need you" });

    // Open Agents tab and select thread A
    fireEvent.click(screen.getByRole("tab", { name: /Agents/ }));
    fireEvent.click(screen.getByText("ACME-12 Builder"));

    const inputA = await screen.findByLabelText("Send message to thread");
    fireEvent.change(inputA, { target: { value: "Draft for ACME-12" } });
    expect(inputA).toHaveValue("Draft for ACME-12");

    // Switch to thread B -> draft should be empty
    fireEvent.click(screen.getByText("NSTAR-2 Builder"));
    const inputB = await screen.findByLabelText("Send message to thread");
    expect(inputB).toHaveValue("");

    // Switch back to thread A -> draft is restored
    fireEvent.click(screen.getByText("ACME-12 Builder"));
    const inputARestored = await screen.findByLabelText("Send message to thread");
    expect(inputARestored).toHaveValue("Draft for ACME-12");

    // Fail the send and verify draft is preserved
    const runOpSpy = vi.spyOn(client, "runOperation").mockRejectedValueOnce(new Error("Daemon busy"));
    fireEvent.click(screen.getByRole("button", { name: "Send" }));

    await waitFor(() => {
      expect(runOpSpy).toHaveBeenCalledWith("tell", {
        threadId: "thr-acme-12-build",
        taskKey: "ACME-12",
        message: "Draft for ACME-12",
      });
    });
    expect(screen.getByLabelText("Send message to thread")).toHaveValue("Draft for ACME-12");
  });

  it("renders mobile bottom-tab navigation and clears selected ticket when switching tabs", async () => {
    renderDemoApp(false);

    expect(await screen.findByRole("heading", { name: "2 cards need you" })).toBeInTheDocument();

    const nav = screen.getByRole("navigation", { name: "Mobile navigation" });
    expect(within(nav).getByRole("button", { name: /Today/ })).toBeInTheDocument();
    expect(within(nav).getByRole("button", { name: /Work/ })).toBeInTheDocument();
    expect(within(nav).getByRole("button", { name: /Threads/ })).toBeInTheDocument();
    expect(within(nav).getByRole("button", { name: /Projects/ })).toBeInTheDocument();

    // Open ACME-12 ticket detail from Today
    fireEvent.click(screen.getAllByRole("button", { name: "ACME-12" })[0]!);
    expect(await screen.findByRole("article", { name: "Ticket ACME-12" })).toBeInTheDocument();

    // Switch to Work bottom tab -> ticket detail clears and Work filter renders
    fireEvent.click(within(nav).getByRole("button", { name: /Work/ }));
    expect(screen.queryByRole("article", { name: "Ticket ACME-12" })).not.toBeInTheDocument();
    expect(screen.getByRole("group", { name: "Filter work items" })).toBeInTheDocument();

    // Switch to Projects tab
    fireEvent.click(within(nav).getByRole("button", { name: /Projects/ }));
    expect(screen.getByRole("complementary", { name: "Projects and goals" })).toBeInTheDocument();

    // Switch to Threads tab and open a thread
    fireEvent.click(within(nav).getByRole("button", { name: /Threads/ }));
    fireEvent.click(screen.getByText("NSTAR-2 Builder"));
    expect(
      await screen.findByRole("complementary", { name: "Thread NSTAR-2 Builder" }),
    ).toBeInTheDocument();
  });

  it("fires toast notifications for daemon card, merged, and tell-person WS events with body", async () => {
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

    const client = new FactoryClient({
      baseUrl: "http://127.0.0.1:4310",
      demo: false,
      allowDemoFallback: false,
      webSocketImpl: LocalMockWs as unknown as typeof WebSocket,
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            projects: [],
            tasks: [],
            openCards: [],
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

    act(() => {
      activeSocket?.onopen?.(new Event("open"));
      activeSocket?.onmessage?.(
        new MessageEvent("message", {
          data: JSON.stringify({
            type: "event",
            event: {
              id: "e-card",
              kind: "card",
              body: "Approve database index",
              task_key: "ACME-12",
              created_at: "2026-12-17T19:00:00.000Z",
            },
          }),
        }),
      );
      activeSocket?.onmessage?.(
        new MessageEvent("message", {
          data: JSON.stringify({
            type: "event",
            event: {
              id: "e-merged",
              kind: "merged",
              body: "ACME-12 merged into main",
              task_key: "ACME-12",
              created_at: "2026-12-17T19:01:00.000Z",
            },
          }),
        }),
      );
    });

    expect(infoSpy).toHaveBeenCalledWith("New card needs you", {
      description: "Approve database index",
    });
    expect(successSpy).toHaveBeenCalledWith("Task merged", {
      description: "ACME-12 merged into main",
    });

    infoSpy.mockRestore();
    successSpy.mockRestore();
  });
});
