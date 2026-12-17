import {
  IconActivity,
  IconCheck,
  IconMessageCircle,
  IconRobot,
  IconTerminal2,
} from "@tabler/icons-react";
import type { CardItem, DelegateNote, ProjectSummary, TaskSummary } from "../api";
import { formatShortTime } from "../lib/format";
import { isRunningTask } from "./statusHelpers";
import { Badge } from "./ui/Badge";
import { Button } from "./ui/Button";

export interface TodayTabProps {
  cards: CardItem[];
  delegateNotes: DelegateNote[];
  tasks: TaskSummary[];
  projects: ProjectSummary[];
  busyCardIds: Readonly<Record<string, boolean>>;
  onDecideCard: (card: CardItem, optionId: string) => void;
  onOpenThread: (threadId: string) => void;
  onOpenTask: (taskKey: string) => void;
}

export function TodayTab({
  cards,
  delegateNotes,
  tasks,
  projects,
  busyCardIds,
  onDecideCard,
  onOpenThread,
  onOpenTask,
}: TodayTabProps) {
  const runningTasks = tasks.filter(isRunningTask);
  const projectMap = new Map(projects.map((p) => [p.id, p.name]));

  return (
    <div className="space-y-6">
      <section aria-labelledby="needs-you-heading">
        <div className="mb-2.5 flex items-center justify-between">
          <h2
            id="needs-you-heading"
            className="text-xs font-semibold uppercase tracking-wider text-[var(--text-subtle)]"
          >
            Needs you
          </h2>
          {cards.length > 0 && <Badge variant="warning">{cards.length} open</Badge>}
        </div>

        {cards.length === 0 ? (
          <div className="flex items-center gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--success-soft)] text-[var(--success)]">
              <IconCheck size={16} />
            </span>
            <div>
              <p className="text-sm font-medium text-[var(--text)]">All caught up</p>
              <p className="text-xs text-[var(--text-muted)]">
                No cards are waiting for your decision right now.
              </p>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            {cards.map((card) => {
              const isBusy = Boolean(busyCardIds[card.id]);
              return (
                <article
                  key={card.id}
                  onClick={() => {
                    if (card.threadId) onOpenThread(card.threadId);
                  }}
                  className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-[var(--shadow-sm)] transition-colors hover:border-[var(--border-strong)] cursor-pointer"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      {card.taskKey && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onOpenTask(card.taskKey!);
                          }}
                          className="font-mono-code rounded bg-[var(--surface-muted)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--text)] hover:bg-[var(--accent-soft)] hover:text-[var(--accent-text)] cursor-pointer"
                        >
                          {card.taskKey}
                        </button>
                      )}
                      <span className="text-xs text-[var(--text-muted)]">
                        {projectMap.get(card.projectId) ?? card.projectId}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      {card.threadId && (
                        <Button
                          variant="ghost"
                          size="xs"
                          onClick={(e) => {
                            e.stopPropagation();
                            onOpenThread(card.threadId!);
                          }}
                        >
                          <IconTerminal2 size={13} />
                          Thread
                        </Button>
                      )}
                      <span className="text-[11px] text-[var(--text-subtle)]">
                        {formatShortTime(card.createdAt)}
                      </span>
                    </div>
                  </div>

                  <h3 className="mt-2 text-sm font-semibold text-[var(--text)]">{card.title}</h3>
                  <p className="mt-1 text-xs leading-relaxed text-[var(--text-muted)]">
                    {card.summary}
                  </p>
                  <p className="mt-2 text-xs font-medium text-[var(--text)]">{card.question}</p>

                  <div
                    className="mt-3 flex flex-wrap gap-2"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {card.options.map((option) => (
                      <Button
                        key={option.id}
                        variant={option.suggested ? "primary" : "outline"}
                        size="sm"
                        disabled={isBusy}
                        title={option.detail}
                        onClick={() => onDecideCard(card, option.id)}
                      >
                        {option.label}
                      </Button>
                    ))}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      <section aria-labelledby="from-delegates-heading">
        <div className="mb-2.5 flex items-center justify-between">
          <h2
            id="from-delegates-heading"
            className="text-xs font-semibold uppercase tracking-wider text-[var(--text-subtle)]"
          >
            From delegates
          </h2>
          <span className="text-[11px] text-[var(--text-subtle)]">{delegateNotes.length}</span>
        </div>

        {delegateNotes.length === 0 ? (
          <p className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3 text-xs text-[var(--text-muted)]">
            No delegate notes yet.
          </p>
        ) : (
          <div className="space-y-2">
            {delegateNotes.map((note) => (
              <div
                key={note.id}
                className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3.5"
              >
                <div className="flex items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-1.5 font-medium text-[var(--text)]">
                    <IconRobot size={14} className="text-[var(--accent)]" />
                    <span>{note.delegateName}</span>
                    <span className="text-[var(--text-subtle)]">·</span>
                    <span className="text-[var(--text-muted)]">{note.projectName}</span>
                  </div>
                  <span className="text-[11px] text-[var(--text-subtle)]">
                    {formatShortTime(note.createdAt)}
                  </span>
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-[var(--text-muted)]">
                  {note.message}
                </p>
                {note.taskKey && (
                  <div className="mt-2">
                    <Button variant="ghost" size="xs" onClick={() => onOpenTask(note.taskKey!)}>
                      <IconMessageCircle size={12} />
                      Open {note.taskKey}
                    </Button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      <section aria-labelledby="running-now-heading">
        <div className="mb-2.5 flex items-center justify-between">
          <h2
            id="running-now-heading"
            className="text-xs font-semibold uppercase tracking-wider text-[var(--text-subtle)]"
          >
            Running now
          </h2>
          <span className="text-[11px] text-[var(--text-subtle)]">{runningTasks.length}</span>
        </div>

        {runningTasks.length === 0 ? (
          <p className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3 text-xs text-[var(--text-muted)]">
            No tasks are actively running.
          </p>
        ) : (
          <div className="space-y-2">
            {runningTasks.map((task) => (
              <div
                key={task.key}
                className="flex items-center justify-between gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 py-3 transition-colors hover:border-[var(--border-strong)]"
              >
                <button
                  type="button"
                  onClick={() => onOpenTask(task.key)}
                  className="min-w-0 flex-1 text-left cursor-pointer"
                >
                  <div className="flex items-center gap-2">
                    <IconActivity size={14} className="shrink-0 text-[var(--accent)]" />
                    <span className="font-mono-code text-xs font-semibold text-[var(--text)]">
                      {task.key}
                    </span>
                    {task.stage && <Badge variant="accent">{task.stage}</Badge>}
                    {task.openCardCount > 0 && (
                      <Badge variant="warning">{task.openCardCount} card</Badge>
                    )}
                  </div>
                  <p className="mt-1 truncate text-xs text-[var(--text-muted)]">{task.title}</p>
                </button>
                {task.activeThreadId && (
                  <Button
                    variant="outline"
                    size="xs"
                    onClick={() => onOpenThread(task.activeThreadId!)}
                  >
                    <IconTerminal2 size={13} />
                    Live
                  </Button>
                )}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
