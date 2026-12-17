import {
  IconArrowLeft,
  IconArrowRight,
  IconCheck,
  IconChevronRight,
  IconCircleDashed,
  IconClock,
  IconCpu,
  IconGitBranch,
  IconHome,
  IconLock,
  IconMessageCircle,
  IconPlayerPause,
  IconPlayerPlay,
  IconShieldCheck,
  IconTerminal2,
  IconX,
} from "@tabler/icons-react";
import { useMemo, useState } from "react";
import {
  isPersonHeldCard,
  useTaskDetail,
  type CardItem,
  type CheckOutcome,
  type CriterionStatus,
  type ProjectSummary,
  type TaskDetail,
  type TaskPhase,
  type TaskSummary,
  type ThreadSummary,
} from "../api";
import { formatDurationMs, formatShortTime, formatTokens } from "../lib/format";
import { cn } from "../lib/utils";
import {
  AgentStatusIndicator,
  isAgentInteractive,
  TaskStatusIndicator,
} from "./StatusIndicator";
import { Badge } from "./ui/Badge";
import { Button } from "./ui/Button";
import { TabsList, TabsPanel, TabsRoot, TabsTab } from "./ui/Tabs";

export interface TaskDashboardProps {
  taskKey: string;
  projects: ProjectSummary[];
  allTasks: TaskSummary[];
  allThreads: ThreadSummary[];
  selectedThreadId: string | null;
  busyCardIds: Readonly<Record<string, boolean>>;
  onGoHome: () => void;
  onSelectProject: (projectId: string) => void;
  onBack: () => void;
  onSelectTask: (taskKey: string) => void;
  onOpenThread: (threadId: string, thread?: ThreadSummary) => void;
  onDecideCard: (card: CardItem, optionId: string) => void;
  onTogglePause: (taskKey: string, paused: boolean) => void;
}

type DashboardSubTab = "overview" | "checks" | "related" | "activity";

export type StepStatus = "passed" | "active" | "failed" | "upcoming";

export interface PipelineStep {
  id: string;
  label: string;
  status: StepStatus;
}

export function computePipelineSteps(detail: TaskDetail): PipelineStep[] {
  const raw = (detail.rawPhase ?? "").trim().toLowerCase();
  const stageLower = (detail.stage ?? "").trim().toLowerCase();
  const sortedRuns = [...detail.gateRuns].sort((a, b) => b.round - a.round);
  const latestRun = sortedRuns[0];

  const hasChecks = (latestRun?.checks.length ?? 0) > 0;
  const hasReviews = (latestRun?.reviews.length ?? 0) > 0;
  const checksPassed = hasChecks && latestRun!.checks.every((c) => c.outcome === "passed");
  const checksFailed = hasChecks && latestRun!.checks.some((c) => c.outcome === "failed");
  const reviewApproved = hasReviews && latestRun!.reviews.every((r) => r.outcome === "approved");
  const reviewFailed = hasReviews && latestRun!.reviews.some((r) => r.outcome === "changes_requested");

  const makeSteps = (
    shaping: StepStatus,
    build: StepStatus,
    checks: StepStatus,
    review: StepStatus,
    merge: StepStatus,
  ): PipelineStep[] => [
    { id: "shaping", label: "Shaping", status: shaping },
    { id: "build", label: "Build", status: build },
    { id: "checks", label: "Checks", status: checks },
    { id: "review", label: "Review", status: review },
    { id: "merge", label: "Merge", status: merge },
  ];

  if (detail.phase === "done") {
    return makeSteps("passed", "passed", "passed", "passed", "passed");
  }

  if (detail.phase === "cancelled") {
    if (!latestRun) {
      return makeSteps("upcoming", "upcoming", "upcoming", "upcoming", "upcoming");
    }
    const checkStatus: StepStatus = hasChecks
      ? checksFailed
        ? "failed"
        : checksPassed
          ? "passed"
          : "upcoming"
      : hasReviews
        ? "passed"
        : "upcoming";
    const reviewStatus: StepStatus = hasReviews
      ? reviewFailed
        ? "failed"
        : reviewApproved
          ? "passed"
          : "upcoming"
      : "upcoming";
    return makeSteps("passed", "passed", checkStatus, reviewStatus, "upcoming");
  }

  // Shaping or drafting phase (independent of open human cards)
  if (
    raw === "shaping" ||
    raw === "drafting" ||
    (detail.phase === "queued" && (stageLower.includes("shap") || stageLower === "draft"))
  ) {
    return makeSteps("active", "upcoming", "upcoming", "upcoming", "upcoming");
  }

  // Queued waiting to start build
  if (detail.phase === "queued") {
    return makeSteps("passed", "upcoming", "upcoming", "upcoming", "upcoming");
  }

  // Merging phase
  if (
    raw === "merging" ||
    ((detail.phase === "running" || detail.phase === "active") && stageLower.includes("merg"))
  ) {
    return makeSteps("passed", "passed", "passed", "passed", "active");
  }

  // Gating / review phase
  const isGating =
    raw === "gating" ||
    detail.phase === "review" ||
    ((detail.phase === "running" || detail.phase === "active") &&
      raw !== "building" &&
      raw !== "working" &&
      raw !== "acting" &&
      (stageLower.includes("verif") || stageLower.includes("review") || stageLower.includes("gate")));

  if (isGating) {
    let checkStatus: StepStatus;
    if (hasChecks) {
      checkStatus = checksFailed ? "failed" : checksPassed ? "passed" : "active";
    } else if (hasReviews) {
      // Review-only gate: checks stage is not blocking/active
      checkStatus = "passed";
    } else {
      checkStatus = "active";
    }

    let reviewStatus: StepStatus;
    if (hasReviews) {
      if (reviewFailed) {
        reviewStatus = "failed";
      } else if (reviewApproved) {
        reviewStatus = "passed";
      } else if (checkStatus === "passed") {
        reviewStatus = "active";
      } else {
        reviewStatus = "upcoming";
      }
    } else {
      reviewStatus = checkStatus === "passed" ? "active" : "upcoming";
    }

    return makeSteps("passed", "passed", checkStatus, reviewStatus, "upcoming");
  }

  // Building / working / active / paused mid-build
  return makeSteps("passed", "active", "upcoming", "upcoming", "upcoming");
}

function normalizeRoleLabel(role: string): string {
  const lower = role.trim().toLowerCase();
  if (lower.includes("orch")) return "Orchestrator";
  if (lower.includes("build") || lower === "worker") return "Builder";
  if (lower.includes("review")) return "Reviewer";
  if (lower.includes("lead") || lower.includes("delegate")) return "Lead";
  return role.charAt(0).toUpperCase() + role.slice(1);
}

function roleSortOrder(role: string): number {
  const lower = role.trim().toLowerCase();
  if (lower.includes("orch")) return 0;
  if (lower.includes("build") || lower === "worker") return 1;
  if (lower.includes("review")) return 2;
  if (lower.includes("lead") || lower.includes("delegate")) return 3;
  return 4;
}

function criterionIcon(status: CriterionStatus) {
  if (status === "passed") return <IconCheck size={14} className="text-[var(--success)]" />;
  if (status === "failed") return <IconX size={14} className="text-[var(--danger)]" />;
  if (status === "in_progress") return <IconClock size={14} className="text-[var(--warning)]" />;
  return <IconCircleDashed size={14} className="text-[var(--text-subtle)]" />;
}

function checkOutcomeVariant(outcome: CheckOutcome) {
  if (outcome === "passed") return "success" as const;
  if (outcome === "failed") return "danger" as const;
  if (outcome === "running") return "accent" as const;
  return "muted" as const;
}

export function TaskDashboard({
  taskKey,
  projects,
  allTasks,
  allThreads,
  selectedThreadId,
  busyCardIds,
  onGoHome,
  onSelectProject,
  onBack,
  onSelectTask,
  onOpenThread,
  onDecideCard,
  onTogglePause,
}: TaskDashboardProps) {
  const { data: detail, isLoading, isError, error } = useTaskDetail(taskKey);
  const [activeTab, setActiveTab] = useState<DashboardSubTab>("overview");

  const projectName = useMemo(() => {
    if (!detail) return "";
    return projects.find((p) => p.id === detail.projectId)?.name ?? detail.projectId;
  }, [detail, projects]);

  const taskAgents = useMemo(() => {
    if (!detail) return [];
    const liveById = new Map(allThreads.map((th) => [th.id, th]));
    const byId = new Map<string, ThreadSummary>();
    for (const thread of detail.threads) {
      const live = liveById.get(thread.id);
      if (live) {
        // Merge live WebSocket updates from bootstrap cache into detail thread entries
        byId.set(thread.id, {
          ...thread,
          status: live.status,
          model: live.model || thread.model,
          inputTokens: live.inputTokens || thread.inputTokens,
          outputTokens: live.outputTokens || thread.outputTokens,
          totalTokens: live.totalTokens || thread.totalTokens,
          updatedAt: live.updatedAt > thread.updatedAt ? live.updatedAt : thread.updatedAt,
          lastMessagePreview: live.lastMessagePreview ?? thread.lastMessagePreview,
        });
      } else {
        byId.set(thread.id, thread);
      }
    }
    for (const thread of allThreads) {
      if (
        thread.taskKey === detail.key ||
        thread.id === detail.activeThreadId ||
        thread.id === detail.orchestratorThreadId
      ) {
        if (!byId.has(thread.id)) {
          byId.set(thread.id, thread);
        }
      }
    }
    return Array.from(byId.values()).sort(
      (a, b) => roleSortOrder(a.role) - roleSortOrder(b.role),
    );
  }, [detail, allThreads]);

  const relatedMap = useMemo(() => {
    type RelatedDepEntry = {
      key: string;
      title: string;
      task?: TaskSummary;
      phase?: TaskPhase;
    };
    if (!detail) {
      return {
        parent: null as TaskSummary | null,
        children: [] as TaskSummary[],
        blockedBy: [] as RelatedDepEntry[],
        unblocks: [] as RelatedDepEntry[],
        siblings: [] as TaskSummary[],
      };
    }
    const taskByKey = new Map(allTasks.map((t) => [t.key, t]));
    const parent = detail.parentKey ? (taskByKey.get(detail.parentKey) ?? null) : null;
    const children =
      detail.children.length > 0
        ? detail.children
        : allTasks.filter((t) => t.parentKey === detail.key);

    const blockedByMap = new Map<string, RelatedDepEntry>();
    const unblocksMap = new Map<string, RelatedDepEntry>();

    for (const dep of detail.dependencies) {
      const target = taskByKey.get(dep.key);
      const entry: RelatedDepEntry = {
        key: dep.key,
        title: target?.title ?? dep.title,
        task: target,
        phase: target?.phase ?? dep.phase,
      };
      if (dep.relation === "blocked_by") {
        blockedByMap.set(dep.key, entry);
      } else {
        unblocksMap.set(dep.key, entry);
      }
    }

    for (const depKey of detail.dependsOn ?? []) {
      if (!blockedByMap.has(depKey)) {
        const target = taskByKey.get(depKey);
        blockedByMap.set(depKey, {
          key: depKey,
          title: target?.title ?? depKey,
          task: target,
          phase: target?.phase,
        });
      }
    }

    for (const other of allTasks) {
      if (other.key !== detail.key && other.dependsOn?.includes(detail.key)) {
        if (!unblocksMap.has(other.key)) {
          unblocksMap.set(other.key, {
            key: other.key,
            title: other.title,
            task: other,
            phase: other.phase,
          });
        }
      }
    }

    const siblings = detail.parentKey
      ? allTasks.filter((t) => t.parentKey === detail.parentKey && t.key !== detail.key)
      : [];

    return {
      parent,
      children,
      blockedBy: Array.from(blockedByMap.values()),
      unblocks: Array.from(unblocksMap.values()),
      siblings,
    };
  }, [detail, allTasks]);

  if (isLoading) {
    return (
      <div className="space-y-4">
        <Button variant="ghost" size="sm" onClick={onBack}>
          <IconArrowLeft size={14} />
          Back
        </Button>
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 text-xs text-[var(--text-muted)]">
          Loading {taskKey}...
        </div>
      </div>
    );
  }

  if (isError || !detail) {
    return (
      <div className="space-y-4">
        <Button variant="ghost" size="sm" onClick={onBack}>
          <IconArrowLeft size={14} />
          Back
        </Button>
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 text-xs text-[var(--danger)]">
          Could not load {taskKey}: {error?.message ?? "Unknown error"}
        </div>
      </div>
    );
  }

  const pipelineSteps = computePipelineSteps(detail);
  const relatedCount =
    (relatedMap.parent ? 1 : 0) +
    relatedMap.children.length +
    relatedMap.blockedBy.length +
    relatedMap.unblocks.length +
    relatedMap.siblings.length;

  return (
    <article aria-label={`Task ${detail.key}`} className="space-y-4 pb-8">
      {/* Breadcrumb & quick controls */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-1 text-xs text-[var(--text-muted)]">
          <button
            type="button"
            onClick={onGoHome}
            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 hover:bg-[var(--surface-muted)] hover:text-[var(--text)] cursor-pointer"
          >
            <IconHome size={13} aria-hidden="true" />
            <span>Home</span>
          </button>
          <IconChevronRight size={12} className="opacity-50" aria-hidden="true" />
          <button
            type="button"
            onClick={() => onSelectProject(detail.projectId)}
            className="rounded px-1.5 py-0.5 hover:bg-[var(--surface-muted)] hover:text-[var(--text)] cursor-pointer"
          >
            {projectName}
          </button>
          <IconChevronRight size={12} className="opacity-50" aria-hidden="true" />
          <span className="font-mono-code font-semibold text-[var(--text)] px-1">
            {detail.key}
          </span>
        </nav>

        <div className="flex items-center gap-2">
          <Button variant="ghost" size="xs" onClick={onBack}>
            <IconArrowLeft size={13} />
            Back
          </Button>
          {detail.phase !== "done" && detail.phase !== "cancelled" && (
            <Button
              variant="outline"
              size="xs"
              onClick={() => onTogglePause(detail.key, detail.paused)}
            >
              {detail.paused ? (
                <>
                  <IconPlayerPlay size={13} />
                  Resume
                </>
              ) : (
                <>
                  <IconPlayerPause size={13} />
                  Pause
                </>
              )}
            </Button>
          )}
        </div>
      </div>

      {/* Task Header + Pipeline Stage Stepper */}
      <header className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 space-y-3.5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono-code text-xs font-semibold text-[var(--accent-text)] bg-[var(--accent-soft)] rounded px-2 py-0.5">
                {detail.key}
              </span>
              <TaskStatusIndicator task={detail} />
              {detail.pipeline && <Badge variant="muted">pipeline: {detail.pipeline}</Badge>}
            </div>

            <h2 className="text-lg font-semibold leading-snug text-[var(--text)]">
              {detail.title}
            </h2>

            {detail.branch && (
              <div className="inline-flex items-center gap-1.5 rounded-md bg-[var(--surface-muted)] px-2 py-1 text-[11px] font-mono-code text-[var(--text-muted)]">
                <IconGitBranch size={12} aria-hidden="true" />
                <span className="break-all">{detail.branch}</span>
              </div>
            )}
          </div>
        </div>

        {/* Pipeline Stage Stepper */}
        <ol
          aria-label="Pipeline stages"
          className="flex flex-wrap items-center gap-1.5 border-t border-[var(--border)] pt-3"
        >
          {pipelineSteps.map((step, idx) => (
            <li key={step.id} className="flex items-center gap-1.5">
              <span
                data-stage-status={step.status}
                className={cn(
                  "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-medium",
                  step.status === "passed" && "bg-[var(--success-soft)] text-[var(--success)]",
                  step.status === "active" && "bg-[var(--accent-soft)] text-[var(--accent-text)] ring-1 ring-[var(--accent)]/40",
                  step.status === "failed" && "bg-[var(--danger-soft)] text-[var(--danger)]",
                  step.status === "upcoming" && "bg-[var(--surface-muted)] text-[var(--text-subtle)]",
                )}
              >
                {step.status === "passed" && <IconCheck size={11} aria-hidden="true" />}
                {step.status === "failed" && <IconX size={11} aria-hidden="true" />}
                {step.status === "active" && (
                  <span className="h-1.5 w-1.5 rounded-full bg-current pfw-anim-pulse" aria-hidden="true" />
                )}
                <span>{step.label}</span>
              </span>
              {idx < pipelineSteps.length - 1 && (
                <IconArrowRight size={11} className="text-[var(--text-subtle)] opacity-60" aria-hidden="true" />
              )}
            </li>
          ))}
        </ol>
      </header>

      {/* Top Agents Strip — immediately visible, never buried */}
      <section
        aria-label="Task agents"
        className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3.5"
      >
        <div className="mb-2 flex items-center justify-between">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-subtle)]">
            Agents ({taskAgents.length})
          </h3>
          <span className="text-[11px] text-[var(--text-subtle)]">
            Click an agent to open its thread console
          </span>
        </div>

        {taskAgents.length === 0 ? (
          <p className="text-xs text-[var(--text-muted)]">
            No agent sessions attached to this task yet.
          </p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {taskAgents.map((thread) => {
              const roleLabel = normalizeRoleLabel(thread.role);
              const interactive = isAgentInteractive(thread.status);
              const isSelected = selectedThreadId === thread.id;
              return (
                <button
                  key={thread.id}
                  type="button"
                  onClick={() => onOpenThread(thread.id, thread)}
                  aria-pressed={isSelected}
                  title={`${thread.title} · ${thread.model} · ${interactive ? "Click to talk" : "Read-only transcript"}`}
                  className={cn(
                    "group flex items-center gap-2.5 rounded-xl border px-3 py-2 text-left transition-colors cursor-pointer",
                    isSelected
                      ? "border-[var(--accent)] bg-[var(--accent-soft)]/50 ring-1 ring-[var(--accent)]/30"
                      : "border-[var(--border)] bg-[var(--bg)]/60 hover:border-[var(--border-strong)] hover:bg-[var(--surface-muted)]/70",
                  )}
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-1.5">
                      <Badge variant={interactive ? "accent" : "muted"}>{roleLabel}</Badge>
                      <AgentStatusIndicator status={thread.status} />
                    </div>
                    <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
                      <IconCpu size={11} className="shrink-0 opacity-70" aria-hidden="true" />
                      <span className="truncate max-w-[140px]">{thread.model}</span>
                      <span className="text-[var(--text-subtle)]">·</span>
                      <span className="shrink-0">{formatTokens(thread.totalTokens)}</span>
                    </div>
                  </div>
                  <span
                    className={cn(
                      "ml-1 inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium shrink-0",
                      interactive
                        ? "bg-[var(--accent-soft)] text-[var(--accent-text)] group-hover:bg-[var(--accent)] group-hover:text-white transition-colors"
                        : "bg-[var(--surface-muted)] text-[var(--text-subtle)]",
                    )}
                  >
                    {interactive ? (
                      <>
                        <IconMessageCircle size={12} aria-hidden="true" />
                        <span>Talk</span>
                      </>
                    ) : (
                      <>
                        <IconLock size={11} aria-hidden="true" />
                        <span>Read-only</span>
                      </>
                    )}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* Top Sub-tabs */}
      <TabsRoot
        value={activeTab}
        onValueChange={(val) => setActiveTab(val as DashboardSubTab)}
        className="space-y-4"
      >
        <TabsList aria-label="Task dashboard sections" className="w-full justify-start overflow-x-auto">
          <TabsTab value="overview">
            Overview
            {detail.openCards.filter(isPersonHeldCard).length > 0 && (
              <Badge variant="warning">{detail.openCards.filter(isPersonHeldCard).length}</Badge>
            )}
          </TabsTab>
          <TabsTab value="checks">
            Checks &amp; Reviews
            <span className="text-[11px] opacity-70">{detail.gateRuns.length}</span>
          </TabsTab>
          <TabsTab value="related">
            Related Tasks
            <span className="text-[11px] opacity-70">{relatedCount}</span>
          </TabsTab>
          <TabsTab value="activity">
            Activity
            <span className="text-[11px] opacity-70">{detail.recentEvents.length}</span>
          </TabsTab>
        </TabsList>

        {/* Overview Tab */}
        <TabsPanel value="overview" className="space-y-4">
          {detail.openCards.length > 0 && (
            <section className="space-y-2.5">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-subtle)]">
                Open cards ({detail.openCards.length})
              </h3>
              {detail.openCards.map((card) => {
                const personHeld = isPersonHeldCard(card);
                return (
                  <div
                    key={card.id}
                    className={cn(
                      "rounded-xl border bg-[var(--surface)] p-4",
                      personHeld ? "border-[var(--warning)]/40" : "border-[var(--border)]",
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <h4 className="text-sm font-semibold text-[var(--text)] truncate">
                          {card.title}
                        </h4>
                        <Badge variant={personHeld ? "warning" : "muted"}>
                          {personHeld ? "Needs you" : `Held by ${card.holder}`}
                        </Badge>
                      </div>
                      {card.threadId && (
                        <Button variant="ghost" size="xs" onClick={() => onOpenThread(card.threadId!)}>
                          <IconTerminal2 size={12} />
                          Thread
                        </Button>
                      )}
                    </div>
                    <p className="mt-1 text-xs text-[var(--text-muted)]">{card.question}</p>
                    {personHeld && card.options.length > 0 && (
                      <div className="mt-3 flex flex-wrap gap-2">
                        {card.options.map((option) => (
                          <Button
                            key={option.id}
                            variant={option.suggested ? "primary" : "outline"}
                            size="sm"
                            disabled={Boolean(busyCardIds[card.id])}
                            onClick={() => onDecideCard(card, option.id)}
                          >
                            {option.label}
                          </Button>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </section>
          )}

          <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-subtle)]">
              Brief
            </h3>
            <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-relaxed text-[var(--text)]">
              {detail.brief}
            </p>
            {detail.request && detail.request !== detail.brief && (
              <div className="mt-3 rounded-lg bg-[var(--surface-muted)] p-3">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-subtle)]">
                  Original request
                </div>
                <p className="mt-1 whitespace-pre-wrap break-words text-xs text-[var(--text-muted)]">
                  {detail.request}
                </p>
              </div>
            )}
          </section>

          <section
            aria-labelledby="acceptance-criteria-heading"
            className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4"
          >
            <h3
              id="acceptance-criteria-heading"
              className="text-xs font-semibold uppercase tracking-wider text-[var(--text-subtle)]"
            >
              Acceptance criteria ({detail.acceptanceCriteria.length})
            </h3>
            {detail.acceptanceCriteria.length === 0 ? (
              <p className="mt-2 text-xs text-[var(--text-muted)]">
                No acceptance criteria recorded yet.
              </p>
            ) : (
              <ol aria-label="Acceptance criteria" className="mt-3 space-y-2.5">
                {detail.acceptanceCriteria.map((criterion) => (
                  <li
                    key={criterion.number}
                    className="rounded-lg border border-[var(--border)] bg-[var(--bg)]/50 p-3"
                  >
                    <div className="flex items-start gap-2.5">
                      <span className="mt-0.5 shrink-0">{criterionIcon(criterion.status)}</span>
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-medium text-[var(--text)]">
                          <span className="font-mono-code text-[var(--text-subtle)] mr-1.5">
                            #{criterion.number}
                          </span>
                          {criterion.text}
                        </div>
                        {criterion.result && (
                          <p className="mt-1 text-xs text-[var(--text-muted)]">{criterion.result}</p>
                        )}
                        {criterion.evidence && (
                          <details className="mt-2">
                            <summary className="cursor-pointer text-[11px] font-medium text-[var(--accent-text)]">
                              Show evidence
                            </summary>
                            <pre className="mt-1.5 overflow-x-auto rounded-md bg-[var(--surface-muted)] p-2 text-[11px] font-mono-code text-[var(--text-muted)] whitespace-pre-wrap">
                              {criterion.evidence}
                            </pre>
                          </details>
                        )}
                      </div>
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </section>
        </TabsPanel>

        {/* Checks & Reviews Tab */}
        <TabsPanel value="checks" className="space-y-3">
          {detail.gateRuns.length === 0 ? (
            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 text-center text-xs text-[var(--text-muted)]">
              No gate checks or reviews have run yet for {detail.key}.
            </div>
          ) : (
            detail.gateRuns.map((run) => (
              <div
                key={`${run.round}-${run.stage}`}
                className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <IconShieldCheck size={15} className="text-[var(--accent)]" />
                    <span className="text-xs font-semibold text-[var(--text)]">
                      Round {run.round} · {run.stage}
                    </span>
                    <Badge
                      variant={
                        run.status === "passed"
                          ? "success"
                          : run.status === "failed"
                            ? "danger"
                            : "accent"
                      }
                    >
                      {run.status}
                    </Badge>
                  </div>
                  <span className="text-[11px] text-[var(--text-subtle)]">
                    {formatShortTime(run.startedAt)}
                  </span>
                </div>

                {run.checks.length > 0 && (
                  <div className="space-y-1.5">
                    {run.checks.map((check) => (
                      <div
                        key={check.id}
                        className="rounded-lg border border-[var(--border)] bg-[var(--bg)]/50 px-3 py-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <Badge variant={checkOutcomeVariant(check.outcome)}>
                              {check.outcome}
                            </Badge>
                            <span className="text-xs font-medium text-[var(--text)] truncate">
                              {check.name}
                            </span>
                          </div>
                          {check.durationMs !== undefined && (
                            <span className="text-[11px] text-[var(--text-subtle)] shrink-0">
                              {formatDurationMs(check.durationMs)}
                            </span>
                          )}
                        </div>
                        {check.output && (
                          <details className="mt-1.5">
                            <summary className="cursor-pointer text-[11px] text-[var(--text-muted)]">
                              Output ({check.command})
                            </summary>
                            <pre className="mt-1 overflow-x-auto rounded bg-[var(--surface-muted)] p-2 text-[11px] font-mono-code text-[var(--text-muted)] whitespace-pre-wrap">
                              {check.output}
                            </pre>
                          </details>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {run.reviews.length > 0 && (
                  <div className="space-y-1.5">
                    {run.reviews.map((review) => (
                      <div
                        key={review.id}
                        className="rounded-lg border border-[var(--border)] bg-[var(--bg)]/50 px-3 py-2.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-medium text-[var(--text)]">
                            {review.reviewer}
                          </span>
                          <Badge
                            variant={
                              review.outcome === "approved"
                                ? "success"
                                : review.outcome === "changes_requested"
                                  ? "warning"
                                  : "muted"
                            }
                          >
                            {review.outcome.replace("_", " ")}
                          </Badge>
                        </div>
                        <p className="mt-1 text-xs text-[var(--text-muted)]">{review.summary}</p>
                        {review.findings && review.findings.length > 0 && (
                          <ul className="mt-1.5 list-disc pl-4 space-y-0.5 text-xs text-[var(--text-muted)]">
                            {review.findings.map((finding, idx) => (
                              <li key={idx}>{finding}</li>
                            ))}
                          </ul>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {run.questions && run.questions.length > 0 && (
                  <div className="space-y-1.5">
                    {run.questions.map((question) => (
                      <div
                        key={question.id}
                        className="rounded-lg border border-[var(--border)] bg-[var(--bg)]/50 px-3 py-2.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-medium text-[var(--text)]">
                            {question.label} · {question.respondent}
                          </span>
                          <Badge variant="default">human decision: {question.outcome}</Badge>
                        </div>
                        {question.summary && (
                          <p className="mt-1 text-xs text-[var(--text-muted)]">
                            {question.summary}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))
          )}
        </TabsPanel>

        {/* Related Tasks Tab — Visual Relationship Map */}
        <TabsPanel value="related" className="space-y-4">
          {relatedCount === 0 ? (
            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 text-center text-xs text-[var(--text-muted)]">
              No parent goals, child tasks, or dependencies linked to {detail.key}.
            </div>
          ) : (
            <div
              aria-label="Related tasks graph"
              className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 space-y-4"
            >
              {relatedMap.parent && (
                <div>
                  <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-subtle)]">
                    Parent goal
                  </div>
                  <RelatedNodeCard
                    taskKey={relatedMap.parent.key}
                    title={relatedMap.parent.title}
                    task={relatedMap.parent}
                    onSelect={onSelectTask}
                  />
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 md:grid-cols-3 items-start">
                {/* Blocked by column */}
                <div className="space-y-2">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-subtle)]">
                    Blocked by ({relatedMap.blockedBy.length})
                  </div>
                  {relatedMap.blockedBy.length === 0 ? (
                    <p className="rounded-lg border border-dashed border-[var(--border)] px-3 py-2 text-[11px] text-[var(--text-subtle)]">
                      None
                    </p>
                  ) : (
                    relatedMap.blockedBy.map((dep) => (
                      <RelatedNodeCard
                        key={dep.key}
                        taskKey={dep.key}
                        title={dep.title}
                        task={dep.task}
                        phase={dep.phase}
                        onSelect={onSelectTask}
                      />
                    ))
                  )}
                </div>

                {/* Current task node */}
                <div className="space-y-2">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--accent-text)]">
                    Current task
                  </div>
                  <div className="rounded-xl border-2 border-[var(--accent)] bg-[var(--accent-soft)]/30 p-3 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono-code text-xs font-semibold text-[var(--text)]">
                        {detail.key}
                      </span>
                      <TaskStatusIndicator task={detail} />
                    </div>
                    <p className="text-xs font-medium text-[var(--text)]">{detail.title}</p>
                  </div>
                </div>

                {/* Unblocks column */}
                <div className="space-y-2">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-subtle)]">
                    Unblocks ({relatedMap.unblocks.length})
                  </div>
                  {relatedMap.unblocks.length === 0 ? (
                    <p className="rounded-lg border border-dashed border-[var(--border)] px-3 py-2 text-[11px] text-[var(--text-subtle)]">
                      None
                    </p>
                  ) : (
                    relatedMap.unblocks.map((dep) => (
                      <RelatedNodeCard
                        key={dep.key}
                        taskKey={dep.key}
                        title={dep.title}
                        task={dep.task}
                        phase={dep.phase}
                        onSelect={onSelectTask}
                      />
                    ))
                  )}
                </div>
              </div>

              {relatedMap.children.length > 0 && (
                <div className="border-t border-[var(--border)] pt-3 space-y-2">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-subtle)]">
                    Child tasks ({relatedMap.children.length})
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {relatedMap.children.map((child) => (
                      <RelatedNodeCard
                        key={child.key}
                        taskKey={child.key}
                        title={child.title}
                        task={child}
                        onSelect={onSelectTask}
                      />
                    ))}
                  </div>
                </div>
              )}

              {relatedMap.siblings.length > 0 && (
                <div className="border-t border-[var(--border)] pt-3 space-y-2">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-subtle)]">
                    Siblings ({relatedMap.siblings.length})
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {relatedMap.siblings.map((sibling) => (
                      <RelatedNodeCard
                        key={sibling.key}
                        taskKey={sibling.key}
                        title={sibling.title}
                        task={sibling}
                        onSelect={onSelectTask}
                      />
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </TabsPanel>

        {/* Activity Tab */}
        <TabsPanel value="activity">
          <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-subtle)]">
              Activity timeline
            </h3>
            {detail.recentEvents.length === 0 ? (
              <p className="mt-2 text-xs text-[var(--text-muted)]">No events recorded yet.</p>
            ) : (
              <ul className="mt-3 space-y-2.5">
                {detail.recentEvents.map((ev) => (
                  <li
                    key={ev.id}
                    className="flex items-start justify-between gap-3 border-l-2 border-[var(--border-strong)] pl-3 text-xs"
                  >
                    <span className="text-[var(--text-muted)]">{ev.summary}</span>
                    <span className="shrink-0 text-[11px] text-[var(--text-subtle)]">
                      {formatShortTime(ev.createdAt)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </TabsPanel>
      </TabsRoot>
    </article>
  );
}

function RelatedNodeCard({
  taskKey,
  title,
  task,
  phase,
  onSelect,
}: {
  taskKey: string;
  title: string;
  task?: TaskSummary;
  phase?: TaskPhase;
  onSelect: (taskKey: string) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onSelect(taskKey)}
      className="flex w-full flex-col gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--bg)]/60 p-3 text-left transition-colors hover:border-[var(--accent)] hover:bg-[var(--surface-muted)] cursor-pointer"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono-code text-xs font-semibold text-[var(--text)]">{taskKey}</span>
        {task ? (
          <TaskStatusIndicator task={task} />
        ) : phase ? (
          <TaskStatusIndicator task={{ phase, paused: false }} />
        ) : (
          <TaskStatusIndicator state="unknown" />
        )}
      </div>
      <span className="line-clamp-2 text-xs text-[var(--text-muted)]">{title}</span>
    </button>
  );
}
