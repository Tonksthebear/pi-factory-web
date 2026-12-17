import { useEffect, useRef, useState, type FormEvent } from "react";
import type { DataSource, PipelineSummary, ProjectSummary, TaskSummary } from "../api";
import { Button } from "./ui/Button";
import { ModalDialog } from "./ui/Dialog";

export type CreateDialogMode = "task" | "ticket" | null;

export interface CreateItemDialogProps {
  mode: CreateDialogMode;
  source?: DataSource;
  projects: ProjectSummary[];
  pipelines: PipelineSummary[];
  goals: TaskSummary[];
  defaultProjectId: string | null;
  submitting: boolean;
  onClose: () => void;
  onCreateTask: (input: {
    projectId: string;
    title: string;
    brief: string;
    pipeline?: string;
    parentKey?: string;
    source?: DataSource;
  }) => Promise<void>;
  onCreateTicket: (input: {
    projectId: string;
    title: string;
    request: string;
    source?: DataSource;
  }) => Promise<void>;
}

export function CreateItemDialog({
  mode,
  source,
  projects,
  pipelines,
  goals,
  defaultProjectId,
  submitting,
  onClose,
  onCreateTask,
  onCreateTicket,
}: CreateItemDialogProps) {
  const [projectId, setProjectId] = useState(defaultProjectId ?? projects[0]?.id ?? "");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [pipeline, setPipeline] = useState(pipelines[0]?.id ?? "");
  const [parentKey, setParentKey] = useState("");
  const prevModeRef = useRef<CreateDialogMode>(null);
  const openedSourceRef = useRef<DataSource | undefined>(undefined);

  useEffect(() => {
    if (mode && prevModeRef.current !== mode) {
      openedSourceRef.current = source;
      setProjectId(defaultProjectId ?? projects[0]?.id ?? "");
      setTitle("");
      setBody("");
      setPipeline(pipelines[0]?.id ?? "");
      setParentKey("");
    } else if (!mode) {
      openedSourceRef.current = undefined;
    }
    prevModeRef.current = mode;
  }, [mode, source, defaultProjectId, projects, pipelines]);

  useEffect(() => {
    if (mode && openedSourceRef.current && source && source !== openedSourceRef.current) {
      onClose();
    }
  }, [mode, source, onClose]);

  useEffect(() => {
    if (!mode) return;
    if (!projectId && projects[0]?.id) {
      setProjectId(defaultProjectId ?? projects[0].id);
    }
    if (!pipeline && pipelines[0]?.id) {
      setPipeline(pipelines[0].id);
    }
  }, [mode, projectId, pipeline, defaultProjectId, projects, pipelines]);

  const projectGoals = goals.filter((g) => g.projectId === projectId);
  const isTask = mode === "task";

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!projectId || !title.trim() || !body.trim() || submitting) return;

    const boundSource = openedSourceRef.current ?? source;
    if (isTask) {
      await onCreateTask({
        projectId,
        title: title.trim(),
        brief: body.trim(),
        pipeline: pipeline || undefined,
        parentKey: parentKey || undefined,
        source: boundSource,
      });
    } else {
      await onCreateTicket({
        projectId,
        title: title.trim(),
        request: body.trim(),
        source: boundSource,
      });
    }
    onClose();
  };

  return (
    <ModalDialog
      open={mode !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={isTask ? "New task" : "New ticket"}
      description={
        isTask
          ? "Create a structured Factory task with a brief and pipeline."
          : "Capture a quick ticket request for triage or immediate execution."
      }
    >
      <form onSubmit={handleSubmit} className="space-y-3.5">
        <div>
          <label
            htmlFor="create-project"
            className="block text-xs font-medium text-[var(--text-muted)]"
          >
            Project
          </label>
          <select
            id="create-project"
            value={projectId}
            onChange={(e) => {
              setProjectId(e.target.value);
              setParentKey("");
            }}
            className="mt-1 h-9 w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2.5 text-sm text-[var(--text)] focus:border-[var(--accent)] focus:outline-none"
          >
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} ({p.keyPrefix})
              </option>
            ))}
          </select>
        </div>

        <div>
          <label
            htmlFor="create-title"
            className="block text-xs font-medium text-[var(--text-muted)]"
          >
            Title
          </label>
          <input
            id="create-title"
            type="text"
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={isTask ? "Add webhook retry metrics" : "Fix date range filter reset"}
            className="mt-1 h-9 w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 text-sm text-[var(--text)] placeholder:text-[var(--text-subtle)] focus:border-[var(--accent)] focus:outline-none"
          />
        </div>

        <div>
          <label
            htmlFor="create-body"
            className="block text-xs font-medium text-[var(--text-muted)]"
          >
            {isTask ? "Brief" : "Request"}
          </label>
          <textarea
            id="create-body"
            required
            rows={4}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder={
              isTask
                ? "Describe the scope, constraints, and expected outcome..."
                : "Describe what needs to change in plain sentences..."
            }
            className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] p-3 text-sm text-[var(--text)] placeholder:text-[var(--text-subtle)] focus:border-[var(--accent)] focus:outline-none"
          />
        </div>

        {isTask && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label
                htmlFor="create-pipeline"
                className="block text-xs font-medium text-[var(--text-muted)]"
              >
                Pipeline
              </label>
              <select
                id="create-pipeline"
                value={pipeline}
                onChange={(e) => setPipeline(e.target.value)}
                className="mt-1 h-9 w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2.5 text-sm text-[var(--text)] focus:border-[var(--accent)] focus:outline-none"
              >
                {pipelines.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="create-goal"
                className="block text-xs font-medium text-[var(--text-muted)]"
              >
                Parent goal (optional)
              </label>
              <select
                id="create-goal"
                value={parentKey}
                onChange={(e) => setParentKey(e.target.value)}
                className="mt-1 h-9 w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2.5 text-sm text-[var(--text)] focus:border-[var(--accent)] focus:outline-none"
              >
                <option value="">None</option>
                {projectGoals.map((g) => (
                  <option key={g.key} value={g.key}>
                    {g.key} · {g.title}
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}

        <div className="flex items-center justify-end gap-2 pt-2">
          <Button variant="ghost" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="submit"
            variant="primary"
            size="sm"
            disabled={!title.trim() || !body.trim() || submitting}
          >
            {submitting ? "Creating..." : isTask ? "Create task" : "Create ticket"}
          </Button>
        </div>
      </form>
    </ModalDialog>
  );
}
