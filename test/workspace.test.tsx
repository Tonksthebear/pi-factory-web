import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { FactoryClient } from "../src/api";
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
  return {
    client,
    ...render(<App client={client} />),
  };
}

afterEach(() => {
  setViewportDesktop(true);
  window.localStorage.clear();
  document.documentElement.removeAttribute("data-theme");
});

describe("pi-factory workspace UI", () => {
  it("renders the desktop 3-pane workspace with sidebar, Today tab, and right thread slot", async () => {
    renderDemoApp(true);

    expect(await screen.findByRole("heading", { name: "2 cards need you" })).toBeInTheDocument();
    expect(screen.getByText("2 running")).toBeInTheDocument();

    // Left sidebar shows projects, delegates, and nested goal child chips
    const sidebar = screen.getByRole("complementary", { name: "Projects and goals" });
    expect(within(sidebar).getByText("acme-api")).toBeInTheDocument();
    expect(within(sidebar).getByText("acme-lead")).toBeInTheDocument();
    expect(within(sidebar).getByText("ACME-12")).toBeInTheDocument();
    expect(within(sidebar).getByText("northstar-web")).toBeInTheDocument();

    // Today tab sections
    expect(screen.getByRole("heading", { name: "Needs you" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "From delegates" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Running now" })).toBeInTheDocument();
    expect(screen.getByText("Choose webhook retry retention window")).toBeInTheDocument();

    // Right thread console empty state
    expect(screen.getByRole("complementary", { name: "Thread console" })).toBeInTheDocument();
    expect(screen.getByText("No thread selected")).toBeInTheDocument();
  });

  it("opens the card thread in the right pane and answers cards inline until Nothing needs you", async () => {
    renderDemoApp(true);

    const cardTitle = await screen.findByText("Choose webhook retry retention window");
    fireEvent.click(cardTitle);

    // Right pane shows the thread header and transcript
    expect(
      await screen.findByRole("complementary", { name: "Thread ACME-12 Builder" }),
    ).toBeInTheDocument();
    expect(
      await screen.findByText(/I added the bounded exponential backoff schedule/),
    ).toBeInTheDocument();

    // Answer first card inline
    fireEvent.click(screen.getByRole("button", { name: "Retry for 24 hours (Recommended)" }));
    expect(await screen.findByRole("heading", { name: "1 card needs you" })).toBeInTheDocument();

    // Answer second card inline
    fireEvent.click(screen.getByRole("button", { name: "Compact single-page table" }));
    expect(await screen.findByRole("heading", { name: "Nothing needs you" })).toBeInTheDocument();
    expect(screen.getByText("All caught up")).toBeInTheDocument();
  });

  it("navigates Work filters, Agents tab, and full BB Ticket Detail View with Back button", async () => {
    renderDemoApp(true);

    await screen.findByRole("heading", { name: "2 cards need you" });

    // Switch to Work tab
    fireEvent.click(screen.getByRole("tab", { name: /Work/ }));
    expect(screen.getByRole("group", { name: "Filter work items" })).toBeInTheDocument();

    // Filter to Queued shows ACME-13 and paused NSTAR-3
    fireEvent.click(screen.getByRole("button", { name: "Queued" }));
    expect(screen.getByText("Expose dead-letter replay endpoint for operators")).toBeInTheDocument();
    expect(screen.getByText("Cache last 30 invoices in IndexedDB for offline review")).toBeInTheDocument();

    // Filter to Done shows LDG-7
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(
      screen.getByText("Export reconciled CSV totals with strict UTF-8 BOM option"),
    ).toBeInTheDocument();

    // Switch to Agents tab
    fireEvent.click(screen.getByRole("tab", { name: /Agents/ }));
    expect(screen.getByText("NSTAR-2 Builder")).toBeInTheDocument();
    expect(screen.getByText("gemini-2.5-pro")).toBeInTheDocument();

    // Click a task chip in the sidebar to open Ticket Detail View
    const sidebar = screen.getByRole("complementary", { name: "Projects and goals" });
    fireEvent.click(within(sidebar).getByRole("button", { name: /ACME-12/ }));

    const detail = await screen.findByRole("article", { name: "Ticket ACME-12" });
    expect(
      within(detail).getByText("Add exponential backoff worker for failed webhook deliveries"),
    ).toBeInTheDocument();
    expect(within(detail).getByText(/Acceptance criteria \(3\)/)).toBeInTheDocument();
    expect(within(detail).getByText(/Gate runs \(2\)/)).toBeInTheDocument();
    expect(within(detail).getByText(/Round 2 · verify/)).toBeInTheDocument();
    expect(within(detail).getByText(/Round 1 · verify/)).toBeInTheDocument();
    expect(within(detail).getByText(/Attached threads \(2\)/)).toBeInTheDocument();
    expect(within(detail).getByText("Recent events")).toBeInTheDocument();

    // Return via Back button
    fireEvent.click(within(detail).getByRole("button", { name: "Back" }));
    await waitFor(() => {
      expect(screen.queryByRole("article", { name: "Ticket ACME-12" })).not.toBeInTheDocument();
    });
  });

  it("opens Cmd+K command palette, creates a new ticket via modal, and toggles theme", async () => {
    renderDemoApp(true);

    await screen.findByRole("heading", { name: "2 cards need you" });

    // Open Cmd+K palette via keyboard shortcut
    fireEvent.keyDown(window, { key: "k", metaKey: true });
    const palette = await screen.findByRole("dialog", { name: "Command palette" });
    expect(within(palette).getByPlaceholderText(/Jump to a task/)).toBeInTheDocument();

    // Jump to New ticket from palette
    fireEvent.click(within(palette).getByText("New ticket"));

    // Fill New ticket modal
    const titleInput = await screen.findByLabelText("Title");
    const requestInput = screen.getByLabelText("Request");
    fireEvent.change(titleInput, { target: { value: "Add CSV export header" } });
    fireEvent.change(requestInput, { target: { value: "Include column names in exported CSV files." } });
    fireEvent.click(screen.getByRole("button", { name: "Create ticket" }));

    // Newly created ticket detail opens
    expect(await screen.findByText("Add CSV export header")).toBeInTheDocument();

    // Toggle theme
    const initialTheme = document.documentElement.getAttribute("data-theme");
    const themeButton = screen.getByRole("button", { name: /Switch to (light|dark) theme/ });
    fireEvent.click(themeButton);
    expect(document.documentElement.getAttribute("data-theme")).not.toBe(initialTheme);
  });

  it("renders responsive mobile bottom-tab navigation below 768px", async () => {
    renderDemoApp(false);

    expect(await screen.findByRole("heading", { name: "2 cards need you" })).toBeInTheDocument();

    const nav = screen.getByRole("navigation", { name: "Mobile navigation" });
    expect(within(nav).getByRole("button", { name: /Today/ })).toBeInTheDocument();
    expect(within(nav).getByRole("button", { name: /Work/ })).toBeInTheDocument();
    expect(within(nav).getByRole("button", { name: /Threads/ })).toBeInTheDocument();
    expect(within(nav).getByRole("button", { name: /Projects/ })).toBeInTheDocument();

    // Switch to Projects tab on mobile
    fireEvent.click(within(nav).getByRole("button", { name: /Projects/ }));
    expect(screen.getByRole("complementary", { name: "Projects and goals" })).toBeInTheDocument();

    // Switch to Threads tab on mobile and open a thread
    fireEvent.click(within(nav).getByRole("button", { name: /Threads/ }));
    fireEvent.click(screen.getByText("NSTAR-2 Builder"));
    expect(
      await screen.findByRole("complementary", { name: "Thread NSTAR-2 Builder" }),
    ).toBeInTheDocument();
  });
});
