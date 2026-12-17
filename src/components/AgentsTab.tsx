import { IconCpu, IconTerminal2 } from "@tabler/icons-react";
import type { ProjectSummary, ThreadSummary } from "../api";
import { formatShortTime, formatTokens } from "../lib/format";
import { cn } from "../lib/utils";
import { threadStatusVariant } from "./statusHelpers";
import { Badge } from "./ui/Badge";

export interface AgentsTabProps {
  threads: ThreadSummary[];
  projects: ProjectSummary[];
  selectedThreadId: string | null;
  onSelectThread: (threadId: string) => void;
  onOpenTask: (taskKey: string) => void;
}

export function AgentsTab({
  threads,
  projects,
  selectedThreadId,
  onSelectThread,
  onOpenTask,
}: AgentsTabProps) {
  const projectMap = new Map(projects.map((p) => [p.id, p.name]));
  const activeThreads = threads.filter((t) => t.status === "running" || t.status === "waiting");
  const idleThreads = threads.filter((t) => t.status !== "running" && t.status !== "waiting");

  if (threads.length === 0) {
    return (
      <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 text-center text-xs text-[var(--text-muted)]">
        No agent threads found for the current filter.
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <ThreadGroup
        title="Active"
        threads={activeThreads}
        projectMap={projectMap}
        selectedThreadId={selectedThreadId}
        onSelectThread={onSelectThread}
        onOpenTask={onOpenTask}
      />
      <ThreadGroup
        title="Idle"
        threads={idleThreads}
        projectMap={projectMap}
        selectedThreadId={selectedThreadId}
        onSelectThread={onSelectThread}
        onOpenTask={onOpenTask}
      />
    </div>
  );
}

function ThreadGroup({
  title,
  threads,
  projectMap,
  selectedThreadId,
  onSelectThread,
  onOpenTask,
}: {
  title: string;
  threads: ThreadSummary[];
  projectMap: Map<string, string>;
  selectedThreadId: string | null;
  onSelectThread: (threadId: string) => void;
  onOpenTask: (taskKey: string) => void;
}) {
  if (threads.length === 0) return null;

  return (
    <section>
      <div className="mb-2 flex items-center justify-between">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-subtle)]">
          {title}
        </h2>
        <span className="text-[11px] text-[var(--text-subtle)]">{threads.length}</span>
      </div>

      <div className="space-y-2">
        {threads.map((thread) => {
          const isSelected = selectedThreadId === thread.id;
          return (
            <div
              key={thread.id}
              onClick={() => onSelectThread(thread.id)}
              className={cn(
                "rounded-xl border p-3.5 transition-colors cursor-pointer",
                isSelected
                  ? "border-[var(--accent)] bg-[var(--accent-soft)]/40"
                  : "border-[var(--border)] bg-[var(--surface)] hover:border-[var(--border-strong)]",
              )}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <IconTerminal2 size={14} className="text-[var(--accent)] shrink-0" />
                  <span className="text-xs font-semibold text-[var(--text)]">{thread.title}</span>
                  <Badge variant={threadStatusVariant(thread.status)}>{thread.status}</Badge>
                </div>
                <div className="flex items-center gap-2 text-[11px] text-[var(--text-subtle)]">
                  <span>{formatTokens(thread.totalTokens)}</span>
                  <span>·</span>
                  <span>{formatShortTime(thread.updatedAt)}</span>
                </div>
              </div>

              {thread.lastMessagePreview && (
                <p className="mt-1.5 line-clamp-2 text-xs text-[var(--text-muted)]">
                  {thread.lastMessagePreview}
                </p>
              )}

              <div className="mt-2.5 flex flex-wrap items-center gap-2 text-[11px]">
                <span className="inline-flex items-center gap-1 rounded bg-[var(--surface-muted)] px-1.5 py-0.5 text-[var(--text-muted)]">
                  <IconCpu size={11} />
                  {thread.model}
                </span>
                <span className="text-[var(--text-subtle)]">
                  {projectMap.get(thread.projectId) ?? thread.projectId}
                </span>
                {thread.taskKey && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpenTask(thread.taskKey!);
                    }}
                    className="font-mono-code rounded bg-[var(--surface-muted)] px-1.5 py-0.5 text-[var(--text)] hover:bg-[var(--accent-soft)] hover:text-[var(--accent-text)] cursor-pointer"
                  >
                    {thread.taskKey}
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
