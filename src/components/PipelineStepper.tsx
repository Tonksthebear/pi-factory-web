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

function parseRunMs(iso?: string): number {
  if (!iso) return 0;
  const ts = Date.parse(iso);
  return Number.isFinite(ts) ? ts : 0;
}

/**
 * Unfinished runs have no finishedAt; compare by startedAt first (falling back to
 * finishedAt only if startedAt is missing) and break ties by round descending.
 */
function sortRunsByRecency(runs: GateRun[]): GateRun[] {
  return [...runs].sort((a, b) => {
    const startDiff =
      (parseRunMs(b.startedAt) || parseRunMs(b.finishedAt)) -
      (parseRunMs(a.startedAt) || parseRunMs(a.finishedAt));
    if (startDiff !== 0) return startDiff;
    const endDiff = parseRunMs(b.finishedAt) - parseRunMs(a.finishedAt);
    if (endDiff !== 0) return endDiff;
    return b.round - a.round;
  });
}

function normalizeStageKey(stage?: string): string {
  return (stage ?? "").trim().toLowerCase();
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

function evaluateChecksOutcome(run: GateRun): StepStatus {
  const checks = run.checks;
  if (checks.some((c) => c.outcome === "failed")) return "failed";
  if (checks.some((c) => c.outcome === "running" || c.outcome === "pending")) return "active";
  if (checks.length > 0 && checks.every((c) => c.outcome === "passed" || c.outcome === "skipped")) {
    return "passed";
  }
  return "active";
}

function evaluateReviewsOutcome(run: GateRun, checkStatus: StepStatus): StepStatus {
  const reviews = run.reviews;
  if (reviews.some((r) => r.outcome === "changes_requested")) return "failed";
  if (reviews.length > 0 && reviews.every((r) => r.outcome === "approved")) return "passed";
  if (reviews.some((r) => r.outcome === "running")) return "active";
  return checkStatus === "passed" ? "active" : "upcoming";
}

export function computePipelineSteps(detail: TaskDetail): PipelineStep[] {
  const execPhase = resolveExecutionPhase(detail);
  const runsByRecency = sortRunsByRecency(detail.gateRuns);
  const currentStageKey = normalizeStageKey(detail.stage);

  // Identify the current run for the current stage first before inspecting results
  const currentStageRun = currentStageKey
    ? runsByRecency.find((r) => normalizeStageKey(r.stage) === currentStageKey)
    : runsByRecency[0];
  const latestRun = currentStageRun ?? runsByRecency[0];

  if (execPhase === "done") {
    return makeSteps("passed", "passed", "passed", "passed", "passed");
  }

  if (execPhase === "cancelled") {
    if (!latestRun) {
      return makeSteps("upcoming", "upcoming", "upcoming", "upcoming", "upcoming");
    }
    const latestChecksRun = runsByRecency.find((r) => r.checks.length > 0);
    const latestReviewsRun = runsByRecency.find((r) => r.reviews.length > 0);
    const checkStatus: StepStatus = latestChecksRun
      ? evaluateChecksOutcome(latestChecksRun) === "active"
        ? "upcoming"
        : evaluateChecksOutcome(latestChecksRun)
      : latestReviewsRun
        ? "passed"
        : "upcoming";
    const reviewStatus: StepStatus = latestReviewsRun
      ? evaluateReviewsOutcome(latestReviewsRun, checkStatus) === "active"
        ? "upcoming"
        : evaluateReviewsOutcome(latestReviewsRun, checkStatus)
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
    const isReviewStage =
      currentStageKey.includes("review") && !currentStageKey.includes("check");

    // If the current stage's latest retry is running with no results yet, do not fall back to an older retry's outcome
    if (
      latestRun &&
      (latestRun.status === "running" || latestRun.status === "pending") &&
      latestRun.checks.length === 0 &&
      latestRun.reviews.length === 0
    ) {
      if (isReviewStage) {
        return makeSteps("passed", "passed", "passed", "active", "upcoming");
      }
      return makeSteps("passed", "passed", "active", "upcoming", "upcoming");
    }

    // For a separate review stage, pull checks from the latest checks stage run if the review run itself has no checks
    const latestRunStageKey = normalizeStageKey(latestRun?.stage);
    const checksRun =
      latestRun && latestRun.checks.length > 0
        ? latestRun
        : runsByRecency.find(
            (r) =>
              r.checks.length > 0 &&
              normalizeStageKey(r.stage) !== latestRunStageKey,
          );
    const reviewsRun =
      latestRun && latestRun.reviews.length > 0
        ? latestRun
        : runsByRecency.find(
            (r) =>
              r.reviews.length > 0 &&
              normalizeStageKey(r.stage) !== latestRunStageKey,
          );

    const checkStatus: StepStatus = checksRun
      ? evaluateChecksOutcome(checksRun)
      : reviewsRun || isReviewStage
        ? "passed"
        : "active";

    const reviewStatus: StepStatus = reviewsRun
      ? evaluateReviewsOutcome(reviewsRun, checkStatus)
      : checkStatus === "passed"
        ? "active"
        : "upcoming";

    return makeSteps("passed", "passed", checkStatus, reviewStatus, "upcoming");
  }

  // Building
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
