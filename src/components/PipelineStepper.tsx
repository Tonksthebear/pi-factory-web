import { IconArrowRight, IconCheck, IconX } from "@tabler/icons-react";
import type { GateRun, TaskDetail } from "../api";
import { cn } from "../lib/utils";
import { resolveExecutionPhase } from "./StatusIndicator";

export type StepStatus = "passed" | "active" | "failed" | "upcoming";

export interface PipelineStep {
  id: string;
  label: string;
  status: StepStatus;
}

function runTimestamp(run: GateRun): number {
  const ts = Date.parse(run.finishedAt ?? run.startedAt);
  return Number.isFinite(ts) ? ts : 0;
}

function sortRunsByRecency(runs: GateRun[]): GateRun[] {
  return [...runs].sort((a, b) => {
    const timeDiff = runTimestamp(b) - runTimestamp(a);
    if (timeDiff !== 0) return timeDiff;
    return b.round - a.round;
  });
}

function makeSteps(
  shaping: StepStatus,
  build: StepStatus,
  checks: StepStatus,
  review: StepStatus,
  merge: StepStatus,
): PipelineStep[] {
  return [
    { id: "shaping", label: "Shaping", status: shaping },
    { id: "build", label: "Build", status: build },
    { id: "checks", label: "Checks", status: checks },
    { id: "review", label: "Review", status: review },
    { id: "merge", label: "Merge", status: merge },
  ];
}

function evaluateChecksStatus(checksRun: GateRun | undefined, hasReviewsRun: boolean): StepStatus {
  if (!checksRun || checksRun.checks.length === 0) {
    return hasReviewsRun ? "passed" : "active";
  }
  const checks = checksRun.checks;
  if (checks.some((c) => c.outcome === "failed")) return "failed";
  if (checks.some((c) => c.outcome === "running" || c.outcome === "pending")) return "active";
  if (checks.every((c) => c.outcome === "passed" || c.outcome === "skipped")) return "passed";
  return "active";
}

function evaluateReviewsStatus(
  reviewsRun: GateRun | undefined,
  checkStatus: StepStatus,
): StepStatus {
  if (!reviewsRun || reviewsRun.reviews.length === 0) {
    return checkStatus === "passed" ? "active" : "upcoming";
  }
  const reviews = reviewsRun.reviews;
  if (reviews.some((r) => r.outcome === "changes_requested")) return "failed";
  if (reviews.every((r) => r.outcome === "approved")) return "passed";
  if (reviews.some((r) => r.outcome === "running")) return "active";
  return checkStatus === "passed" ? "active" : "upcoming";
}

export function computePipelineSteps(detail: TaskDetail): PipelineStep[] {
  const execPhase = resolveExecutionPhase(detail);
  const runsByRecency = sortRunsByRecency(detail.gateRuns);
  const latestChecksRun = runsByRecency.find((r) => r.checks.length > 0);
  const latestReviewsRun = runsByRecency.find((r) => r.reviews.length > 0);
  const hasAnyRun = runsByRecency.length > 0;

  if (execPhase === "done") {
    return makeSteps("passed", "passed", "passed", "passed", "passed");
  }

  if (execPhase === "cancelled") {
    if (!hasAnyRun) {
      return makeSteps("upcoming", "upcoming", "upcoming", "upcoming", "upcoming");
    }
    const checkStatus: StepStatus = latestChecksRun
      ? evaluateChecksStatus(latestChecksRun, Boolean(latestReviewsRun)) === "active"
        ? "upcoming"
        : evaluateChecksStatus(latestChecksRun, Boolean(latestReviewsRun))
      : latestReviewsRun
        ? "passed"
        : "upcoming";
    const reviewStatus: StepStatus = latestReviewsRun
      ? evaluateReviewsStatus(latestReviewsRun, checkStatus) === "active"
        ? "upcoming"
        : evaluateReviewsStatus(latestReviewsRun, checkStatus)
      : "upcoming";
    return makeSteps("passed", "passed", checkStatus, reviewStatus, "upcoming");
  }

  if (execPhase === "shaping" || execPhase === "drafting") {
    return makeSteps("active", "upcoming", "upcoming", "upcoming", "upcoming");
  }

  if (execPhase === "queued") {
    return makeSteps("passed", "upcoming", "upcoming", "upcoming", "upcoming");
  }

  if (execPhase === "merging") {
    return makeSteps("passed", "passed", "passed", "passed", "active");
  }

  if (execPhase === "gating") {
    const checkStatus = evaluateChecksStatus(latestChecksRun, Boolean(latestReviewsRun));
    const reviewStatus = evaluateReviewsStatus(latestReviewsRun, checkStatus);
    return makeSteps("passed", "passed", checkStatus, reviewStatus, "upcoming");
  }

  // Building or paused mid-build
  return makeSteps("passed", "active", "upcoming", "upcoming", "upcoming");
}

export function PipelineStepper({ detail }: { detail: TaskDetail }) {
  const pipelineSteps = computePipelineSteps(detail);

  return (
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
              step.status === "active" &&
                "bg-[var(--accent-soft)] text-[var(--accent-text)] ring-1 ring-[var(--accent)]/40",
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
  );
}
