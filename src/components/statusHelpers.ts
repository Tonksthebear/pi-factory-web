import type { TaskPhase, TaskSummary, ThreadStatus } from "../api";
import type { BadgeVariant } from "./ui/Badge";

export type WorkFilter = "active" | "queued" | "done" | "all";

export function taskChipGlyph(phase: TaskPhase, paused: boolean): "●" | "◐" | "✓" {
  if (phase === "done") return "✓";
  if (paused || phase === "queued" || phase === "paused" || phase === "blocked" || phase === "cancelled") {
    return "◐";
  }
  return "●";
}

export function taskChipColorClass(phase: TaskPhase, paused: boolean): string {
  if (phase === "done") return "text-[var(--success)]";
  if (paused || phase === "paused" || phase === "blocked") return "text-[var(--warning)]";
  if (phase === "queued" || phase === "cancelled") return "text-[var(--text-subtle)]";
  return "text-[var(--accent)]";
}

export function phaseBadgeVariant(phase: TaskPhase, paused: boolean): BadgeVariant {
  if (paused || phase === "paused" || phase === "blocked") return "warning";
  if (phase === "done") return "success";
  if (phase === "running" || phase === "active" || phase === "review") return "accent";
  if (phase === "cancelled") return "danger";
  return "muted";
}

export function threadStatusVariant(status: ThreadStatus): BadgeVariant {
  switch (status) {
    case "running":
      return "accent";
    case "waiting":
      return "warning";
    case "error":
      return "danger";
    case "completed":
      return "success";
    default:
      return "muted";
  }
}

export function matchesWorkFilter(task: TaskSummary, filter: WorkFilter): boolean {
  if (filter === "all") return true;
  if (filter === "active") {
    return (
      !task.paused &&
      (task.phase === "active" || task.phase === "running" || task.phase === "review")
    );
  }
  if (filter === "queued") {
    return task.paused || task.phase === "queued" || task.phase === "paused" || task.phase === "blocked";
  }
  return task.phase === "done" || task.phase === "cancelled";
}

export function isRunningTask(task: TaskSummary): boolean {
  return (
    !task.paused &&
    task.kind !== "goal" &&
    (task.phase === "running" || task.phase === "review")
  );
}
