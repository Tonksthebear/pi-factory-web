import {
  isPersonHeldCard,
  type BootstrapResponse,
  type CardItem,
  type CreateTaskPayload,
  type CreateTicketPayload,
  type DecidePayload,
  type DelegateNote,
  type FactoryEvent,
  type FactoryOperationName,
  type OperationPayload,
  type OperationResponse,
  type PipelineSummary,
  type ProjectSummary,
  type TaskDetail,
  type TaskKeyPayload,
  type TaskSummary,
  type TellPayload,
  type SteerOrMessagePayload,
  type ThreadSummary,
  type ThreadTranscript,
} from "./types";

export type DemoPreset = "default" | "heavy";

interface DemoState {
  projects: ProjectSummary[];
  tasks: TaskSummary[];
  openCards: CardItem[];
  delegateNotes: DelegateNote[];
  threads: ThreadSummary[];
  pipelines: PipelineSummary[];
  taskDetails: Record<
    string,
    Omit<TaskDetail, keyof TaskSummary | "source" | "children" | "openCards" | "threads">
  >;
  transcripts: Record<string, ThreadTranscript>;
  nextTaskNumber: Record<string, number>;
  version: string;
}

const BASE_TIME = "2026-12-17T18:30:00.000Z";

function createInitialDemoState(): DemoState {
  const projects: ProjectSummary[] = [
    {
      id: "proj-acme",
      name: "acme-api",
      keyPrefix: "ACME",
      description: "Core billing and ledger HTTP service",
      delegate: {
        name: "acme-lead",
        status: "active",
        startedAt: "2026-12-17T17:48:00.000Z",
        elapsedSeconds: 2520,
        currentFocus: "Monitoring webhook retry rollout",
      },
      activeTaskCount: 2,
      openCardCount: 1,
    },
    {
      id: "proj-northstar",
      name: "northstar-web",
      keyPrefix: "NSTAR",
      description: "Customer portal and dashboard PWA",
      delegate: {
        name: "northstar-lead",
        status: "waiting",
        startedAt: "2026-12-17T18:10:00.000Z",
        elapsedSeconds: 1200,
        currentFocus: "Waiting on design token sign-off",
      },
      activeTaskCount: 1,
      openCardCount: 1,
    },
    {
      id: "proj-ledger",
      name: "ledger-cli",
      keyPrefix: "LDG",
      description: "Local reconciliation command line tool",
      delegate: {
        name: "ledger-lead",
        status: "idle",
        elapsedSeconds: 0,
      },
      activeTaskCount: 0,
      openCardCount: 0,
    },
  ];

  const tasks: TaskSummary[] = [
    {
      key: "ACME-10",
      projectId: "proj-acme",
      title: "Reliable webhook delivery pipeline",
      kind: "goal",
      phase: "active",
      stage: "build",
      pipeline: "standard",
      paused: false,
      childKeys: ["ACME-11", "ACME-12", "ACME-13"],
      openCardCount: 0,
      branch: "factory/acme-10-webhook-pipeline",
      priority: "high",
      createdAt: "2026-12-17T15:00:00.000Z",
      updatedAt: "2026-12-17T18:25:00.000Z",
    },
    {
      key: "ACME-11",
      projectId: "proj-acme",
      title: "Persist signed webhook payloads with idempotency keys",
      kind: "task",
      phase: "done",
      rawPhase: "done",
      stage: "merged",
      pipeline: "standard",
      paused: false,
      parentKey: "ACME-10",
      openCardCount: 0,
      branch: "factory/acme-11-webhook-storage",
      priority: "normal",
      createdAt: "2026-12-17T15:10:00.000Z",
      updatedAt: "2026-12-17T16:45:00.000Z",
    },
    {
      key: "ACME-12",
      projectId: "proj-acme",
      title: "Add exponential backoff worker for failed webhook deliveries",
      kind: "task",
      phase: "running",
      rawPhase: "gating",
      stage: "verify",
      pipeline: "standard",
      paused: false,
      parentKey: "ACME-10",
      dependsOn: ["ACME-11"],
      openCardCount: 1,
      activeThreadId: "thr-acme-12-build",
      orchestratorThreadId: "thr-acme-12-orch",
      branch: "factory/acme-12-backoff-worker",
      priority: "high",
      createdAt: "2026-12-17T16:50:00.000Z",
      updatedAt: "2026-12-17T18:28:00.000Z",
    },
    {
      key: "ACME-13",
      projectId: "proj-acme",
      title: "Expose dead-letter replay endpoint for operators",
      kind: "task",
      phase: "queued",
      rawPhase: "queued",
      stage: "queued",
      pipeline: "standard",
      paused: false,
      parentKey: "ACME-10",
      dependsOn: ["ACME-12"],
      openCardCount: 0,
      priority: "normal",
      createdAt: "2026-12-17T17:00:00.000Z",
      updatedAt: "2026-12-17T17:00:00.000Z",
    },
    {
      key: "NSTAR-1",
      projectId: "proj-northstar",
      title: "Offline-first invoice archive experience",
      kind: "goal",
      phase: "active",
      rawPhase: "building",
      stage: "build",
      pipeline: "frontend",
      paused: false,
      childKeys: ["NSTAR-2", "NSTAR-3"],
      openCardCount: 0,
      priority: "normal",
      createdAt: "2026-12-17T14:20:00.000Z",
      updatedAt: "2026-12-17T18:20:00.000Z",
    },
    {
      key: "NSTAR-2",
      projectId: "proj-northstar",
      title: "Build printable invoice detail sheet with keyboard shortcuts",
      kind: "task",
      phase: "running",
      rawPhase: "building",
      stage: "build",
      pipeline: "frontend",
      paused: false,
      parentKey: "NSTAR-1",
      openCardCount: 1,
      activeThreadId: "thr-nstar-2-build",
      branch: "factory/nstar-2-invoice-sheet",
      priority: "normal",
      createdAt: "2026-12-17T16:10:00.000Z",
      updatedAt: "2026-12-17T18:22:00.000Z",
    },
    {
      key: "NSTAR-3",
      projectId: "proj-northstar",
      title: "Cache last 30 invoices in IndexedDB for offline review",
      kind: "task",
      phase: "paused",
      rawPhase: "paused",
      stage: "plan",
      pipeline: "frontend",
      paused: true,
      parentKey: "NSTAR-1",
      dependsOn: ["NSTAR-2"],
      openCardCount: 0,
      priority: "low",
      createdAt: "2026-12-17T16:30:00.000Z",
      updatedAt: "2026-12-17T17:40:00.000Z",
    },
    {
      key: "LDG-7",
      projectId: "proj-ledger",
      title: "Export reconciled CSV totals with strict UTF-8 BOM option",
      kind: "task",
      phase: "done",
      rawPhase: "done",
      stage: "merged",
      pipeline: "quick",
      paused: false,
      openCardCount: 0,
      branch: "factory/ldg-7-csv-bom",
      priority: "normal",
      createdAt: "2026-12-17T12:00:00.000Z",
      updatedAt: "2026-12-17T13:30:00.000Z",
    },
  ];

  const openCards: CardItem[] = [
    {
      id: "card-retry-cap",
      taskKey: "ACME-12",
      projectId: "proj-acme",
      title: "Choose webhook retry retention window",
      summary: "The backoff worker needs a maximum retry window before moving failed deliveries to the dead-letter queue.",
      question: "How long should failed webhooks retry before moving to the dead-letter queue?",
      kind: "decision",
      holder: "person",
      options: [
        {
          id: "24h",
          label: "Retry for 24 hours (Recommended)",
          detail: "Covers typical downstream maintenance windows without holding stale events.",
          suggested: true,
        },
        {
          id: "72h",
          label: "Retry for 72 hours",
          detail: "Covers full weekend outages at the cost of a larger retry queue.",
        },
        {
          id: "6h",
          label: "Retry for 6 hours",
          detail: "Fails fast so operators see issues earlier.",
        },
      ],
      threadId: "thr-acme-12-build",
      author: "Builder",
      createdAt: "2026-12-17T18:24:00.000Z",
    },
    {
      id: "card-print-layout",
      taskKey: "NSTAR-2",
      projectId: "proj-northstar",
      title: "Confirm print stylesheet density",
      summary: "Invoice line items can wrap across pages or use a compact table layout to fit single-page receipts.",
      question: "Which print layout should the invoice detail sheet use by default?",
      kind: "approval",
      holder: "person",
      options: [
        {
          id: "compact",
          label: "Compact single-page table",
          detail: "Fits up to 24 line items on one page with crisp borders.",
          suggested: true,
        },
        {
          id: "comfortable",
          label: "Comfortable spacing",
          detail: "Matches screen spacing and flows naturally across pages.",
        },
      ],
      threadId: "thr-nstar-2-build",
      author: "Builder",
      createdAt: "2026-12-17T18:19:00.000Z",
    },
    {
      id: "card-agent-held",
      taskKey: "ACME-12",
      projectId: "proj-acme",
      title: "Internal delegate check on migration index",
      summary: "Held by the project delegate for automated verification.",
      question: "Confirm index name matches existing naming convention.",
      kind: "review",
      holder: "agent",
      options: [
        {
          id: "confirm",
          label: "Confirm index",
        },
      ],
      threadId: "thr-acme-12-review",
      author: "Reviewer",
      createdAt: "2026-12-17T18:15:00.000Z",
    },
  ];

  const delegateNotes: DelegateNote[] = [
    {
      id: "note-1",
      projectId: "proj-acme",
      projectName: "acme-api",
      delegateName: "acme-lead",
      message: "ACME-11 merged cleanly. ACME-12 passed unit tests on round 2 and only needs your retry window choice.",
      taskKey: "ACME-12",
      createdAt: "2026-12-17T18:26:00.000Z",
    },
    {
      id: "note-2",
      projectId: "proj-northstar",
      projectName: "northstar-web",
      delegateName: "northstar-lead",
      message: "Paused NSTAR-3 until NSTAR-2 lands so both tasks share the same invoice schema.",
      taskKey: "NSTAR-3",
      createdAt: "2026-12-17T17:42:00.000Z",
    },
  ];

  const threads: ThreadSummary[] = [
    {
      id: "thr-acme-12-orch",
      projectId: "proj-acme",
      taskKey: "ACME-12",
      title: "ACME-12 Orchestrator",
      role: "orchestrator",
      model: "claude-sonnet-4",
      status: "idle",
      inputTokens: 12400,
      outputTokens: 1840,
      totalTokens: 14240,
      startedAt: "2026-12-17T16:50:00.000Z",
      updatedAt: "2026-12-17T18:24:00.000Z",
      lastMessagePreview: "Shaped acceptance criteria and coordinating round 2 verification.",
    },
    {
      id: "thr-acme-12-build",
      projectId: "proj-acme",
      taskKey: "ACME-12",
      title: "ACME-12 Builder",
      role: "builder",
      model: "claude-sonnet-4",
      status: "waiting",
      inputTokens: 48200,
      outputTokens: 6410,
      totalTokens: 54610,
      startedAt: "2026-12-17T17:52:00.000Z",
      updatedAt: "2026-12-17T18:28:00.000Z",
      lastMessagePreview: "Waiting for decision on webhook retry retention window before finalizing migration.",
    },
    {
      id: "thr-nstar-2-build",
      projectId: "proj-northstar",
      taskKey: "NSTAR-2",
      title: "NSTAR-2 Builder",
      role: "builder",
      model: "gemini-2.5-pro",
      status: "running",
      inputTokens: 31400,
      outputTokens: 4920,
      totalTokens: 36320,
      startedAt: "2026-12-17T18:05:00.000Z",
      updatedAt: "2026-12-17T18:27:00.000Z",
      lastMessagePreview: "Implemented keyboard navigation for invoice rows and running print media query tests.",
    },
    {
      id: "thr-acme-12-review",
      projectId: "proj-acme",
      taskKey: "ACME-12",
      title: "ACME-12 Reviewer",
      role: "reviewer",
      model: "gpt-5",
      status: "completed",
      inputTokens: 19800,
      outputTokens: 2150,
      totalTokens: 21950,
      startedAt: "2026-12-17T18:12:00.000Z",
      updatedAt: "2026-12-17T18:18:00.000Z",
      lastMessagePreview: "Round 1 review requested bounded backoff jitter and explicit dead-letter transition test.",
    },
    {
      id: "thr-ledger-delegate",
      projectId: "proj-ledger",
      title: "ledger-lead Delegate",
      role: "delegate",
      model: "claude-sonnet-4",
      status: "idle",
      inputTokens: 9200,
      outputTokens: 1120,
      totalTokens: 10320,
      startedAt: "2026-12-17T13:15:00.000Z",
      updatedAt: "2026-12-17T13:31:00.000Z",
      lastMessagePreview: "LDG-7 merged cleanly with zero follow-ups.",
    },
  ];

  const pipelines: PipelineSummary[] = [
    {
      id: "standard",
      name: "standard",
      description: "Plan, build, verify, and independent review",
      stages: ["plan", "build", "verify", "review"],
    },
    {
      id: "frontend",
      name: "frontend",
      description: "Build, visual check, typecheck, and review",
      stages: ["build", "verify", "review"],
    },
    {
      id: "quick",
      name: "quick",
      description: "Fast single-pass ticket workflow",
      stages: ["build", "verify"],
    },
  ];

  const taskDetails: DemoState["taskDetails"] = {
    "ACME-12": {
      brief:
        "Implement a bounded exponential backoff worker that retries failed outbound webhook deliveries, persists next attempt timestamps, and moves exhausted deliveries to the dead-letter queue.",
      request: "Make failed webhook deliveries retry automatically with exponential backoff and clear dead-letter transitions.",
      acceptanceCriteria: [
        {
          number: 1,
          text: "Failed deliveries schedule the next attempt with capped exponential backoff.",
          status: "passed",
          result: "Backoff schedule doubles up to 15 minutes and persists next_attempt_at.",
          evidence: "test/webhook-backoff.test.ts: 6 passed (schedules 1m, 2m, 4m, 8m, 15m cap)",
        },
        {
          number: 2,
          text: "Exhausted deliveries move to the dead-letter queue with the last error summary.",
          status: "in_progress",
          result: "Waiting on retention window confirmation before locking final threshold.",
          evidence: "Open card card-retry-cap requests 24h vs 72h vs 6h cap.",
        },
        {
          number: 3,
          text: "Worker prevents duplicate concurrent delivery of the same event.",
          status: "passed",
          result: "Atomic lease claim rejects overlapping worker runs.",
          evidence: "test/webhook-lease.test.ts: 4 passed (concurrent lease claim test)",
        },
      ],
      gateRuns: [
        {
          round: 2,
          stage: "verify",
          status: "running",
          startedAt: "2026-12-17T18:20:00.000Z",
          checks: [
            {
              id: "chk-unit-2",
              name: "Unit tests",
              command: "npm test",
              outcome: "passed",
              durationMs: 2840,
              output: "Test Files  14 passed (14)\nTests       82 passed (82)",
            },
            {
              id: "chk-types-2",
              name: "Type check",
              command: "npm run typecheck",
              outcome: "passed",
              durationMs: 1410,
              output: "tsc --noEmit exited 0",
            },
          ],
          reviews: [
            {
              id: "rev-2",
              reviewer: "Reviewer",
              outcome: "pending",
              summary: "Queued after open card decision is recorded.",
            },
          ],
        },
        {
          round: 1,
          stage: "verify",
          status: "failed",
          startedAt: "2026-12-17T18:02:00.000Z",
          finishedAt: "2026-12-17T18:18:00.000Z",
          checks: [
            {
              id: "chk-unit-1",
              name: "Unit tests",
              command: "npm test",
              outcome: "passed",
              durationMs: 2790,
              output: "Test Files  13 passed (13)\nTests       76 passed (76)",
            },
            {
              id: "chk-types-1",
              name: "Type check",
              command: "npm run typecheck",
              outcome: "passed",
              durationMs: 1380,
              output: "tsc --noEmit exited 0",
            },
          ],
          reviews: [
            {
              id: "rev-1",
              reviewer: "Reviewer",
              outcome: "changes_requested",
              summary: "Add deterministic jitter bounds and verify dead-letter transition on final attempt.",
              findings: [
                "Retry delay had no upper cap test.",
                "Missing test coverage for lease expiration recovery.",
              ],
            },
          ],
        },
      ],
      dependencies: [
        {
          key: "ACME-11",
          title: "Persist signed webhook payloads with idempotency keys",
          phase: "done",
          relation: "blocked_by",
        },
        {
          key: "ACME-13",
          title: "Expose dead-letter replay endpoint for operators",
          phase: "queued",
          relation: "blocks",
        },
      ],
      recentEvents: [
        {
          id: "ev-1",
          type: "card_opened",
          summary: "Opened decision card: Choose webhook retry retention window",
          taskKey: "ACME-12",
          projectId: "proj-acme",
          threadId: "thr-acme-12-build",
          createdAt: "2026-12-17T18:24:00.000Z",
        },
        {
          id: "ev-2",
          type: "check_passed",
          summary: "Round 2 checks passed (Unit tests, Type check)",
          taskKey: "ACME-12",
          projectId: "proj-acme",
          createdAt: "2026-12-17T18:21:00.000Z",
        },
        {
          id: "ev-3",
          type: "review_changes_requested",
          summary: "Round 1 reviewer requested bounded jitter and dead-letter transition tests",
          taskKey: "ACME-12",
          projectId: "proj-acme",
          threadId: "thr-acme-12-review",
          createdAt: "2026-12-17T18:18:00.000Z",
        },
      ],
    },
    "ACME-10": {
      brief:
        "Deliver end-to-end reliable outbound webhooks across payload persistence, exponential backoff retries, and operator dead-letter replay.",
      acceptanceCriteria: [
        {
          number: 1,
          text: "Webhook payloads persist with idempotency keys.",
          status: "passed",
          result: "Completed in ACME-11.",
        },
        {
          number: 2,
          text: "Failed deliveries retry with exponential backoff.",
          status: "in_progress",
          result: "In verify stage under ACME-12.",
        },
        {
          number: 3,
          text: "Operators can replay dead-letter deliveries.",
          status: "pending",
          result: "Queued as ACME-13.",
        },
      ],
      gateRuns: [],
      dependencies: [],
      recentEvents: [
        {
          id: "ev-goal-1",
          type: "task_merged",
          summary: "Child task ACME-11 merged into main",
          taskKey: "ACME-10",
          projectId: "proj-acme",
          createdAt: "2026-12-17T16:45:00.000Z",
        },
      ],
    },
    "NSTAR-2": {
      brief:
        "Build a clean printable invoice detail sheet with keyboard navigation between invoices and zero external assets.",
      request: "Let customers inspect and print any invoice with keyboard shortcuts.",
      acceptanceCriteria: [
        {
          number: 1,
          text: "Arrow keys and J/K navigate invoice rows without losing focus.",
          status: "passed",
          result: "Keyboard navigation verified in component tests.",
        },
        {
          number: 2,
          text: "Print stylesheet renders crisp borders and hides navigation chrome.",
          status: "in_progress",
          result: "Awaiting confirmation of compact vs comfortable layout.",
        },
      ],
      gateRuns: [
        {
          round: 1,
          stage: "build",
          status: "running",
          startedAt: "2026-12-17T18:12:00.000Z",
          checks: [
            {
              id: "chk-nstar-1",
              name: "Component tests",
              command: "npm test",
              outcome: "passed",
              durationMs: 1920,
              output: "Test Files  9 passed (9)\nTests       41 passed (41)",
            },
          ],
          reviews: [],
        },
      ],
      dependencies: [],
      recentEvents: [
        {
          id: "ev-nstar-1",
          type: "card_opened",
          summary: "Opened approval card: Confirm print stylesheet density",
          taskKey: "NSTAR-2",
          projectId: "proj-northstar",
          threadId: "thr-nstar-2-build",
          createdAt: "2026-12-17T18:19:00.000Z",
        },
      ],
    },
  };

  const transcripts: Record<string, ThreadTranscript> = {
    "thr-acme-12-build": {
      threadId: "thr-acme-12-build",
      title: "ACME-12 Builder",
      role: "builder",
      model: "claude-sonnet-4",
      status: "waiting",
      taskKey: "ACME-12",
      source: "demo",
      live: true,
      entries: [
        {
          id: "m-1",
          timestamp: "2026-12-17T17:52:10.000Z",
          kind: "system",
          author: "Factory",
          content: "Started builder session for ACME-12 on branch factory/acme-12-backoff-worker.",
        },
        {
          id: "m-1b",
          timestamp: "2026-12-17T17:54:20.000Z",
          kind: "thinking",
          author: "Thinking",
          summary: "Designed bounded exponential backoff schedule",
          durationMs: 1420,
          content:
            "Need to cap exponential backoff at 15 minutes so webhook retries stay predictable while respecting atomic lease claims per delivery.",
        },
        {
          id: "m-2",
          timestamp: "2026-12-17T17:56:00.000Z",
          kind: "assistant",
          author: "Builder",
          content:
            "I added the bounded exponential backoff schedule and atomic delivery lease claim. Next I will run the webhook test suite.\n\n```ts\nexport function nextBackoffMs(attempt: number): number {\n  return Math.min(60_000 * 2 ** attempt, 15 * 60_000);\n}\n```",
          tokenCount: 412,
        },
        {
          id: "m-2b",
          timestamp: "2026-12-17T17:56:40.000Z",
          kind: "tool",
          author: "Tool",
          toolName: "edit_file",
          summary: "Edited src/workers/webhookBackoff.ts",
          status: "done",
          durationMs: 84,
          args: { path: "src/workers/webhookBackoff.ts" },
          diff: "--- a/src/workers/webhookBackoff.ts\n+++ b/src/workers/webhookBackoff.ts\n@@ -12,4 +12,6 @@ export function computeRetryDelay(attempt: number): number {\n-  return 60_000 * 2 ** attempt;\n+  const raw = 60_000 * 2 ** attempt;\n+  return Math.min(raw, MAX_BACKOFF_MS);\n }",
          content: "Updated computeRetryDelay to enforce MAX_BACKOFF_MS cap.",
        },
        {
          id: "m-3",
          timestamp: "2026-12-17T17:57:12.000Z",
          kind: "tool",
          author: "Tool",
          toolName: "run_command",
          summary: "Ran npm test ✓",
          status: "done",
          durationMs: 142,
          args: { command: "npm test -- test/webhook-backoff.test.ts" },
          output: "$ npm test -- test/webhook-backoff.test.ts\n✓ 6 passed (142ms)",
          content: "$ npm test -- test/webhook-backoff.test.ts\n✓ 6 passed (142ms)",
        },
        {
          id: "m-4",
          timestamp: "2026-12-17T18:24:00.000Z",
          kind: "assistant",
          author: "Builder",
          content: "Opened a decision card to confirm the retry retention window (24h, 72h, or 6h) before finalizing the dead-letter threshold.",
          tokenCount: 285,
        },
      ],
    },
    "thr-nstar-2-build": {
      threadId: "thr-nstar-2-build",
      title: "NSTAR-2 Builder",
      role: "builder",
      model: "gemini-2.5-pro",
      status: "running",
      taskKey: "NSTAR-2",
      source: "demo",
      live: true,
      entries: [
        {
          id: "n-1",
          timestamp: "2026-12-17T18:05:00.000Z",
          kind: "system",
          author: "Factory",
          content: "Started builder session for NSTAR-2 on branch factory/nstar-2-invoice-sheet.",
        },
        {
          id: "n-2",
          timestamp: "2026-12-17T18:14:00.000Z",
          kind: "assistant",
          author: "Builder",
          content: "Implemented keyboard row navigation and print-specific CSS utilities. Waiting on your density preference.",
          tokenCount: 340,
        },
        {
          id: "n-3",
          timestamp: "2026-12-17T18:27:10.000Z",
          kind: "tool",
          author: "Tool",
          toolName: "run_command",
          summary: "Running npm test",
          status: "running",
          args: { command: "npm test -- test/invoice-print.test.tsx" },
          content: "Executing print stylesheet media query suite...",
        },
      ],
    },
    "thr-acme-12-review": {
      threadId: "thr-acme-12-review",
      title: "ACME-12 Reviewer",
      role: "reviewer",
      model: "gpt-5",
      status: "completed",
      taskKey: "ACME-12",
      source: "demo",
      live: false,
      entries: [
        {
          id: "r-1",
          timestamp: "2026-12-17T18:18:00.000Z",
          kind: "assistant",
          author: "Reviewer",
          content: "Round 1 review complete. Requested explicit upper-cap backoff test and lease recovery coverage.",
          tokenCount: 510,
        },
      ],
    },
    "thr-acme-12-orch": {
      threadId: "thr-acme-12-orch",
      title: "ACME-12 Orchestrator",
      role: "orchestrator",
      model: "claude-sonnet-4",
      status: "idle",
      taskKey: "ACME-12",
      source: "demo",
      live: true,
      entries: [
        {
          id: "o-1",
          timestamp: "2026-12-17T16:51:00.000Z",
          kind: "assistant",
          author: "Orchestrator",
          content: "Shaped ACME-12 with 3 acceptance criteria and handed off to the Builder on branch factory/acme-12-backoff-worker.",
          tokenCount: 320,
        },
      ],
    },
    "thr-ledger-delegate": {
      threadId: "thr-ledger-delegate",
      title: "ledger-lead Delegate",
      role: "delegate",
      model: "claude-sonnet-4",
      status: "idle",
      source: "demo",
      live: false,
      entries: [
        {
          id: "l-1",
          timestamp: "2026-12-17T13:31:00.000Z",
          kind: "assistant",
          author: "ledger-lead",
          content: "LDG-7 passed all checks and merged cleanly.",
          tokenCount: 190,
        },
      ],
    },
  };

  return {
    projects,
    tasks,
    openCards,
    delegateNotes,
    threads,
    pipelines,
    taskDetails,
    transcripts,
    nextTaskNumber: {
      "proj-acme": 14,
      "proj-northstar": 4,
      "proj-ledger": 8,
    },
    version: "0.1.0-demo",
  };
}

function createHeavyDemoState(): DemoState {
  const base = createInitialDemoState();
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

export class DemoFactoryStore {
  private readonly preset: DemoPreset;
  private state: DemoState;

  constructor(preset: DemoPreset = "default") {
    this.preset = preset;
    this.state = preset === "heavy" ? createHeavyDemoState() : createInitialDemoState();
  }

  reset(): void {
    this.state = this.preset === "heavy" ? createHeavyDemoState() : createInitialDemoState();
  }

  getBootstrap(): BootstrapResponse {
    const projects = this.state.projects.map((project) => {
      const activeTaskCount = this.state.tasks.filter(
        (t) =>
          t.projectId === project.id &&
          (t.phase === "running" || t.phase === "active" || t.phase === "review"),
      ).length;
      const openCardCount = this.state.openCards.filter(
        (c) => c.projectId === project.id && isPersonHeldCard(c),
      ).length;
      return {
        ...project,
        activeTaskCount,
        openCardCount,
      };
    });

    return {
      source: "demo",
      projects,
      tasks: this.state.tasks.map((t) => ({
        ...t,
        openCardCount: this.state.openCards.filter(
          (c) => c.taskKey === t.key && isPersonHeldCard(c),
        ).length,
      })),
      openCards: [...this.state.openCards],
      delegateNotes: [...this.state.delegateNotes],
      threads: [...this.state.threads],
      pipelines: [...this.state.pipelines],
      version: this.state.version,
    };
  }

  getTaskDetail(key: string): TaskDetail {
    const task = this.state.tasks.find((t) => t.key === key);
    if (!task) {
      throw new Error(`Task not found: ${key}`);
    }
    const extra = this.state.taskDetails[key] ?? {
      brief: `Work item ${task.key}: ${task.title}`,
      acceptanceCriteria: [],
      gateRuns: [],
      dependencies: [],
      recentEvents: [],
    };
    const children = this.state.tasks.filter((t) => t.parentKey === key);
    const openCards = this.state.openCards.filter((c) => c.taskKey === key);
    const threads = this.state.threads.filter((th) => th.taskKey === key);

    return {
      ...task,
      source: "demo",
      openCardCount: openCards.filter(isPersonHeldCard).length,
      ...extra,
      children,
      openCards,
      threads,
    };
  }

  getThreadTranscript(id: string): ThreadTranscript {
    const existing = this.state.transcripts[id];
    if (existing) {
      return {
        ...existing,
        entries: [...existing.entries],
      };
    }
    const thread = this.state.threads.find((th) => th.id === id);
    if (!thread) {
      throw new Error(`Thread not found: ${id}`);
    }
    return {
      source: "demo",
      threadId: thread.id,
      title: thread.title,
      role: thread.role,
      model: thread.model,
      status: thread.status,
      taskKey: thread.taskKey,
      live: thread.status === "running" || thread.status === "waiting",
      entries: [],
    };
  }

  runOperation(name: FactoryOperationName, payload: OperationPayload): OperationResponse {
    const now = new Date().toISOString();

    if (name === "decide") {
      const { cardId, optionId, note } = payload as DecidePayload;
      const card = this.state.openCards.find((c) => c.id === cardId);
      if (!card) {
        return { ok: false, op: name, cardId, message: "Card not found" };
      }
      const chosen = card.options.find((o) => o.id === optionId);
      this.state.openCards = this.state.openCards.filter((c) => c.id !== cardId);

      if (card.taskKey) {
        const detail = this.state.taskDetails[card.taskKey];
        if (detail) {
          const event: FactoryEvent = {
            id: `ev-${Date.now()}`,
            type: "card_answered",
            summary: `Answered "${card.title}" with "${chosen?.label ?? optionId}"${note ? ` (${note})` : ""}`,
            taskKey: card.taskKey,
            projectId: card.projectId,
            threadId: card.threadId,
            createdAt: now,
          };
          detail.recentEvents = [event, ...detail.recentEvents];
        }
      }

      if (card.threadId && this.state.transcripts[card.threadId]) {
        const transcript = this.state.transcripts[card.threadId]!;
        transcript.entries = [
          ...transcript.entries,
          {
            id: `m-ans-${Date.now()}`,
            timestamp: now,
            kind: "user",
            author: "You",
            content: `Selected "${chosen?.label ?? optionId}" for "${card.title}"${note ? `: ${note}` : ""}`,
          },
        ];
        transcript.status = "running";
      }

      this.state.threads = this.state.threads.map((th) =>
        th.id === card.threadId
          ? {
              ...th,
              status: "running",
              updatedAt: now,
              lastMessagePreview: `Decision received: ${chosen?.label ?? optionId}`,
            }
          : th,
      );

      return {
        ok: true,
        op: name,
        cardId,
        taskKey: card.taskKey,
        message: `Answered with ${chosen?.label ?? optionId}`,
      };
    }

    if (name === "create-task" || name === "create-ticket") {
      const isTicket = name === "create-ticket";
      const projectId = (payload as CreateTaskPayload | CreateTicketPayload).projectId;
      const project = this.state.projects.find((p) => p.id === projectId) ?? this.state.projects[0];
      if (!project) {
        return { ok: false, op: name, message: "No project available" };
      }
      const nextNum = this.state.nextTaskNumber[project.id] ?? 1;
      this.state.nextTaskNumber[project.id] = nextNum + 1;
      const key = `${project.keyPrefix}-${nextNum}`;

      const rawBrief = isTicket
        ? (payload as CreateTicketPayload).request.trim()
        : (payload as CreateTaskPayload).brief.trim();
      const rawTitle = (payload as CreateTaskPayload | CreateTicketPayload).title?.trim() ?? "";
      const derivedTitle =
        rawTitle ||
        rawBrief
          .split(/\r?\n/)[0]!
          .trim()
          .slice(0, 72);
      const pipeline = isTicket
        ? "standard"
        : (payload as CreateTaskPayload).pipeline || "standard";
      const parentKey = isTicket ? undefined : (payload as CreateTaskPayload).parentKey || undefined;
      const isDraft = !isTicket && (payload as CreateTaskPayload).start === false;
      const proofs = !isTicket && Array.isArray((payload as CreateTaskPayload).proof)
        ? ((payload as CreateTaskPayload).proof as string[]).map((p) => p.trim()).filter(Boolean)
        : [];

      const newTask: TaskSummary = {
        key,
        projectId: project.id,
        title: derivedTitle,
        kind: !isTicket ? (payload as CreateTaskPayload).kind ?? "task" : "task",
        phase: "queued",
        rawPhase: isTicket ? "shaping" : isDraft ? "drafting" : "queued",
        stage: isTicket ? "shaping" : isDraft ? "draft" : "queued",
        pipeline,
        paused: false,
        parentKey,
        openCardCount: 0,
        createdAt: now,
        updatedAt: now,
      };
      this.state.tasks = [newTask, ...this.state.tasks];

      if (parentKey) {
        this.state.tasks = this.state.tasks.map((t) =>
          t.key === parentKey
            ? { ...t, childKeys: [...(t.childKeys ?? []), key], updatedAt: now }
            : t,
        );
      }

      this.state.taskDetails[key] = {
        brief: rawBrief,
        request: isTicket ? rawBrief : undefined,
        acceptanceCriteria: proofs.map((text, idx) => ({
          number: idx + 1,
          text,
          status: "pending" as const,
        })),
        gateRuns: [],
        dependencies: [],
        recentEvents: [
          {
            id: `ev-create-${Date.now()}`,
            type: "task_created",
            summary: `Created task ${key}: ${derivedTitle}`,
            taskKey: key,
            projectId: project.id,
            createdAt: now,
          },
        ],
      };

      return {
        ok: true,
        op: name,
        result: { key },
        text: `Created ${key}`,
        taskKey: key,
        message: `Created ${key}`,
      };
    }

    if (name === "pause" || name === "resume" || name === "cancel") {
      const { taskKey } = payload as TaskKeyPayload;
      const exists = this.state.tasks.some((t) => t.key === taskKey);
      if (!exists) {
        return { ok: false, op: name, taskKey, message: `Task not found: ${taskKey}` };
      }
      this.state.tasks = this.state.tasks.map((t) => {
        if (t.key !== taskKey) return t;
        if (name === "pause") {
          return { ...t, paused: true, phase: "paused", updatedAt: now };
        }
        if (name === "resume") {
          return { ...t, paused: false, phase: "running", updatedAt: now };
        }
        return { ...t, paused: false, phase: "cancelled", updatedAt: now };
      });
      return {
        ok: true,
        op: name,
        result: { key: taskKey },
        text: `${name} applied to ${taskKey}`,
        taskKey,
        message: `${name} applied to ${taskKey}`,
      };
    }

    if (name === "tell" || name === "steer" || name === "message") {
      const p = payload as TellPayload & Partial<SteerOrMessagePayload>;
      const threadId = p.threadId;
      const text = p.text;
      if (!threadId || !this.state.transcripts[threadId]) {
        return { ok: false, op: name, threadId, message: "Thread not found" };
      }
      const transcript = this.state.transcripts[threadId]!;
      transcript.entries = [
        ...transcript.entries,
        {
          id: `m-user-${Date.now()}`,
          timestamp: now,
          kind: "user",
          author: "You",
          content: text,
        },
      ];
      this.state.threads = this.state.threads.map((th) =>
        th.id === threadId
          ? { ...th, updatedAt: now, lastMessagePreview: text }
          : th,
      );
      return {
        ok: true,
        op: name,
        result: { threadId },
        text: "Message delivered",
        threadId,
        message: "Message delivered",
      };
    }

    if (name === "swap-thread") {
      const p = payload as {
        threadId?: string;
        thread?: string;
        taskKey?: string;
        task?: string;
        role?: string;
        model?: string;
        provider?: string;
        reason?: string;
      };
      const targetThread = p.threadId ?? p.thread;
      const targetTask = p.taskKey ?? p.task;
      if (targetThread && targetTask) {
        return {
          ok: false,
          op: name,
          message: "Specify either task or thread for swap-thread, not both",
        };
      }
      const validRoles = new Set(["worker", "respondent", "orchestrator", "delegate", "lead"]);
      if (p.role && !validRoles.has(p.role)) {
        return {
          ok: false,
          op: name,
          message: `Unsupported swap-thread role: ${p.role}`,
        };
      }
      const targetId =
        targetThread ??
        this.state.threads.find((th) => th.taskKey === targetTask)?.id;
      if (!targetId || !p.model) {
        return { ok: false, op: name, message: "Thread and model are required" };
      }
      this.state.threads = this.state.threads.map((th) =>
        th.id === targetId ? { ...th, model: p.model!, updatedAt: now } : th,
      );
      const transcript = this.state.transcripts[targetId];
      if (transcript) {
        transcript.model = p.model;
        transcript.entries = [
          ...transcript.entries,
          {
            id: `m-swap-${Date.now()}`,
            timestamp: now,
            kind: "system",
            author: "Factory",
            content: `Swapped model to ${p.provider ? `${p.provider}/` : ""}${p.model}${p.reason ? ` (${p.reason})` : ""}.`,
          },
        ];
      }
      return {
        ok: true,
        op: name,
        result: { threadId: targetId, model: p.model },
        text: `Swapped thread to ${p.model}`,
        threadId: targetId,
        taskKey: targetTask,
        message: `Swapped thread to ${p.model}`,
      };
    }

    return {
      ok: false,
      op: name,
      message: `Operation "${name}" is not supported in demo mode`,
    };
  }
}

export const DEMO_BASE_TIME = BASE_TIME;
