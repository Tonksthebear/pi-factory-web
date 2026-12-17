import { IconGitBranch, IconHierarchy2, IconList } from "@tabler/icons-react";
import { useState } from "react";
import type { ProjectSummary, TaskSummary } from "../api";
import { cn } from "../lib/utils";
import { DependencyGraph } from "./DependencyGraph";
import { matchesWorkFilter, type WorkFilter } from "./statusHelpers";
import { TaskStatusIndicator } from "./StatusIndicator";
import { Badge } from "./ui/Badge";

export interface WorkTabProps {
  tasks: TaskSummary[];
  projects: ProjectSummary[];
  filter: WorkFilter;
  onFilterChange: (filter: WorkFilter) => void;
  onSelectTask: (taskKey: string) => void;
}

type WorkViewMode = "list" | "graph";

const FILTERS: Array<{ value: WorkFilter; label: string }> = [
  { value: "active", label: "Active" },
  { value: "queued", label: "Queued" },
  { value: "done", label: "Done" },
  { value: "all", label: "All" },
];

export function WorkTab({
  tasks,
  projects,
  filter,
  onFilterChange,
  onSelectTask,
}: WorkTabProps) {
  const [viewMode, setViewMode] = useState<WorkViewMode>("list");
  const projectMap = new Map(projects.map((p) => [p.id, p.name]));

  const goals = tasks.filter((t) => t.kind === "goal");
  const childTasksByParent = new Map<string, TaskSummary[]>();
  const standaloneTasks: TaskSummary[] = [];

  for (const task of tasks) {
    if (task.kind === "goal") continue;
    if (task.parentKey) {
      const list = childTasksByParent.get(task.parentKey) ?? [];
      list.push(task);
      childTasksByParent.set(task.parentKey, list);
    } else {
      standaloneTasks.push(task);
    }
  }

  const visibleGoals = goals
    .map((goal) => {
      const allChildren = childTasksByParent.get(goal.key) ?? [];
      const matchingChildren = allChildren.filter((c) => matchesWorkFilter(c, filter));
      const goalMatches = matchesWorkFilter(goal, filter);
      if (!goalMatches && matchingChildren.length === 0) return null;
      return { goal, children: filter === "all" ? allChildren : matchingChildren };
    })
    .filter((entry): entry is { goal: TaskSummary; children: TaskSummary[] } => entry !== null);

  const visibleStandalone = standaloneTasks.filter((t) => matchesWorkFilter(t, filter));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="Filter work items"
            className="inline-flex items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] p-1"
          >
            {FILTERS.map((item) => (
              <button
                key={item.value}
                type="button"
                aria-pressed={filter === item.value}
                onClick={() => onFilterChange(item.value)}
                className={cn(
                  "rounded-md px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer",
                  filter === item.value
                    ? "bg-[var(--surface)] text-[var(--text)] shadow-xs"
                    : "text-[var(--text-muted)] hover:text-[var(--text)]",
                )}
              >
                {item.label}
              </button>
            ))}
          </div>

          <div
            role="group"
            aria-label="Work view mode"
            className="inline-flex items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] p-1"
          >
            <button
              type="button"
              aria-pressed={viewMode === "list"}
              onClick={() => setViewMode("list")}
              className={cn(
                "inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer",
                viewMode === "list"
                  ? "bg-[var(--surface)] text-[var(--text)] shadow-xs"
                  : "text-[var(--text-muted)] hover:text-[var(--text)]",
              )}
            >
              <IconList size={13} aria-hidden="true" />
              <span>List</span>
            </button>
            <button
              type="button"
              aria-pressed={viewMode === "graph"}
              onClick={() => setViewMode("graph")}
              className={cn(
                "inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer",
                viewMode === "graph"
                  ? "bg-[var(--surface)] text-[var(--text)] shadow-xs"
                  : "text-[var(--text-muted)] hover:text-[var(--text)]",
              )}
            >
              <IconHierarchy2 size={13} aria-hidden="true" />
              <span>Graph</span>
            </button>
          </div>
        </div>

        <span className="text-xs text-[var(--text-subtle)]">
          {visibleGoals.length} goals · {visibleStandalone.length} standalone
        </span>
      </div>

      {viewMode === "graph" ? (
        <DependencyGraph
          goals={visibleGoals}
          standaloneTasks={visibleStandalone}
          allTasks={tasks}
          projectMap={projectMap}
          onSelectTask={onSelectTask}
        />
      ) : visibleGoals.length === 0 && visibleStandalone.length === 0 ? (
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 text-center text-xs text-[var(--text-muted)]">
          No tasks match the {filter} filter.
        </div>
      ) : (
        <div className="space-y-3">
          {visibleGoals.map(({ goal, children }) => (
            <div
              key={goal.key}
              className="rounded-xl border border-[var(--border)] bg-[var(--surface)] overflow-hidden"
            >
              <button
                type="button"
                onClick={() => onSelectTask(goal.key)}
                className="flex w-full items-center justify-between gap-3 bg-[var(--surface-muted)]/60 px-3.5 py-2.5 text-left transition-colors hover:bg-[var(--surface-muted)] cursor-pointer"
              >
                <div className="min-w-0 flex items-center gap-2">
                  <IconGitBranch size={14} className="shrink-0 text-[var(--accent)]" />
                  <span className="font-mono-code text-xs font-semibold text-[var(--text)]">
                    {goal.key}
                  </span>
                  <span className="truncate text-xs font-medium text-[var(--text)]">
                    {goal.title}
                  </span>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <span className="text-[11px] text-[var(--text-subtle)]">
                    {projectMap.get(goal.projectId) ?? goal.projectId}
                  </span>
                  {goal.pipeline && <Badge variant="muted">{goal.pipeline}</Badge>}
                  <TaskStatusIndicator task={goal} />
                </div>
              </button>

              {children.length > 0 && (
                <div className="divide-y divide-[var(--border)]">
                  {children.map((child) => (
                    <TaskRow
                      key={child.key}
                      task={child}
                      indented
                      onSelect={onSelectTask}
                    />
                  ))}
                </div>
              )}
            </div>
          ))}

          {visibleStandalone.length > 0 && (
            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] divide-y divide-[var(--border)] overflow-hidden">
              {visibleStandalone.map((task) => (
                <TaskRow
                  key={task.key}
                  task={task}
                  projectName={projectMap.get(task.projectId)}
                  onSelect={onSelectTask}
                />
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function TaskRow({
  task,
  projectName,
  indented = false,
  onSelect,
}: {
  task: TaskSummary;
  projectName?: string;
  indented?: boolean;
  onSelect: (taskKey: string) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onSelect(task.key)}
      className={cn(
        "flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left transition-colors hover:bg-[var(--surface-muted)]/60 cursor-pointer",
        indented && "pl-7",
      )}
    >
      <div className="min-w-0 flex items-center gap-2">
        <TaskStatusIndicator task={task} compact size={14} tooltipSuffix={`${task.key}: ${task.title}`} />
        <span className="font-mono-code text-xs font-medium text-[var(--text)] shrink-0">
          {task.key}
        </span>
        <span className="truncate text-xs text-[var(--text-muted)]">{task.title}</span>
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        {projectName && (
          <span className="hidden sm:inline text-[11px] text-[var(--text-subtle)]">
            {projectName}
          </span>
        )}
        {task.pipeline && <Badge variant="muted">{task.pipeline}</Badge>}
        <TaskStatusIndicator task={task} />
      </div>
    </button>
  );
}
