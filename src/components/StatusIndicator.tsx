import {
  IconAlertCircle,
  IconCircleCheck,
  IconCircleX,
  IconClock,
  IconGitMerge,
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
  | "cancelled";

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
};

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
  if (task.paused || task.phase === "paused") return "paused";

  const raw = (task.rawPhase ?? "").trim().toLowerCase();
  const stage = (task.stage ?? "").trim().toLowerCase();

  if (raw === "shaping" || stage.includes("shap")) return "shaping";
  if (raw === "merging" || stage.includes("merg")) return "merging";
  if (
    raw === "gating" ||
    task.phase === "review" ||
    stage.includes("verif") ||
    stage.includes("review") ||
    stage.includes("gate")
  ) {
    return "gating";
  }
  if (raw === "drafting" || stage === "draft") return "drafting";
  if (
    raw === "building" ||
    task.phase === "running" ||
    task.phase === "active" ||
    stage.includes("build")
  ) {
    return "building";
  }
  if (task.phase === "blocked") return "paused";
  return "queued";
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
  const visualState = explicitState ?? (task ? resolveTaskVisualState(task) : "queued");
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
  dotClass: string;
  textClass: string;
  animClass: string;
  interactive: boolean;
}

const AGENT_STATE_META: Record<AgentVisualState, AgentStateMeta> = {
  active: {
    state: "active",
    label: "Active",
    description: "Agent is actively running and can be steered",
    dotClass: "bg-[var(--info)]",
    textClass: "text-[var(--info)]",
    animClass: "pfw-anim-pulse",
    interactive: true,
  },
  waiting: {
    state: "waiting",
    label: "Waiting",
    description: "Agent is waiting for input or a decision",
    dotClass: "bg-[var(--warning)]",
    textClass: "text-[var(--warning)]",
    animClass: "pfw-anim-pulse",
    interactive: true,
  },
  idle: {
    state: "idle",
    label: "Idle",
    description: "Agent is idle and ready for a message",
    dotClass: "bg-[var(--text-subtle)]",
    textClass: "text-[var(--text-muted)]",
    animClass: "",
    interactive: true,
  },
  retired: {
    state: "retired",
    label: "Retired",
    description: "Agent session finished; transcript is read-only",
    dotClass: "bg-[var(--success)]",
    textClass: "text-[var(--text-subtle)]",
    animClass: "",
    interactive: false,
  },
  error: {
    state: "error",
    label: "Error",
    description: "Agent encountered an error",
    dotClass: "bg-[var(--danger)]",
    textClass: "text-[var(--danger)]",
    animClass: "",
    interactive: true,
  },
};

export function resolveAgentVisualState(status: ThreadStatus): AgentVisualState {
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

export function isAgentInteractive(status: ThreadStatus): boolean {
  return AGENT_STATE_META[resolveAgentVisualState(status)].interactive;
}

export function AgentStatusIndicator({
  status,
  showLabel = true,
  className,
}: {
  status: ThreadStatus;
  showLabel?: boolean;
  className?: string;
}) {
  const visualState = resolveAgentVisualState(status);
  const meta = AGENT_STATE_META[visualState];

  return (
    <span
      title={`${meta.label}: ${meta.description}`}
      aria-label={`Agent status: ${meta.label}`}
      data-agent-status={visualState}
      className={cn("inline-flex items-center gap-1.5 text-[11px] font-medium", meta.textClass, className)}
    >
      <span
        aria-hidden="true"
        className={cn("h-2 w-2 rounded-full shrink-0", meta.dotClass, meta.animClass)}
      />
      {showLabel && <span>{meta.label}</span>}
    </span>
  );
}
