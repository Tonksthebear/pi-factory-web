import { IconArrowRight, IconGitBranch } from "@tabler/icons-react";
import type { TaskSummary } from "../api";
import { cn } from "../lib/utils";
import { TaskStatusIndicator } from "./StatusIndicator";
import { Badge } from "./ui/Badge";

export interface DependencyGraphProps {
  goals: Array<{ goal: TaskSummary; children: TaskSummary[] }>;
  standaloneTasks: TaskSummary[];
  allTasks: TaskSummary[];
  projectMap: Map<string, string>;
  onSelectTask: (taskKey: string) => void;
}

function sortByDependencyDepth(tasks: TaskSummary[]): TaskSummary[] {
  const byKey = new Map(tasks.map((t) => [t.key, t]));
  const memo = new Map<string, number>();

  function depth(key: string, visiting = new Set<string>()): number {
    if (memo.has(key)) return memo.get(key)!;
    if (visiting.has(key)) return 0;
    visiting.add(key);
    const task = byKey.get(key);
    if (!task?.dependsOn?.length) {
      memo.set(key, 0);
      return 0;
    }
    let maxParent = 0;
    for (const dep of task.dependsOn) {
      if (byKey.has(dep)) {
        maxParent = Math.max(maxParent, depth(dep, visiting) + 1);
      }
    }
    memo.set(key, maxParent);
    return maxParent;
  }

  return [...tasks].sort((a, b) => depth(a.key) - depth(b.key));
}

export function DependencyGraph({
  goals,
  standaloneTasks,
  allTasks,
  projectMap,
  onSelectTask,
}: DependencyGraphProps) {
  const unblocksMap = new Map<string, string[]>();
  for (const task of allTasks) {
    for (const dep of task.dependsOn ?? []) {
      const list = unblocksMap.get(dep) ?? [];
      list.push(task.key);
      unblocksMap.set(dep, list);
    }
  }

  if (goals.length === 0 && standaloneTasks.length === 0) {
    return (
      <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 text-center text-xs text-[var(--text-muted)]">
        No goals or tasks to graph for this filter.
      </div>
    );
  }

  return (
    <div aria-label="Goal and dependency graph" className="space-y-5">
      {goals.map(({ goal, children }) => {
        const orderedChildren = sortByDependencyDepth(children);
        const edges: Array<{ from: string; to: string }> = [];
        const childKeys = new Set(orderedChildren.map((c) => c.key));
        for (const child of orderedChildren) {
          for (const dep of child.dependsOn ?? []) {
            if (childKeys.has(dep)) {
              edges.push({ from: dep, to: child.key });
            }
          }
        }

        return (
          <section
            key={goal.key}
            aria-label={`Goal graph ${goal.key}`}
            className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 space-y-3"
          >
            {/* Parent Goal Node */}
            <button
              type="button"
              onClick={() => onSelectTask(goal.key)}
              className="flex w-full flex-wrap items-center justify-between gap-2 rounded-xl border-2 border-[var(--accent)]/40 bg-[var(--accent-soft)]/25 px-3.5 py-2.5 text-left transition-colors hover:border-[var(--accent)] cursor-pointer"
            >
              <div className="flex min-w-0 items-center gap-2">
                <IconGitBranch size={15} className="shrink-0 text-[var(--accent)]" aria-hidden="true" />
                <span className="font-mono-code text-xs font-semibold text-[var(--text)] shrink-0">
                  {goal.key}
                </span>
                <span className="truncate text-xs font-semibold text-[var(--text)]">
                  {goal.title}
                </span>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <span className="text-[11px] text-[var(--text-subtle)]">
                  {projectMap.get(goal.projectId) ?? goal.projectId}
                </span>
                <TaskStatusIndicator task={goal} />
              </div>
            </button>

            {/* Connector Trunk & Child Dependency Chain */}
            {orderedChildren.length > 0 && (
              <div className="relative pl-5 space-y-2.5">
                <div
                  aria-hidden="true"
                  className="absolute bottom-3 left-2 top-0 w-px bg-[var(--border-strong)]"
                />

                {edges.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--text-subtle)]">
                    <span className="font-medium uppercase tracking-wider text-[10px]">
                      Dependencies:
                    </span>
                    {edges.map((edge) => (
                      <span
                        key={`${edge.from}->${edge.to}`}
                        className="inline-flex items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--bg)] px-1.5 py-0.5 font-mono-code text-[10px] text-[var(--text-muted)]"
                      >
                        <span>{edge.from}</span>
                        <IconArrowRight size={10} aria-hidden="true" />
                        <span>{edge.to}</span>
                      </span>
                    ))}
                  </div>
                )}

                <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2 lg:grid-cols-3">
                  {orderedChildren.map((child) => {
                    const blockedBy = child.dependsOn ?? [];
                    const unblocks = unblocksMap.get(child.key) ?? [];
                    return (
                      <div key={child.key} className="relative">
                        <span
                          aria-hidden="true"
                          className="absolute -left-3 top-5 h-px w-3 bg-[var(--border-strong)]"
                        />
                        <GraphTaskNode
                          task={child}
                          blockedBy={blockedBy}
                          unblocks={unblocks}
                          onSelect={onSelectTask}
                        />
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </section>
        );
      })}

      {standaloneTasks.length > 0 && (
        <section
          aria-label="Standalone tasks graph"
          className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 space-y-2.5"
        >
          <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-subtle)]">
            Standalone tasks ({standaloneTasks.length})
          </div>
          <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2 lg:grid-cols-3">
            {standaloneTasks.map((task) => (
              <GraphTaskNode
                key={task.key}
                task={task}
                projectName={projectMap.get(task.projectId)}
                blockedBy={task.dependsOn ?? []}
                unblocks={unblocksMap.get(task.key) ?? []}
                onSelect={onSelectTask}
              />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

function GraphTaskNode({
  task,
  projectName,
  blockedBy,
  unblocks,
  onSelect,
}: {
  task: TaskSummary;
  projectName?: string;
  blockedBy: string[];
  unblocks: string[];
  onSelect: (taskKey: string) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onSelect(task.key)}
      className={cn(
        "flex h-full w-full flex-col justify-between gap-2 rounded-xl border border-[var(--border)] bg-[var(--bg)]/60 p-3 text-left transition-colors hover:border-[var(--accent)] hover:bg-[var(--surface-muted)] cursor-pointer",
      )}
    >
      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <span className="font-mono-code text-xs font-semibold text-[var(--text)]">
            {task.key}
          </span>
          <TaskStatusIndicator task={task} />
        </div>
        <p className="line-clamp-2 text-xs text-[var(--text-muted)]">{task.title}</p>
      </div>

      {(projectName || blockedBy.length > 0 || unblocks.length > 0) && (
        <div className="flex flex-wrap items-center gap-1 pt-1 border-t border-[var(--border)]/60 text-[10px]">
          {projectName && <Badge variant="muted">{projectName}</Badge>}
          {blockedBy.map((dep) => (
            <Badge key={`in-${dep}`} variant="default" title={`Blocked by ${dep}`}>
              depends on {dep}
            </Badge>
          ))}
          {unblocks.map((target) => (
            <Badge key={`out-${target}`} variant="accent" title={`Unblocks ${target}`}>
              unblocks {target}
            </Badge>
          ))}
        </div>
      )}
    </button>
  );
}
