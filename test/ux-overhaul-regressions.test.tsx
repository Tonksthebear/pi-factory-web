import { QueryClient } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  FactoryClient,
  type ProjectSummary,
  type TaskDetail,
  type TaskSummary,
} from "../src/api";
import { App } from "../src/App";
import { DependencyGraph } from "../src/components/DependencyGraph";
import { Sidebar } from "../src/components/Sidebar";
import { computePipelineSteps } from "../src/components/TaskDashboard";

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

function makeDetail(overrides: Partial<TaskDetail> = {}): TaskDetail {
  return {
    source: "live",
    key: "ACME-99",
    projectId: "proj-acme",
    title: "Test task",
    kind: "task",
    phase: "running",
    paused: false,
    openCardCount: 0,
    createdAt: "2026-12-17T18:00:00.000Z",
    updatedAt: "2026-12-17T18:00:00.000Z",
    brief: "Brief",
    acceptanceCriteria: [],
    gateRuns: [],
    children: [],
    dependencies: [],
    openCards: [],
    threads: [],
    recentEvents: [],
    ...overrides,
  };
}

describe("PFW-3 reviewer regression checks", () => {
  it("preserves numeric criterion text like '99.9% of requests succeed' while stripping explicit list markers", async () => {
    setViewportDesktop(true);
    const client = new FactoryClient({ demo: true });
    const runOpSpy = vi.spyOn(client, "runOperation");
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
    });

    render(<App client={client} queryClient={queryClient} />);
    await screen.findByRole("heading", { name: "2 cards need you" });

    fireEvent.click(screen.getByRole("button", { name: "New task" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Structured (skip shaping)" }));

    fireEvent.change(within(dialog).getByLabelText("Title"), { target: { value: "SLO check" } });
    fireEvent.change(within(dialog).getByLabelText("Brief"), { target: { value: "Verify SLO." } });
    fireEvent.change(within(dialog).getByLabelText(/Acceptance criteria/), {
      target: {
        value: "99.9% of requests succeed\n1. Latency under 200ms\n- Zero 5xx errors",
      },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Create task" }));
    expect(await screen.findByRole("heading", { name: "SLO check" })).toBeInTheDocument();

    expect(runOpSpy).toHaveBeenCalledWith(
      "create-task",
      expect.objectContaining({
        proof: [
          "99.9% of requests succeed",
          "Latency under 200ms",
          "Zero 5xx errors",
        ],
      }),
      "demo",
    );
  });

  it("keeps active children reachable in Sidebar when parent goal is completed or missing", () => {
    const projects: ProjectSummary[] = [
      {
        id: "proj-acme",
        name: "acme-api",
        keyPrefix: "ACME",
        activeTaskCount: 2,
        openCardCount: 0,
      },
    ];
    const tasks: TaskSummary[] = [
      {
        key: "ACME-1",
        projectId: "proj-acme",
        title: "Completed goal",
        kind: "goal",
        phase: "done",
        paused: false,
        openCardCount: 0,
        createdAt: "2026-12-17T10:00:00.000Z",
        updatedAt: "2026-12-17T11:00:00.000Z",
      },
      {
        key: "ACME-2",
        projectId: "proj-acme",
        title: "Active child of completed goal",
        kind: "task",
        phase: "running",
        paused: false,
        parentKey: "ACME-1",
        openCardCount: 0,
        createdAt: "2026-12-17T10:00:00.000Z",
        updatedAt: "2026-12-17T11:00:00.000Z",
      },
      {
        key: "ACME-3",
        projectId: "proj-acme",
        title: "Active child of missing goal",
        kind: "task",
        phase: "queued",
        paused: false,
        parentKey: "ACME-999",
        openCardCount: 0,
        createdAt: "2026-12-17T10:00:00.000Z",
        updatedAt: "2026-12-17T11:00:00.000Z",
      },
    ];

    render(
      <Sidebar
        projects={projects}
        tasks={tasks}
        openCards={[]}
        selectedProjectId={null}
        selectedTaskKey={null}
        onGoHome={() => undefined}
        onSelectProject={() => undefined}
        onSelectTask={() => undefined}
      />,
    );

    expect(screen.queryByText("ACME-1")).not.toBeInTheDocument();
    expect(screen.getByText("ACME-2")).toBeInTheDocument();
    expect(screen.getByText("ACME-3")).toBeInTheDocument();
  });

  it("computes accurate pipeline stage progress for shaping with open card, review-only gate, and cancelled tasks", () => {
    const shapingWithCard = computePipelineSteps(
      makeDetail({ phase: "queued", rawPhase: "shaping", openCardCount: 1 }),
    );
    expect(shapingWithCard.map((s) => s.status)).toEqual([
      "active",
      "upcoming",
      "upcoming",
      "upcoming",
      "upcoming",
    ]);

    const reviewOnlyGate = computePipelineSteps(
      makeDetail({
        phase: "running",
        rawPhase: "gating",
        gateRuns: [
          {
            round: 1,
            stage: "review",
            status: "running",
            startedAt: "2026-12-17T18:00:00.000Z",
            checks: [],
            reviews: [
              {
                id: "rev-1",
                reviewer: "Reviewer",
                outcome: "running",
                summary: "Reviewing diff",
              },
            ],
          },
        ],
      }),
    );
    expect(reviewOnlyGate.map((s) => s.status)).toEqual([
      "passed",
      "passed",
      "passed",
      "active",
      "upcoming",
    ]);

    const cancelledEarly = computePipelineSteps(makeDetail({ phase: "cancelled", gateRuns: [] }));
    expect(cancelledEarly.map((s) => s.status)).toEqual([
      "upcoming",
      "upcoming",
      "upcoming",
      "upcoming",
      "upcoming",
    ]);
  });

  it("opens detail-only threads in ThreadConsole, enforces read-only for retired threads, merges live tokens, and shows dependency phase/unknown", async () => {
    setViewportDesktop(true);
    const fetchMock: typeof fetch = async (input) => {
      const url = String(input);
      if (url.endsWith("/api/bootstrap")) {
        return new Response(
          JSON.stringify({
            version: "2.0.0",
            projects: [{ id: "proj-acme", name: "acme-api", key_prefix: "ACME" }],
            tasks: [
              {
                key: "ACME-20",
                project_id: "proj-acme",
                title: "Live thread sync task",
                phase: "building",
                paused: false,
                created_at: 1765983600000,
                updated_at: 1765994400000,
              },
            ],
            openCards: [],
            delegateNotes: [],
            threads: [
              {
                threadId: "thr-live-builder",
                project_id: "proj-acme",
                task_key: "ACME-20",
                targetLabel: "ACME-20 Builder",
                role: "builder",
                model: "claude-sonnet-4",
                state: "running",
                tokens: 9500,
              },
            ],
            pipelines: [],
          }),
          { status: 200 },
        );
      }

      if (url.endsWith("/api/tasks/ACME-20")) {
        return new Response(
          JSON.stringify({
            task: {
              key: "ACME-20",
              project_id: "proj-acme",
              title: "Live thread sync task",
              phase: "building",
              paused: false,
              brief: "Check detail-only thread and dependency states.",
              depends_on_json: JSON.stringify([
                { key: "ACME-18", title: "Done dep", phase: "done" },
                "ACME-19",
              ]),
              created_at: 1765983600000,
              updated_at: 1765994400000,
            },
            runs: [],
            cards: [],
            threads: [
              {
                thread_id: "thr-live-builder",
                kind: "builder",
                status: { state: "idle", model: "claude-sonnet-4" },
                usage: { input: 100, output: 100, total: 200 },
              },
              {
                thread_id: "thr-detail-only-rev",
                kind: "reviewer",
                status: { state: "completed", model: "gpt-5" },
                usage: { input: 500, output: 100, total: 600 },
              },
            ],
            children: [],
            recentEvents: [],
          }),
          { status: 200 },
        );
      }

      if (url.endsWith("/api/threads/thr-detail-only-rev/transcript")) {
        return new Response(
          JSON.stringify({
            threadId: "thr-detail-only-rev",
            targetLabel: "ACME-20 reviewer",
            role: "reviewer",
            model: "gpt-5",
            live: { state: "completed" },
            messages: [
              {
                id: "m-1",
                timestamp: 1765994400000,
                role: "assistant",
                content: "Review complete.",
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
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
    });

    render(<App client={client} queryClient={queryClient} />);
    await screen.findByRole("heading", { name: "Nothing needs you" });

    const sidebar = screen.getByRole("complementary", { name: "Projects and goals" });
    fireEvent.click(within(sidebar).getByRole("button", { name: /ACME-20/ }));

    const dashboard = await screen.findByRole("article", { name: "Task ACME-20" });
    const agentsBar = within(dashboard).getByRole("region", { name: "Task agents" });

    // Live bootstrap status & token count override stale task detail thread fields
    expect(within(agentsBar).getByText("Active")).toBeInTheDocument();
    expect(within(agentsBar).getByText("9.5k tok")).toBeInTheDocument();

    // Clicking detail-only retired thread opens ThreadConsole in read-only mode (no Send button)
    fireEvent.click(within(agentsBar).getByRole("button", { name: /Reviewer/ }));
    const consoleAside = await screen.findByRole("complementary", {
      name: /Thread ACME-20 reviewer/i,
    });
    expect(within(consoleAside).getByText(/Transcript is read-only/i)).toBeInTheDocument();
    expect(within(consoleAside).queryByRole("button", { name: "Send" })).not.toBeInTheDocument();

    // Related Tasks uses dependency phase when provided and Unknown when absent
    fireEvent.click(within(dashboard).getByRole("tab", { name: /Related Tasks/ }));
    const relatedGraph = within(dashboard).getByLabelText("Related tasks graph");
    const acme18Btn = within(relatedGraph).getByRole("button", { name: /ACME-18/ });
    expect(within(acme18Btn).getByText("Done")).toBeInTheDocument();
    const acme19Btn = within(relatedGraph).getByRole("button", { name: /ACME-19/ });
    expect(within(acme19Btn).getByText("Unknown")).toBeInTheDocument();
  });

  it("connects dependencies across standalone tasks and across separate goals in DependencyGraph", () => {
    const goalA: TaskSummary = {
      key: "G-1",
      projectId: "p1",
      title: "Goal A",
      kind: "goal",
      phase: "active",
      paused: false,
      openCardCount: 0,
      createdAt: "2026-12-17T10:00:00.000Z",
      updatedAt: "2026-12-17T10:00:00.000Z",
    };
    const childA: TaskSummary = {
      key: "T-1",
      projectId: "p1",
      title: "Child A",
      kind: "task",
      phase: "running",
      paused: false,
      parentKey: "G-1",
      openCardCount: 0,
      createdAt: "2026-12-17T10:00:00.000Z",
      updatedAt: "2026-12-17T10:00:00.000Z",
    };
    const goalB: TaskSummary = {
      key: "G-2",
      projectId: "p1",
      title: "Goal B",
      kind: "goal",
      phase: "queued",
      paused: false,
      openCardCount: 0,
      createdAt: "2026-12-17T10:00:00.000Z",
      updatedAt: "2026-12-17T10:00:00.000Z",
    };
    const childB: TaskSummary = {
      key: "T-2",
      projectId: "p1",
      title: "Child B depends on Child A",
      kind: "task",
      phase: "queued",
      paused: false,
      parentKey: "G-2",
      dependsOn: ["T-1"],
      openCardCount: 0,
      createdAt: "2026-12-17T10:00:00.000Z",
      updatedAt: "2026-12-17T10:00:00.000Z",
    };
    const solo1: TaskSummary = {
      key: "S-1",
      projectId: "p1",
      title: "Solo 1",
      kind: "task",
      phase: "running",
      paused: false,
      openCardCount: 0,
      createdAt: "2026-12-17T10:00:00.000Z",
      updatedAt: "2026-12-17T10:00:00.000Z",
    };
    const solo2: TaskSummary = {
      key: "S-2",
      projectId: "p1",
      title: "Solo 2 depends on Solo 1",
      kind: "task",
      phase: "queued",
      paused: false,
      dependsOn: ["S-1"],
      openCardCount: 0,
      createdAt: "2026-12-17T10:00:00.000Z",
      updatedAt: "2026-12-17T10:00:00.000Z",
    };

    const onSelect = vi.fn();
    render(
      <DependencyGraph
        goals={[
          { goal: goalA, children: [childA] },
          { goal: goalB, children: [childB] },
        ]}
        standaloneTasks={[solo1, solo2]}
        allTasks={[goalA, childA, goalB, childB, solo1, solo2]}
        projectMap={new Map([["p1", "proj"]])}
        onSelectTask={onSelect}
      />,
    );

    // Standalone dependency connector between S-1 and S-2
    expect(screen.getByLabelText("Dependency connector from S-1 to S-2")).toBeInTheDocument();

    // Cross-goal dependency connector between T-1 and T-2
    const crossSection = screen.getByRole("region", { name: "Cross-goal dependencies" });
    expect(
      within(crossSection).getByLabelText("Dependency connector from T-1 to T-2"),
    ).toBeInTheDocument();
  });
});
