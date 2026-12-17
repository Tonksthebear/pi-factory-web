import {
  IconChecklist,
  IconFolder,
  IconMoon,
  IconPlus,
  IconSearch,
  IconSun,
  IconTerminal2,
  IconTicket,
} from "@tabler/icons-react";
import { Command } from "cmdk";
import { useEffect } from "react";
import type { ProjectSummary, TaskSummary, ThreadSummary } from "../api";
import { useTheme } from "../lib/theme";

export interface CommandPaletteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projects: ProjectSummary[];
  tasks: TaskSummary[];
  threads: ThreadSummary[];
  onSelectProject: (projectId: string | null) => void;
  onSelectTask: (taskKey: string) => void;
  onSelectThread: (threadId: string) => void;
  onNewTask: () => void;
  onNewTicket: () => void;
}

export function CommandPalette({
  open,
  onOpenChange,
  projects,
  tasks,
  threads,
  onSelectProject,
  onSelectTask,
  onSelectThread,
  onNewTask,
  onNewTicket,
}: CommandPaletteProps) {
  const { theme, toggleTheme } = useTheme();

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        onOpenChange(!open);
      } else if (event.key === "Escape" && open) {
        event.preventDefault();
        onOpenChange(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onOpenChange]);

  if (!open) return null;

  const closeAnd = (fn: () => void) => {
    onOpenChange(false);
    fn();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Command palette"
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/50 p-4 pt-[14vh] backdrop-blur-[2px]"
      onClick={() => onOpenChange(false)}
    >
      <div
        className="w-full max-w-lg overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)] shadow-[var(--shadow-lg)]"
        onClick={(e) => e.stopPropagation()}
      >
        <Command label="Command menu">
          <div className="flex items-center gap-2 border-b border-[var(--border)] px-3.5 py-2.5">
            <IconSearch size={16} className="text-[var(--text-subtle)] shrink-0" />
            <Command.Input
              autoFocus
              placeholder="Jump to a task, project, thread, or action..."
              className="w-full bg-transparent text-sm text-[var(--text)] placeholder:text-[var(--text-subtle)] focus:outline-none"
            />
            <kbd className="rounded border border-[var(--border)] bg-[var(--surface-muted)] px-1.5 py-0.5 text-[10px] font-mono-code text-[var(--text-subtle)]">
              ESC
            </kbd>
          </div>

          <Command.List className="max-h-80 overflow-y-auto p-2">
            <Command.Empty className="py-6 text-center text-xs text-[var(--text-muted)]">
              No matching results.
            </Command.Empty>

            <Command.Group heading="Actions">
              <Command.Item
                value="New task create task"
                onSelect={() => closeAnd(onNewTask)}
              >
                <span className="flex items-center gap-2">
                  <IconPlus size={15} className="text-[var(--accent)]" />
                  <span>New task</span>
                </span>
                <span className="text-[11px] text-[var(--text-subtle)]">Create</span>
              </Command.Item>
              <Command.Item
                value="New ticket create ticket"
                onSelect={() => closeAnd(onNewTicket)}
              >
                <span className="flex items-center gap-2">
                  <IconTicket size={15} className="text-[var(--accent)]" />
                  <span>New ticket</span>
                </span>
                <span className="text-[11px] text-[var(--text-subtle)]">Create</span>
              </Command.Item>
              <Command.Item
                value="Switch theme light dark mode"
                onSelect={() => closeAnd(toggleTheme)}
              >
                <span className="flex items-center gap-2">
                  {theme === "dark" ? <IconSun size={15} /> : <IconMoon size={15} />}
                  <span>Switch to {theme === "dark" ? "light" : "dark"} theme</span>
                </span>
                <span className="text-[11px] text-[var(--text-subtle)]">Theme</span>
              </Command.Item>
            </Command.Group>

            <Command.Group heading="Projects">
              <Command.Item
                value="All projects clear filter"
                onSelect={() => closeAnd(() => onSelectProject(null))}
              >
                <span className="flex items-center gap-2">
                  <IconFolder size={15} className="text-[var(--text-muted)]" />
                  <span>All projects</span>
                </span>
              </Command.Item>
              {projects.map((project) => (
                <Command.Item
                  key={project.id}
                  value={`project ${project.name} ${project.keyPrefix}`}
                  onSelect={() => closeAnd(() => onSelectProject(project.id))}
                >
                  <span className="flex items-center gap-2">
                    <IconFolder size={15} className="text-[var(--text-muted)]" />
                    <span>{project.name}</span>
                  </span>
                  <span className="font-mono-code text-[11px] text-[var(--text-subtle)]">
                    {project.keyPrefix}
                  </span>
                </Command.Item>
              ))}
            </Command.Group>

            <Command.Group heading="Tasks">
              {tasks.map((task) => (
                <Command.Item
                  key={task.key}
                  value={`task ${task.key} ${task.title}`}
                  onSelect={() => closeAnd(() => onSelectTask(task.key))}
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <IconChecklist size={15} className="text-[var(--text-muted)] shrink-0" />
                    <span className="font-mono-code text-xs shrink-0">{task.key}</span>
                    <span className="truncate text-[var(--text-muted)]">{task.title}</span>
                  </span>
                  <span className="text-[11px] text-[var(--text-subtle)] shrink-0">
                    {task.phase}
                  </span>
                </Command.Item>
              ))}
            </Command.Group>

            <Command.Group heading="Threads">
              {threads.map((thread) => (
                <Command.Item
                  key={thread.id}
                  value={`thread ${thread.title} ${thread.model} ${thread.taskKey ?? ""}`}
                  onSelect={() => closeAnd(() => onSelectThread(thread.id))}
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <IconTerminal2 size={15} className="text-[var(--accent)] shrink-0" />
                    <span className="truncate">{thread.title}</span>
                  </span>
                  <span className="text-[11px] text-[var(--text-subtle)] shrink-0">
                    {thread.status}
                  </span>
                </Command.Item>
              ))}
            </Command.Group>
          </Command.List>
        </Command>
      </div>
    </div>
  );
}
