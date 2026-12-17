import type { DemoState } from "./demo";
import type { TaskSummary, ThreadSummary } from "./types";

export function applyHeavyDemoPreset(base: DemoState): DemoState {
  const extraTasks: TaskSummary[] = [
    {
      key: "ACME-14",
      projectId: "proj-acme",
      title: "Shape rate-limit telemetry export for webhook workers",
      kind: "task",
      phase: "queued",
      rawPhase: "shaping",
      stage: "shaping",
      pipeline: "standard",
      paused: false,
      parentKey: "ACME-10",
      dependsOn: ["ACME-13"],
      openCardCount: 0,
      orchestratorThreadId: "thr-acme-14-orch",
      priority: "normal",
      createdAt: "2026-12-17T18:10:00.000Z",
      updatedAt: "2026-12-17T18:29:00.000Z",
    },
    {
      key: "NSTAR-4",
      projectId: "proj-northstar",
      title: "Merge keyboard focus trap polish for invoice modal",
      kind: "task",
      phase: "running",
      rawPhase: "merging",
      stage: "merge",
      pipeline: "frontend",
      paused: false,
      parentKey: "NSTAR-1",
      dependsOn: ["NSTAR-2"],
      openCardCount: 0,
      activeThreadId: "thr-nstar-4-merge",
      branch: "factory/nstar-4-focus-trap",
      priority: "high",
      createdAt: "2026-12-17T17:20:00.000Z",
      updatedAt: "2026-12-17T18:29:30.000Z",
    },
    {
      key: "LDG-5",
      projectId: "proj-ledger",
      title: "Q4 ledger export parity",
      kind: "goal",
      phase: "done",
      rawPhase: "done",
      stage: "merged",
      pipeline: "quick",
      paused: false,
      childKeys: ["LDG-6", "LDG-7"],
      openCardCount: 0,
      priority: "normal",
      createdAt: "2026-12-17T10:00:00.000Z",
      updatedAt: "2026-12-17T13:30:00.000Z",
    },
    {
      key: "LDG-6",
      projectId: "proj-ledger",
      title: "Normalize currency rounding on multi-leg ledger entries",
      kind: "task",
      phase: "cancelled",
      rawPhase: "cancelled",
      stage: "cancelled",
      pipeline: "quick",
      paused: false,
      parentKey: "LDG-5",
      openCardCount: 0,
      priority: "low",
      createdAt: "2026-12-17T10:15:00.000Z",
      updatedAt: "2026-12-17T11:20:00.000Z",
    },
  ];

  const extraThreads: ThreadSummary[] = [
    {
      id: "thr-acme-14-orch",
      projectId: "proj-acme",
      taskKey: "ACME-14",
      title: "ACME-14 Orchestrator",
      role: "orchestrator",
      model: "claude-sonnet-4",
      status: "running",
      inputTokens: 6100,
      outputTokens: 980,
      totalTokens: 7080,
      startedAt: "2026-12-17T18:10:00.000Z",
      updatedAt: "2026-12-17T18:29:00.000Z",
      lastMessagePreview: "Drafting acceptance criteria for rate-limit telemetry counters.",
    },
    {
      id: "thr-nstar-4-merge",
      projectId: "proj-northstar",
      taskKey: "NSTAR-4",
      title: "NSTAR-4 Lead",
      role: "lead",
      model: "gemini-2.5-pro",
      status: "running",
      inputTokens: 14200,
      outputTokens: 1900,
      totalTokens: 16100,
      startedAt: "2026-12-17T18:20:00.000Z",
      updatedAt: "2026-12-17T18:29:30.000Z",
      lastMessagePreview: "All checks and independent review passed; merging into main.",
    },
  ];

  base.tasks = base.tasks.map((t) => {
    if (t.key === "ACME-10") {
      return { ...t, childKeys: ["ACME-11", "ACME-12", "ACME-13", "ACME-14"] };
    }
    if (t.key === "NSTAR-1") {
      return { ...t, childKeys: ["NSTAR-2", "NSTAR-3", "NSTAR-4"] };
    }
    if (t.key === "LDG-7") {
      return { ...t, parentKey: "LDG-5" };
    }
    return t;
  });
  base.tasks.push(...extraTasks);
  base.threads.push(...extraThreads);
  base.nextTaskNumber = {
    "proj-acme": 15,
    "proj-northstar": 5,
    "proj-ledger": 8,
  };
  return base;
}
