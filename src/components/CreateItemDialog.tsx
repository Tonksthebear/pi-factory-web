import { IconChevronDown, IconChevronRight, IconSparkles } from "@tabler/icons-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { DataSource, PipelineSummary, ProjectSummary, TaskSummary } from "../api";
import { Button } from "./ui/Button";
import { ModalDialog } from "./ui/Dialog";

export interface CreateItemDialogProps {
  open: boolean;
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
    proof?: string[];
    pipeline?: string;
    parentKey?: string;
    start?: boolean;
    source?: DataSource;
  }) => Promise<void>;
  onCreateTicket: (input: {
    projectId: string;
    title?: string;
    request: string;
    source?: DataSource;
  }) => Promise<void>;
}

export function CreateItemDialog({
  open,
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
  const [request, setRequest] = useState("");
  const [structured, setStructured] = useState(false);
  const [title, setTitle] = useState("");
  const [brief, setBrief] = useState("");
  const [criteriaText, setCriteriaText] = useState("");
  const [pipeline, setPipeline] = useState(pipelines[0]?.id ?? "");
  const [parentKey, setParentKey] = useState("");
  const [saveAsDraft, setSaveAsDraft] = useState(false);

  const prevOpenRef = useRef(false);
  const openedSourceRef = useRef<DataSource | undefined>(undefined);

  useEffect(() => {
    if (open && !prevOpenRef.current) {
      openedSourceRef.current = source;
      setProjectId(defaultProjectId ?? projects[0]?.id ?? "");
      setRequest("");
      setStructured(false);
      setTitle("");
      setBrief("");
      setCriteriaText("");
      setPipeline(pipelines[0]?.id ?? "");
      setParentKey("");
      setSaveAsDraft(false);
    } else if (!open) {
      openedSourceRef.current = undefined;
    }
    prevOpenRef.current = open;
  }, [open, source, defaultProjectId, projects, pipelines]);

  useEffect(() => {
    if (open && openedSourceRef.current && source && source !== openedSourceRef.current) {
      onClose();
    }
  }, [open, source, onClose]);

  useEffect(() => {
    if (!open) return;
    if (!projectId && projects[0]?.id) {
      setProjectId(defaultProjectId ?? projects[0].id);
    }
    if (!pipeline && pipelines[0]?.id) {
      setPipeline(pipelines[0].id);
    }
  }, [open, projectId, pipeline, defaultProjectId, projects, pipelines]);

  const projectGoals = goals.filter(
    (g) => g.projectId === projectId && g.phase !== "done" && g.phase !== "cancelled",
  );

  const canSubmit = structured
    ? Boolean(projectId && title.trim() && brief.trim() && !submitting)
    : Boolean(projectId && request.trim() && !submitting);

  const handleToggleStructured = () => {
    setStructured((prev) => {
      const next = !prev;
      if (next && !brief.trim() && request.trim()) {
        setBrief(request);
      } else if (!next && !request.trim() && brief.trim()) {
        setRequest(brief);
      }
      return next;
    });
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!canSubmit) return;

    const boundSource = openedSourceRef.current ?? source;
    if (structured) {
      const proof = criteriaText
        .split(/\r?\n/)
        .map((line) => line.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, "").trim())
        .filter(Boolean);

      await onCreateTask({
        projectId,
        title: title.trim(),
        brief: brief.trim(),
        proof: proof.length > 0 ? proof : undefined,
        pipeline: pipeline || undefined,
        parentKey: parentKey || undefined,
        start: saveAsDraft ? false : true,
        source: boundSource,
      });
    } else {
      const trimmedRequest = request.trim();
      const firstLine = trimmedRequest.split(/\r?\n/)[0]!.trim();
      const derivedTitle = firstLine.length > 72 ? `${firstLine.slice(0, 69)}...` : firstLine;
      await onCreateTicket({
        projectId,
        title: derivedTitle,
        request: trimmedRequest,
        source: boundSource,
      });
    }
    onClose();
  };

  return (
    <ModalDialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onClose();
      }}
      title="New task"
      description={
        structured
          ? "Define an explicit brief, acceptance criteria, and pipeline to skip shaping."
          : "Describe what you want done. The orchestrator will shape it into a brief and criteria."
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

        {!structured ? (
          <div>
            <label
              htmlFor="create-request"
              className="flex items-center justify-between text-xs font-medium text-[var(--text-muted)]"
            >
              <span>What should Factory build or fix?</span>
              <span className="inline-flex items-center gap-1 text-[11px] font-normal text-[var(--accent-text)]">
                <IconSparkles size={12} aria-hidden="true" />
                Auto-shaped
              </span>
            </label>
            <textarea
              id="create-request"
              required
              autoFocus
              rows={4}
              value={request}
              onChange={(e) => setRequest(e.target.value)}
              placeholder="Describe the change in plain words, e.g. Add CSV export headers to reconciled ledger downloads..."
              className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] p-3 text-sm text-[var(--text)] placeholder:text-[var(--text-subtle)] focus:border-[var(--accent)] focus:outline-none"
            />
          </div>
        ) : (
          <div className="space-y-3">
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
                placeholder="Add webhook retry metrics"
                className="mt-1 h-9 w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 text-sm text-[var(--text)] placeholder:text-[var(--text-subtle)] focus:border-[var(--accent)] focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="create-brief"
                className="block text-xs font-medium text-[var(--text-muted)]"
              >
                Brief
              </label>
              <textarea
                id="create-brief"
                required
                rows={3}
                value={brief}
                onChange={(e) => setBrief(e.target.value)}
                placeholder="Describe the scope, constraints, and expected outcome..."
                className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] p-2.5 text-sm text-[var(--text)] placeholder:text-[var(--text-subtle)] focus:border-[var(--accent)] focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="create-criteria"
                className="block text-xs font-medium text-[var(--text-muted)]"
              >
                Acceptance criteria (one per line, optional)
              </label>
              <textarea
                id="create-criteria"
                rows={3}
                value={criteriaText}
                onChange={(e) => setCriteriaText(e.target.value)}
                placeholder={"1. Exports include UTF-8 column headers\n2. Unit tests cover empty datasets"}
                className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] p-2.5 text-xs text-[var(--text)] placeholder:text-[var(--text-subtle)] focus:border-[var(--accent)] focus:outline-none"
              />
            </div>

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

            <label className="flex items-center gap-2 text-xs text-[var(--text-muted)] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={saveAsDraft}
                onChange={(e) => setSaveAsDraft(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-[var(--border)] accent-[var(--accent)]"
              />
              <span>Save as draft (do not start immediately)</span>
            </label>
          </div>
        )}

        <div className="border-t border-[var(--border)] pt-2.5">
          <button
            type="button"
            aria-expanded={structured}
            onClick={handleToggleStructured}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text)] cursor-pointer"
          >
            {structured ? <IconChevronDown size={14} /> : <IconChevronRight size={14} />}
            <span>Structured (skip shaping)</span>
          </button>
        </div>

        <div className="flex items-center justify-end gap-2 pt-1">
          <Button variant="ghost" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" size="sm" disabled={!canSubmit}>
            {submitting ? "Creating..." : saveAsDraft && structured ? "Save draft" : "Create task"}
          </Button>
        </div>
      </form>
    </ModalDialog>
  );
}
