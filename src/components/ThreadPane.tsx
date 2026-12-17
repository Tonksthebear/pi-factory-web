import { IconArrowLeft, IconCpu, IconSend, IconTerminal2, IconX } from "@tabler/icons-react";
import { useState, type FormEvent } from "react";
import { useThreadTranscript, type DataSource, type ThreadSummary } from "../api";
import { formatShortTime, formatTokens } from "../lib/format";
import { cn } from "../lib/utils";
import { threadStatusVariant } from "./statusHelpers";
import { Badge } from "./ui/Badge";
import { Button } from "./ui/Button";

export interface ThreadPaneProps {
  thread: ThreadSummary | null;
  source?: DataSource;
  showBackButton?: boolean;
  onClose?: () => void;
  onOpenTask: (taskKey: string) => void;
  onSendMessage: (threadId: string, message: string, source?: DataSource) => Promise<void>;
}

export function ThreadPane({
  thread,
  source,
  showBackButton = false,
  onClose,
  onOpenTask,
  onSendMessage,
}: ThreadPaneProps) {
  const [draftsByThread, setDraftsByThread] = useState<Record<string, string>>({});
  const [pendingThreads, setPendingThreads] = useState<Record<string, boolean>>({});
  const { data: transcript, isLoading } = useThreadTranscript(thread?.id ?? null);

  if (!thread) {
    return (
      <aside
        aria-label="Thread console"
        className="flex h-full flex-col items-center justify-center bg-[var(--surface)] p-6 text-center"
      >
        <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--surface-muted)] text-[var(--text-subtle)]">
          <IconTerminal2 size={20} />
        </span>
        <p className="mt-3 text-sm font-medium text-[var(--text)]">No thread selected</p>
        <p className="mt-1 max-w-[22ch] text-xs text-[var(--text-muted)]">
          Click a card, running task, or agent thread to inspect its live transcript.
        </p>
      </aside>
    );
  }

  const threadId = thread.id;
  const draftKey = `${source ?? "live"}:${threadId}`;
  const draft = draftsByThread[draftKey] ?? "";
  const sending = Boolean(pendingThreads[draftKey]);

  const setDraft = (value: string) => {
    setDraftsByThread((prev) => ({ ...prev, [draftKey]: value }));
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed || sending) return;
    const boundSource = source;
    setPendingThreads((prev) => ({ ...prev, [draftKey]: true }));
    try {
      await onSendMessage(threadId, trimmed, boundSource);
      setDraftsByThread((prev) => {
        if ((prev[draftKey] ?? "").trim() !== trimmed) return prev;
        return { ...prev, [draftKey]: "" };
      });
    } catch {
      // Keep the draft intact when delivery fails
    } finally {
      setPendingThreads((prev) => {
        if (!prev[draftKey]) return prev;
        const next = { ...prev };
        delete next[draftKey];
        return next;
      });
    }
  };

  return (
    <aside
      aria-label={`Thread ${thread.title}`}
      className="flex h-full flex-col bg-[var(--surface)] text-[var(--text)]"
    >
      <header className="border-b border-[var(--border)] px-3.5 py-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            {showBackButton && onClose && (
              <Button variant="ghost" size="icon" aria-label="Back to threads" onClick={onClose}>
                <IconArrowLeft size={16} />
              </Button>
            )}
            <IconTerminal2 size={15} className="shrink-0 text-[var(--accent)]" />
            <h2 className="truncate text-sm font-semibold">{thread.title}</h2>
          </div>
          {!showBackButton && onClose && (
            <Button variant="ghost" size="icon" aria-label="Close thread pane" onClick={onClose}>
              <IconX size={15} />
            </Button>
          )}
        </div>

        <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px]">
          <Badge variant={threadStatusVariant(thread.status)}>{thread.status}</Badge>
          <span className="inline-flex items-center gap-1 rounded bg-[var(--surface-muted)] px-1.5 py-0.5 text-[var(--text-muted)]">
            <IconCpu size={11} />
            {thread.model}
          </span>
          <span className="text-[var(--text-subtle)]">{formatTokens(thread.totalTokens)}</span>
          {thread.taskKey && (
            <button
              type="button"
              onClick={() => onOpenTask(thread.taskKey!)}
              className="font-mono-code rounded bg-[var(--surface-muted)] px-1.5 py-0.5 text-[var(--text)] hover:bg-[var(--accent-soft)] hover:text-[var(--accent-text)] cursor-pointer"
            >
              {thread.taskKey}
            </button>
          )}
        </div>
      </header>

      <div className="flex-1 overflow-y-auto p-3.5 space-y-3">
        {isLoading ? (
          <p className="text-xs text-[var(--text-muted)]">Loading transcript...</p>
        ) : !transcript || transcript.entries.length === 0 ? (
          <p className="text-xs text-[var(--text-muted)]">No transcript messages yet.</p>
        ) : (
          transcript.entries.map((entry) => (
            <div
              key={entry.id}
              className={cn(
                "rounded-xl border p-3 text-xs",
                entry.kind === "user"
                  ? "border-[var(--accent)]/40 bg-[var(--accent-soft)]/40"
                  : entry.kind === "tool"
                    ? "border-[var(--border)] bg-[var(--bg)] font-mono-code"
                    : entry.kind === "system"
                      ? "border-[var(--border)] bg-[var(--surface-muted)]/60 text-[var(--text-muted)]"
                      : "border-[var(--border)] bg-[var(--surface)]",
              )}
            >
              <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--text-subtle)]">
                <span className="font-semibold text-[var(--text-muted)]">
                  {entry.toolName ? `${entry.author}: ${entry.toolName}` : entry.author}
                </span>
                <span>{formatShortTime(entry.timestamp)}</span>
              </div>
              <p className="mt-1.5 whitespace-pre-wrap break-words leading-relaxed text-[var(--text)]">
                {entry.content}
              </p>
            </div>
          ))
        )}
      </div>

      <form
        onSubmit={handleSubmit}
        className="border-t border-[var(--border)] p-3 flex items-center gap-2"
      >
        <input
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={`Message ${thread.title}...`}
          aria-label="Send message to thread"
          className="h-8 flex-1 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2.5 text-xs text-[var(--text)] placeholder:text-[var(--text-subtle)] focus:border-[var(--accent)] focus:outline-none"
        />
        <Button type="submit" variant="primary" size="xs" disabled={!draft.trim() || sending}>
          <IconSend size={13} />
          Send
        </Button>
      </form>
    </aside>
  );
}
