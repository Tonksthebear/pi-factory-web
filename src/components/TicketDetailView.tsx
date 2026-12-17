import {
  IconArrowLeft,
  IconCheck,
  IconCircleDashed,
  IconClock,
  IconGitBranch,
  IconPlayerPause,
  IconPlayerPlay,
  IconShieldCheck,
  IconTerminal2,
  IconX,
} from "@tabler/icons-react";
import {
  isPersonHeldCard,
  useTaskDetail,
  type CardItem,
  type CriterionStatus,
  type CheckOutcome,
} from "../api";
import { formatDurationMs, formatShortTime, formatTokens } from "../lib/format";
import { cn } from "../lib/utils";
import {
  phaseBadgeVariant,
  taskChipColorClass,
  taskChipGlyph,
  threadStatusVariant,
} from "./statusHelpers";
import { Badge } from "./ui/Badge";
import { Button } from "./ui/Button";

export interface TicketDetailViewProps {
  taskKey: string;
  busyCardIds: Readonly<Record<string, boolean>>;
  onBack: () => void;
  onSelectTask: (taskKey: string) => void;
  onOpenThread: (threadId: string) => void;
  onDecideCard: (card: CardItem, optionId: string) => void;
  onTogglePause: (taskKey: string, paused: boolean) => void;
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

export function TicketDetailView({
  taskKey,
  busyCardIds,
  onBack,
  onSelectTask,
  onOpenThread,
  onDecideCard,
  onTogglePause,
}: TicketDetailViewProps) {
  const { data: detail, isLoading, isError, error } = useTaskDetail(taskKey);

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

  return (
    <article aria-label={`Ticket ${detail.key}`} className="space-y-5 pb-8">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button variant="ghost" size="sm" onClick={onBack}>
          <IconArrowLeft size={14} />
          Back
        </Button>
        <div className="flex items-center gap-2">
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
          {detail.activeThreadId && (
            <Button
              variant="secondary"
              size="xs"
              onClick={() => onOpenThread(detail.activeThreadId!)}
            >
              <IconTerminal2 size={13} />
              Open thread
            </Button>
          )}
        </div>
      </div>

      <header className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono-code text-xs font-semibold text-[var(--accent-text)] bg-[var(--accent-soft)] rounded px-2 py-0.5">
            {detail.key}
          </span>
          <Badge variant={phaseBadgeVariant(detail.phase, detail.paused)}>
            {detail.paused ? "paused" : detail.phase}
          </Badge>
          {detail.stage && <Badge variant="default">stage: {detail.stage}</Badge>}
          {detail.pipeline && <Badge variant="muted">pipeline: {detail.pipeline}</Badge>}
        </div>

        <h2 className="mt-2.5 text-lg font-semibold leading-snug text-[var(--text)]">
          {detail.title}
        </h2>

        {detail.branch && (
          <div className="mt-2 inline-flex items-center gap-1.5 rounded-md bg-[var(--surface-muted)] px-2 py-1 text-[11px] font-mono-code text-[var(--text-muted)]">
            <IconGitBranch size={12} />
            <span className="break-all">{detail.branch}</span>
          </div>
        )}
      </header>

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
          <p className="mt-2 text-xs text-[var(--text-muted)]">No acceptance criteria recorded yet.</p>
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

      {detail.gateRuns.length > 0 && (
        <section className="space-y-2.5">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-subtle)]">
            Gate runs ({detail.gateRuns.length})
          </h3>
          {detail.gateRuns.map((run) => (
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
                        <p className="mt-1 text-xs text-[var(--text-muted)]">{question.summary}</p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
        </section>
      )}

      {(detail.children.length > 0 || detail.dependencies.length > 0) && (
        <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 space-y-3">
          {detail.children.length > 0 && (
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-subtle)]">
                Goal children ({detail.children.length})
              </h3>
              <div className="mt-2 space-y-1.5">
                {detail.children.map((child) => (
                  <button
                    key={child.key}
                    type="button"
                    onClick={() => onSelectTask(child.key)}
                    className="flex w-full items-center justify-between gap-2 rounded-lg border border-[var(--border)] px-3 py-2 text-left text-xs hover:bg-[var(--surface-muted)] cursor-pointer"
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <span className={taskChipColorClass(child.phase, child.paused)}>
                        {taskChipGlyph(child.phase, child.paused)}
                      </span>
                      <span className="font-mono-code font-medium text-[var(--text)]">
                        {child.key}
                      </span>
                      <span className="truncate text-[var(--text-muted)]">{child.title}</span>
                    </span>
                    <Badge variant={phaseBadgeVariant(child.phase, child.paused)}>
                      {child.paused ? "paused" : child.phase}
                    </Badge>
                  </button>
                ))}
              </div>
            </div>
          )}

          {detail.dependencies.length > 0 && (
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-subtle)]">
                Dependencies
              </h3>
              <div className="mt-2 space-y-1.5">
                {detail.dependencies.map((dep) => (
                  <button
                    key={`${dep.relation}-${dep.key}`}
                    type="button"
                    onClick={() => onSelectTask(dep.key)}
                    className="flex w-full items-center justify-between gap-2 rounded-lg border border-[var(--border)] px-3 py-2 text-left text-xs hover:bg-[var(--surface-muted)] cursor-pointer"
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <Badge variant="muted">
                        {dep.relation === "blocked_by" ? "blocked by" : "blocks"}
                      </Badge>
                      <span className="font-mono-code font-medium text-[var(--text)]">
                        {dep.key}
                      </span>
                      <span className="truncate text-[var(--text-muted)]">{dep.title}</span>
                    </span>
                    <Badge variant={phaseBadgeVariant(dep.phase, false)}>{dep.phase}</Badge>
                  </button>
                ))}
              </div>
            </div>
          )}
        </section>
      )}

      {detail.threads.length > 0 && (
        <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-subtle)]">
            Attached threads ({detail.threads.length})
          </h3>
          <div className="mt-2.5 space-y-2">
            {detail.threads.map((thread) => (
              <button
                key={thread.id}
                type="button"
                onClick={() => onOpenThread(thread.id)}
                className="flex w-full items-center justify-between gap-3 rounded-lg border border-[var(--border)] px-3 py-2 text-left text-xs hover:bg-[var(--surface-muted)] cursor-pointer"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <IconTerminal2 size={14} className="text-[var(--accent)] shrink-0" />
                  <span className="font-medium text-[var(--text)] truncate">{thread.title}</span>
                  <span className="text-[11px] text-[var(--text-subtle)]">{thread.model}</span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-[11px] text-[var(--text-subtle)]">
                    {formatTokens(thread.totalTokens)}
                  </span>
                  <Badge variant={threadStatusVariant(thread.status)}>{thread.status}</Badge>
                </div>
              </button>
            ))}
          </div>
        </section>
      )}

      {detail.recentEvents.length > 0 && (
        <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-subtle)]">
            Recent events
          </h3>
          <ul className="mt-2.5 space-y-2">
            {detail.recentEvents.map((ev) => (
              <li
                key={ev.id}
                className={cn(
                  "flex items-start justify-between gap-3 border-l-2 border-[var(--border-strong)] pl-3 text-xs",
                )}
              >
                <span className="text-[var(--text-muted)]">{ev.summary}</span>
                <span className="shrink-0 text-[11px] text-[var(--text-subtle)]">
                  {formatShortTime(ev.createdAt)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </article>
  );
}
