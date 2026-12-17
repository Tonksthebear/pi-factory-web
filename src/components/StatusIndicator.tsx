import {
  IconAlertCircle,
  IconAlertTriangle,
  IconCircleCheck,
  IconCircleDashed,
  IconCircleX,
  IconClock,
  IconClockHour4,
  IconGitMerge,
  IconHelpCircle,
  IconLoader2,
  IconPlayerPause,
  IconShieldCheck,
  IconSparkles,
} from "@tabler/icons-react";
import type { TaskPhase, TaskSummary, ThreadStatus } from "../api";
import { cn } from "../lib/utils";

export type TaskVisualState =
  | "shaping"
  | "building"
  | "gating"
  | "merging"
  | "needs-you"
  | "paused"
  | "queued"
  | "drafting"
  | "done"
  | "cancelled"
  | "unknown";

export interface TaskStateMeta {
  state: TaskVisualState;
  label: string;
  description: string;
  colorClass: string;
  bgClass: string;
  animClass: string;
}

const TASK_STATE_META: Record<TaskVisualState, TaskStateMeta> = {
  shaping: {
    state: "shaping",
    label: "Shaping",
    description: "Orchestrator is shaping this task into a brief and acceptance criteria",
    colorClass: "text-[var(--accent-text)]",
    bgClass: "bg-[var(--accent-soft)]",
    animClass: "pfw-anim-sparkle",
  },
  building: {
    state: "building",
    label: "Building",
    description: "Builder agent is actively implementing this task",
    colorClass: "text-[var(--info)]",
    bgClass: "bg-[var(--info-soft)]",
    animClass: "pfw-anim-spin",
  },
  gating: {
    state: "gating",
    label: "In review",
    description: "Running automated checks and independent review",
    colorClass: "text-[var(--warning)]",
    bgClass: "bg-[var(--warning-soft)]",
    animClass: "pfw-anim-pulse",
  },
  merging: {
    state: "merging",
    label: "Merging",
    description: "Checks and review passed; merging into the base branch",
    colorClass: "text-[var(--teal)]",
    bgClass: "bg-[var(--teal-soft)]",
    animClass: "pfw-anim-pulse",
  },
  "needs-you": {
    state: "needs-you",
    label: "Needs you",
    description: "Waiting on your decision or approval card",
    colorClass: "text-[var(--warning)]",
    bgClass: "bg-[var(--warning-soft)]",
    animClass: "pfw-anim-pulse",
  },
  paused: {
    state: "paused",
    label: "Paused",
    description: "Paused and will not advance until resumed",
    colorClass: "text-[var(--text-muted)]",
    bgClass: "bg-[var(--surface-muted)]",
    animClass: "",
  },
  queued: {
    state: "queued",
    label: "Queued",
    description: "Waiting in queue for an available worker or dependency",
    colorClass: "text-[var(--text-subtle)]",
    bgClass: "bg-[var(--surface-muted)]",
    animClass: "",
  },
  drafting: {
    state: "drafting",
    label: "Draft",
    description: "Saved as a draft and not started yet",
    colorClass: "text-[var(--text-subtle)]",
    bgClass: "bg-[var(--surface-muted)]",
    animClass: "",
  },
  done: {
    state: "done",
    label: "Done",
    description: "Completed and merged",
    colorClass: "text-[var(--success)]",
    bgClass: "bg-[var(--success-soft)]",
    animClass: "",
  },
  cancelled: {
    state: "cancelled",
    label: "Cancelled",
    description: "Cancelled and will not be worked on",
    colorClass: "text-[var(--text-subtle)]",
    bgClass: "bg-[var(--surface-muted)]",
    animClass: "",
  },
  unknown: {
    state: "unknown",
    label: "Unknown",
    description: "Current state has not been loaded yet",
    colorClass: "text-[var(--text-subtle)]",
    bgClass: "bg-[var(--surface-muted)]",
    animClass: "",
  },
};

export type ExecutionPhase =
  | "shaping"
  | "drafting"
  | "queued"
  | "building"
  | "gating"
  | "merging"
  | "done"
  | "cancelled";

/**
 * Shared phase/stage interpretation used by both TaskStatusIndicator and PipelineStepper
 * so the badge and pipeline stepper never disagree on the underlying execution phase,
 * even when a task is paused or has an open human card.
 */
export function resolveExecutionPhase(
  task: Pick<TaskSummary, "phase" | "paused"> & {
    rawPhase?: string;
    stage?: string;
  },
): ExecutionPhase {
  if (task.phase === "done") return "done";
  if (task.phase === "cancelled") return "cancelled";

  const raw = (task.rawPhase ?? "").trim().toLowerCase();
  const stage = (task.stage ?? "").trim().toLowerCase();

  // Explicit non-paused rawPhase takes precedence over stage label
  if (raw === "shaping") return "shaping";
  if (raw === "drafting") return "drafting";
  if (raw === "merging") return "merging";
  if (raw === "gating") return "gating";
  if (raw === "building" || raw === "working" || raw === "acting") return "building";
  if (raw === "queued") return "queued";

  // Normalized phase takes precedence over stage label
  if (task.phase === "queued") {
    if (stage.includes("shap")) return "shaping";
    if (stage === "draft") return "drafting";
    return "queued";
  }
  if (task.phase === "review") return "gating";

  // When paused/blocked (or running/active without a more specific rawPhase), preserve the underlying stage
  if (stage.includes("shap")) return "shaping";
  if (stage === "draft") return "drafting";
  if (stage.includes("merg")) return "merging";
  if (stage.includes("verif") || stage.includes("gate") || stage.includes("review")) {
    return "gating";
  }
  if (task.phase === "running" || task.phase === "active" || stage.includes("build")) {
    return "building";
  }
  if (stage.includes("plan") || task.phase === "paused" || task.phase === "blocked") {
    return "building";
  }

  return "queued";
}

export function resolveTaskVisualState(
  task: Pick<TaskSummary, "phase" | "paused"> & {
    rawPhase?: string;
    stage?: string;
    openCardCount?: number;
  },
): TaskVisualState {
  if (task.phase === "done") return "done";
  if (task.phase === "cancelled") return "cancelled";
  if ((task.openCardCount ?? 0) > 0) return "needs-you";
  if (task.paused || task.phase === "paused" || task.phase === "blocked") return "paused";
  return resolveExecutionPhase(task);
}

export function getTaskStateMeta(state: TaskVisualState): TaskStateMeta {
  return TASK_STATE_META[state];
}

export function isCompletedPhase(phase: TaskPhase): boolean {
  return phase === "done" || phase === "cancelled";
}

function renderTaskIcon(state: TaskVisualState, size: number, animClass: string) {
  const iconClass = cn("shrink-0", animClass);
  switch (state) {
    case "shaping":
      return <IconSparkles size={size} className={iconClass} aria-hidden="true" />;
    case "building":
      return <IconLoader2 size={size} className={iconClass} aria-hidden="true" />;
    case "gating":
      return <IconShieldCheck size={size} className={iconClass} aria-hidden="true" />;
    case "merging":
      return <IconGitMerge size={size} className={iconClass} aria-hidden="true" />;
    case "needs-you":
      return <IconAlertCircle size={size} className={iconClass} aria-hidden="true" />;
    case "paused":
      return <IconPlayerPause size={size} className={iconClass} aria-hidden="true" />;
    case "drafting":
    case "queued":
      return <IconClock size={size} className={iconClass} aria-hidden="true" />;
    case "done":
      return <IconCircleCheck size={size} className={iconClass} aria-hidden="true" />;
    case "cancelled":
      return <IconCircleX size={size} className={iconClass} aria-hidden="true" />;
    case "unknown":
      return <IconHelpCircle size={size} className={iconClass} aria-hidden="true" />;
  }
}

export interface TaskStatusIndicatorProps {
  task?: Pick<TaskSummary, "phase" | "paused"> & {
    rawPhase?: string;
    stage?: string;
    openCardCount?: number;
  };
  state?: TaskVisualState;
  compact?: boolean;
  size?: number;
  className?: string;
  tooltipSuffix?: string;
}

export function TaskStatusIndicator({
  task,
  state: explicitState,
  compact = false,
  size = 13,
  className,
  tooltipSuffix,
}: TaskStatusIndicatorProps) {
  const visualState = explicitState ?? (task ? resolveTaskVisualState(task) : "unknown");
  const meta = TASK_STATE_META[visualState];
  const tooltip = tooltipSuffix
    ? `${meta.label} — ${tooltipSuffix}`
    : `${meta.label}: ${meta.description}`;

  if (compact) {
    return (
      <span
        role="img"
        aria-label={meta.label}
        title={tooltip}
        data-status={visualState}
        className={cn("inline-flex items-center justify-center shrink-0", meta.colorClass, className)}
      >
        {renderTaskIcon(visualState, size, meta.animClass)}
      </span>
    );
  }

  return (
    <span
      title={tooltip}
      aria-label={`Status: ${meta.label}`}
      data-status={visualState}
      className={cn(
        "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium leading-tight whitespace-nowrap",
        meta.bgClass,
        meta.colorClass,
        className,
      )}
    >
      {renderTaskIcon(visualState, size, meta.animClass)}
      <span>{meta.label}</span>
    </span>
  );
}

export type AgentVisualState = "active" | "waiting" | "idle" | "retired" | "error";

interface AgentStateMeta {
  state: AgentVisualState;
  label: string;
  description: string;
  textClass: string;
  animClass: string;
  interactive: boolean;
}

const AGENT_STATE_META: Record<AgentVisualState, AgentStateMeta> = {
  active: {
    state: "active",
    label: "Active",
    description: "Agent is actively running and can be steered",
    textClass: "text-[var(--info)]",
    animClass: "pfw-anim-spin",
    interactive: true,
  },
  waiting: {
    state: "waiting",
    label: "Waiting",
    description: "Agent is waiting for input or a decision",
    textClass: "text-[var(--warning)]",
    animClass: "pfw-anim-pulse",
    interactive: true,
  },
  idle: {
    state: "idle",
    label: "Idle",
    description: "Agent is idle and ready for a message",
    textClass: "text-[var(--text-muted)]",
    animClass: "",
    interactive: true,
  },
  retired: {
    state: "retired",
    label: "Retired",
    description: "Agent session finished; transcript is read-only",
    textClass: "text-[var(--success)]",
    animClass: "",
    interactive: false,
  },
  error: {
    state: "error",
    label: "Error",
    description: "Agent encountered an error",
    textClass: "text-[var(--danger)]",
    animClass: "",
    interactive: true,
  },
};

export function resolveAgentVisualState(status: ThreadStatus, retired?: boolean): AgentVisualState {
  if (retired) return "retired";
  switch (status) {
    case "running":
      return "active";
    case "waiting":
      return "waiting";
    case "completed":
      return "retired";
    case "error":
      return "error";
    default:
      return "idle";
  }
}

export function isAgentInteractive(status: ThreadStatus, retired?: boolean): boolean {
  return AGENT_STATE_META[resolveAgentVisualState(status, retired)].interactive;
}

function renderAgentIcon(state: AgentVisualState, size: number, animClass: string) {
  const iconClass = cn("shrink-0", animClass);
  switch (state) {
    case "active":
      return <IconLoader2 size={size} className={iconClass} aria-hidden="true" />;
    case "waiting":
      return <IconClockHour4 size={size} className={iconClass} aria-hidden="true" />;
    case "idle":
      return <IconCircleDashed size={size} className={iconClass} aria-hidden="true" />;
    case "retired":
      return <IconCircleCheck size={size} className={iconClass} aria-hidden="true" />;
    case "error":
      return <IconAlertTriangle size={size} className={iconClass} aria-hidden="true" />;
  }
}

export function AgentStatusIndicator({
  status,
  retired,
  showLabel = true,
  size = 12,
  className,
}: {
  status: ThreadStatus;
  retired?: boolean;
  showLabel?: boolean;
  size?: number;
  className?: string;
}) {
  const visualState = resolveAgentVisualState(status, retired);
  const meta = AGENT_STATE_META[visualState];

  return (
    <span
      title={`${meta.label}: ${meta.description}`}
      aria-label={`Agent status: ${meta.label}`}
      data-agent-status={visualState}
      className={cn("inline-flex items-center gap-1 text-[11px] font-medium", meta.textClass, className)}
    >
      {renderAgentIcon(visualState, size, meta.animClass)}
      {showLabel && <span>{meta.label}</span>}
    </span>
  );
}
