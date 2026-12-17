import { IconGitBranch } from "@tabler/icons-react";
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

interface DependencyEdge {
  from: string;
  to: string;
  fromGroup: string;
  toGroup: string;
}

function groupIntoDependencyLayers(tasks: TaskSummary[]): TaskSummary[][] {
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

  const layers = new Map<number, TaskSummary[]>();
  for (const task of tasks) {
    const d = depth(task.key);
    const list = layers.get(d) ?? [];
    list.push(task);
    layers.set(d, list);
  }

  return Array.from(layers.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([, list]) => list);
}

function ConnectorArrow({ label }: { label: string }) {
  return (
    <div
      className="flex items-center justify-center shrink-0 text-[var(--border-strong)]"
      aria-label={label}
      title={label}
    >
      <svg
        width="28"
        height="16"
        viewBox="0 0 28 16"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
      >
        <line
          x1="2"
          y1="8"
          x2="22"
          y2="8"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
        <polyline
          points="17,3 23,8 17,13"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </div>
  );
}

function PairwiseEdgeList({
  edges,
  taskByKey,
  onSelectTask,
  heading,
}: {
  edges: DependencyEdge[];
  taskByKey: Map<string, TaskSummary>;
  onSelectTask: (taskKey: string) => void;
  heading: string;
}) {
  if (edges.length === 0) return null;

  return (
    <div className="space-y-1.5">
      <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-subtle)]">
        {heading} ({edges.length})
      </div>
      <ul className="flex flex-wrap gap-2">
        {edges.map((edge) => {
          const fromTask = taskByKey.get(edge.from);
          const toTask = taskByKey.get(edge.to);
          return (
            <li
              key={`${edge.from}->${edge.to}`}
              data-dependency-edge={`${edge.from}->${edge.to}`}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--bg)]/60 px-2 py-1"
            >
              <button
                type="button"
                onClick={() => onSelectTask(edge.from)}
                className="inline-flex items-center gap-1 rounded px-1 py-0.5 text-xs font-mono-code font-medium text-[var(--text)] hover:bg-[var(--surface-muted)] cursor-pointer"
              >
                <span>{edge.from}</span>
                {fromTask && <TaskStatusIndicator task={fromTask} compact size={12} />}
              </button>
              <ConnectorArrow label={`Dependency connector from ${edge.from} to ${edge.to}`} />
              <button
                type="button"
                onClick={() => onSelectTask(edge.to)}
                className="inline-flex items-center gap-1 rounded px-1 py-0.5 text-xs font-mono-code font-medium text-[var(--text)] hover:bg-[var(--surface-muted)] cursor-pointer"
              >
                <span>{edge.to}</span>
                {toTask && <TaskStatusIndicator task={toTask} compact size={12} />}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function DependencyGraph({
  goals,
  standaloneTasks,
  allTasks,
  projectMap,
  onSelectTask,
}: DependencyGraphProps) {
  const taskByKey = new Map(allTasks.map((t) => [t.key, t]));
  const unblocksMap = new Map<string, string[]>();
  for (const task of allTasks) {
    for (const dep of task.dependsOn ?? []) {
      const list = unblocksMap.get(dep) ?? [];
      list.push(task.key);
      unblocksMap.set(dep, list);
    }
  }

  const nodeGroup = new Map<string, string>();
  const visibleTasks: TaskSummary[] = [];
  for (const { goal, children } of goals) {
    nodeGroup.set(goal.key, `goal:${goal.key}`);
    visibleTasks.push(goal);
    for (const child of children) {
      nodeGroup.set(child.key, `goal:${goal.key}`);
      visibleTasks.push(child);
    }
  }
  for (const task of standaloneTasks) {
    nodeGroup.set(task.key, "standalone");
    visibleTasks.push(task);
  }

  // Build exact pairwise dependency edges across all visible tasks (including layer-skipping & cross-goal edges)
  const allVisibleEdges: DependencyEdge[] = [];
  for (const task of visibleTasks) {
    for (const dep of task.dependsOn ?? []) {
      if (!nodeGroup.has(dep)) continue;
      allVisibleEdges.push({
        from: dep,
        to: task.key,
        fromGroup: nodeGroup.get(dep)!,
        toGroup: nodeGroup.get(task.key)!,
      });
    }
  }

  const standaloneEdges = allVisibleEdges.filter(
    (e) => e.fromGroup === "standalone" && e.toGroup === "standalone",
  );
  const crossGroupEdges = allVisibleEdges.filter((e) => e.fromGroup !== e.toGroup);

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
        const layers = groupIntoDependencyLayers(children);
        const goalGroupKey = `goal:${goal.key}`;
        const goalEdges = allVisibleEdges.filter(
          (e) => e.fromGroup === goalGroupKey && e.toGroup === goalGroupKey,
        );
        const goalBlockedBy = goal.dependsOn ?? [];
        const goalUnblocks = unblocksMap.get(goal.key) ?? [];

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
              <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                {goalBlockedBy.map((dep) => (
                  <Badge key={`gin-${dep}`} variant="default" title={`Blocked by ${dep}`}>
                    depends on {dep}
                  </Badge>
                ))}
                {goalUnblocks.map((target) => (
                  <Badge key={`gout-${target}`} variant="accent" title={`Unblocks ${target}`}>
                    unblocks {target}
                  </Badge>
                ))}
                <span className="text-[11px] text-[var(--text-subtle)]">
                  {projectMap.get(goal.projectId) ?? goal.projectId}
                </span>
                <TaskStatusIndicator task={goal} />
              </div>
            </button>

            {/* Topological Child Layers + Exact Pairwise Dependency Connectors */}
            {layers.length > 0 && (
              <div className="relative pl-5 space-y-3">
                <div
                  aria-hidden="true"
                  className="absolute bottom-3 left-2 top-0 w-px bg-[var(--border-strong)]"
                />
                <div className="overflow-x-auto">
                  <div className="flex items-stretch gap-3 min-w-max py-0.5">
                    {layers.map((layer, layerIdx) => (
                      <div key={layerIdx} className="flex flex-col gap-2 w-60">
                        {layer.map((child) => (
                          <GraphTaskNode
                            key={child.key}
                            task={child}
                            blockedBy={child.dependsOn ?? []}
                            unblocks={unblocksMap.get(child.key) ?? []}
                            onSelect={onSelectTask}
                          />
                        ))}
                      </div>
                    ))}
                  </div>
                </div>

                <PairwiseEdgeList
                  edges={goalEdges}
                  taskByKey={taskByKey}
                  onSelectTask={onSelectTask}
                  heading="Task dependencies"
                />
              </div>
            )}
          </section>
        );
      })}

      {standaloneTasks.length > 0 && (
        <section
          aria-label="Standalone tasks graph"
          className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 space-y-3"
        >
          <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-subtle)]">
            Standalone tasks ({standaloneTasks.length})
          </div>
          <div className="overflow-x-auto">
            <div className="flex items-stretch gap-3 min-w-max py-0.5">
              {groupIntoDependencyLayers(standaloneTasks).map((layer, layerIdx) => (
                <div key={layerIdx} className="flex flex-col gap-2 w-60">
                  {layer.map((task) => (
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
              ))}
            </div>
          </div>

          <PairwiseEdgeList
            edges={standaloneEdges}
            taskByKey={taskByKey}
            onSelectTask={onSelectTask}
            heading="Standalone dependencies"
          />
        </section>
      )}

      {crossGroupEdges.length > 0 && (
        <section
          aria-label="Cross-goal dependencies"
          className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4"
        >
          <PairwiseEdgeList
            edges={crossGroupEdges}
            taskByKey={taskByKey}
            onSelectTask={onSelectTask}
            heading="Cross-goal & cross-group dependencies"
          />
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
