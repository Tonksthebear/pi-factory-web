import {
  IconFolder,
  IconGitBranch,
  IconHome,
  IconRobot,
  IconStack2,
} from "@tabler/icons-react";
import { isPersonHeldCard, type CardItem, type ProjectSummary, type TaskSummary } from "../api";
import { formatElapsed } from "../lib/format";
import { cn } from "../lib/utils";
import {
  getTaskStateMeta,
  isCompletedPhase,
  resolveTaskVisualState,
  TaskStatusIndicator,
} from "./StatusIndicator";
import { Badge } from "./ui/Badge";

export interface SidebarProps {
  projects: ProjectSummary[];
  tasks: TaskSummary[];
  openCards: CardItem[];
  selectedProjectId: string | null;
  selectedTaskKey: string | null;
  onGoHome: () => void;
  onSelectProject: (projectId: string | null) => void;
  onSelectTask: (taskKey: string) => void;
}

export function Sidebar({
  projects,
  tasks,
  openCards,
  selectedProjectId,
  selectedTaskKey,
  onGoHome,
  onSelectProject,
  onSelectTask,
}: SidebarProps) {
  const personCards = openCards.filter(isPersonHeldCard);
  const totalOpenCards = personCards.length;
  const isHomeActive = selectedProjectId === null && selectedTaskKey === null;

  return (
    <aside
      aria-label="Projects and goals"
      className="flex h-full flex-col bg-[var(--surface)] text-[var(--text)]"
    >
      <div className="flex items-center justify-between border-b border-[var(--border)] px-3.5 py-3">
        <div className="flex items-center gap-2">
          <span className="flex h-6 w-6 items-center justify-center rounded-md bg-[var(--accent)] text-white">
            <IconStack2 size={14} />
          </span>
          <span className="text-sm font-semibold tracking-tight">pi-factory</span>
        </div>
        {totalOpenCards > 0 && (
          <Badge variant="warning" aria-label={`${totalOpenCards} open cards`}>
            {totalOpenCards}
          </Badge>
        )}
      </div>

      <div className="flex-1 overflow-y-auto p-2.5 space-y-3">
        <button
          type="button"
          onClick={onGoHome}
          aria-current={isHomeActive ? "page" : undefined}
          className={cn(
            "flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs font-semibold transition-colors cursor-pointer",
            isHomeActive
              ? "bg-[var(--accent-soft)] text-[var(--accent-text)]"
              : "text-[var(--text)] hover:bg-[var(--surface-muted)]",
          )}
        >
          <span className="flex items-center gap-2">
            <IconHome size={15} className="shrink-0" aria-hidden="true" />
            <span>Home</span>
          </span>
          <span className="text-[11px] font-normal opacity-80">
            {projects.length} {projects.length === 1 ? "project" : "projects"}
          </span>
        </button>

        <div className="space-y-2.5">
          {projects.map((project) => {
            const isSelected = selectedProjectId === project.id;
            const allProjectTasks = tasks.filter((t) => t.projectId === project.id);
            const activeProjectTasks = allProjectTasks.filter((t) => !isCompletedPhase(t.phase));
            const projectOpenCardCount = personCards.filter(
              (c) => c.projectId === project.id,
            ).length;

            // Hide completed goals AND goals whose child tasks are all done/cancelled
            const goals = activeProjectTasks.filter((t) => {
              if (t.kind !== "goal") return false;
              const allChildren = allProjectTasks.filter((c) => c.parentKey === t.key);
              if (allChildren.length > 0 && allChildren.every((c) => isCompletedPhase(c.phase))) {
                return false;
              }
              return true;
            });

            const visibleGoalKeys = new Set(goals.map((g) => g.key));
            // Keep active children reachable even if their parent goal is completed or missing
            const standaloneTasks = activeProjectTasks.filter(
              (t) => t.kind !== "goal" && (!t.parentKey || !visibleGoalKeys.has(t.parentKey)),
            );

            return (
              <section
                key={project.id}
                className="rounded-xl border border-[var(--border)] bg-[var(--bg)]/50 p-2"
              >
                <button
                  type="button"
                  onClick={() => onSelectProject(isSelected ? null : project.id)}
                  className={cn(
                    "flex w-full items-start justify-between gap-2 rounded-lg px-2 py-1.5 text-left transition-colors cursor-pointer",
                    isSelected
                      ? "bg-[var(--accent-soft)] text-[var(--accent-text)]"
                      : "hover:bg-[var(--surface-muted)]",
                  )}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <IconFolder size={14} className="shrink-0 opacity-75" />
                      <span className="truncate text-xs font-semibold">{project.name}</span>
                    </div>
                    {project.delegate && (
                      <div className="mt-1 flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
                        <IconRobot size={12} className="shrink-0" />
                        <span className="truncate">{project.delegate.name}</span>
                        <span className="text-[var(--text-subtle)]">·</span>
                        <span className="shrink-0">
                          {project.delegate.status === "idle"
                            ? "idle"
                            : formatElapsed(project.delegate.elapsedSeconds)}
                        </span>
                      </div>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    {projectOpenCardCount > 0 && (
                      <Badge variant="warning">{projectOpenCardCount}</Badge>
                    )}
                    {project.activeTaskCount > 0 && (
                      <Badge variant="accent">{project.activeTaskCount}</Badge>
                    )}
                  </div>
                </button>

                {(goals.length > 0 || standaloneTasks.length > 0) && (
                  <div className="mt-2 space-y-2 pl-1.5">
                    {goals.map((goal) => {
                      const children = activeProjectTasks.filter((t) => t.parentKey === goal.key);
                      const goalState = resolveTaskVisualState(goal);
                      const goalMeta = getTaskStateMeta(goalState);
                      return (
                        <div key={goal.key} className="space-y-1">
                          <button
                            type="button"
                            onClick={() => onSelectTask(goal.key)}
                            title={`${goal.key}: ${goal.title} (${goalMeta.label})`}
                            className={cn(
                              "flex w-full items-center gap-1.5 rounded-md px-2 py-1 text-left text-xs transition-colors cursor-pointer",
                              selectedTaskKey === goal.key
                                ? "bg-[var(--surface)] font-medium text-[var(--text)] ring-1 ring-[var(--border-strong)]"
                                : "text-[var(--text-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--text)]",
                            )}
                          >
                            <IconGitBranch size={12} className="shrink-0 opacity-70" />
                            <span className="font-mono-code text-[11px] shrink-0 text-[var(--text-subtle)]">
                              {goal.key}
                            </span>
                            <span className="truncate">{goal.title}</span>
                          </button>

                          {children.length > 0 && (
                            <div className="flex flex-wrap gap-1 pl-4">
                              {children.map((child) => {
                                const stateMeta = getTaskStateMeta(resolveTaskVisualState(child));
                                return (
                                  <button
                                    key={child.key}
                                    type="button"
                                    onClick={() => onSelectTask(child.key)}
                                    title={`${child.key}: ${child.title} (${stateMeta.label})`}
                                    aria-label={`${child.key} (${stateMeta.label}): ${child.title}`}
                                    className={cn(
                                      "inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11px] font-mono-code transition-colors cursor-pointer",
                                      selectedTaskKey === child.key
                                        ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]"
                                        : "border-[var(--border)] bg-[var(--surface)] text-[var(--text-muted)] hover:border-[var(--border-strong)] hover:text-[var(--text)]",
                                    )}
                                  >
                                    <TaskStatusIndicator
                                      task={child}
                                      compact
                                      size={12}
                                      tooltipSuffix={`${child.key}: ${child.title}`}
                                    />
                                    <span>{child.key}</span>
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })}

                    {standaloneTasks.length > 0 && (
                      <div className="flex flex-wrap gap-1 pt-0.5">
                        {standaloneTasks.map((task) => {
                          const stateMeta = getTaskStateMeta(resolveTaskVisualState(task));
                          return (
                            <button
                              key={task.key}
                              type="button"
                              onClick={() => onSelectTask(task.key)}
                              title={`${task.key}: ${task.title} (${stateMeta.label})`}
                              aria-label={`${task.key} (${stateMeta.label}): ${task.title}`}
                              className={cn(
                                "inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11px] font-mono-code transition-colors cursor-pointer",
                                selectedTaskKey === task.key
                                  ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]"
                                  : "border-[var(--border)] bg-[var(--surface)] text-[var(--text-muted)] hover:border-[var(--border-strong)] hover:text-[var(--text)]",
                              )}
                            >
                              <TaskStatusIndicator
                                task={task}
                                compact
                                size={12}
                                tooltipSuffix={`${task.key}: ${task.title}`}
                              />
                              <span>{task.key}</span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      </div>
    </aside>
  );
}
