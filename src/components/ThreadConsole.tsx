import { Collapsible } from "@base-ui/react/collapsible";
import {
  IconAlertCircle,
  IconArrowDown,
  IconArrowLeft,
  IconCheck,
  IconChevronRight,
  IconClock,
  IconCpu,
  IconLoader2,
  IconMaximize,
  IconMessageQuestion,
  IconMinimize,
  IconPlayerPause,
  IconPlayerPlay,
  IconSend,
  IconSparkles,
  IconSwitchHorizontal,
  IconTerminal2,
  IconTool,
  IconX,
  IconZzz,
} from "@tabler/icons-react";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import { toast } from "sonner";
import {
  isPersonHeldCard,
  useOperationMutation,
  useThreadSubscription,
  useThreadTranscript,
  type CardItem,
  type DataSource,
  type SwapThreadPayload,
  type TaskSummary,
  type ThreadStatus,
  type ThreadSummary,
  type TranscriptEntry,
} from "../api";
import { formatDurationMs, formatShortTime, formatTokens } from "../lib/format";
import { cn } from "../lib/utils";
import { CodeBlock } from "./CodeBlock";
import { RichTranscriptText } from "./RichTranscriptText";
import { isAgentInteractive } from "./StatusIndicator";
import { threadStatusVariant } from "./statusHelpers";
import { Badge } from "./ui/Badge";
import { Button } from "./ui/Button";
import { ModalDialog } from "./ui/Dialog";

export type ComposerRoute = "steer" | "message" | "tell";

/**
 * Routes messages strictly by the selected thread's active task binding:
 * - Current task orchestrator binding (`task.orchestratorThreadId === thread.id`) -> `message`
 * - Current task worker binding (`task.activeThreadId === thread.id`) -> `steer`
 * - All other threads (retired orchestrators, detached workers, reviewers, delegates,
 *   or threads with no loaded task binding) -> `tell`
 */
export function resolveComposerRoute(
  thread: Pick<ThreadSummary, "id" | "role" | "taskKey">,
  task?: Pick<TaskSummary, "activeThreadId" | "orchestratorThreadId"> | null,
): ComposerRoute {
  if (!thread.taskKey || !task) {
    return "tell";
  }
  if (task.orchestratorThreadId && task.orchestratorThreadId === thread.id) {
    return "message";
  }
  if (task.activeThreadId && task.activeThreadId === thread.id) {
    return "steer";
  }
  return "tell";
}

export function buildComposerPayload(
  route: ComposerRoute,
  thread: Pick<ThreadSummary, "id" | "taskKey">,
  text: string,
): Record<string, unknown> {
  if ((route === "steer" || route === "message") && thread.taskKey) {
    return { taskKey: thread.taskKey, threadId: thread.id, text };
  }
  return { threadId: thread.id, text };
}

function deriveToolSummary(entry: TranscriptEntry): string {
  if (entry.summary) return entry.summary;
  const tool = entry.toolName ?? "Tool";
  const argsObj =
    entry.args && typeof entry.args === "object"
      ? (entry.args as Record<string, unknown>)
      : null;

  const path =
    typeof argsObj?.path === "string"
      ? argsObj.path
      : typeof argsObj?.file === "string"
        ? argsObj.file
        : undefined;
  const command =
    typeof argsObj?.command === "string"
      ? argsObj.command
      : typeof argsObj?.cmd === "string"
        ? argsObj.cmd
        : undefined;

  const lower = tool.toLowerCase();
  const suffix = entry.status === "done" ? " ✓" : entry.status === "error" ? " ✗" : "";
  const isWaiting = entry.status === "waiting";
  const isSleeping = entry.status === "sleeping";

  if ((lower.includes("edit") || lower.includes("write") || lower.includes("patch")) && path) {
    const verb = isSleeping
      ? "Sleeping"
      : isWaiting
        ? "Waiting"
        : entry.status === "running"
          ? "Editing"
          : "Edited";
    return `${verb} ${path}${suffix}`;
  }
  if ((lower.includes("run") || lower.includes("bash") || lower.includes("exec")) && command) {
    const shortCmd = command.length > 48 ? `${command.slice(0, 45)}...` : command;
    const verb = isSleeping
      ? "Sleeping"
      : isWaiting
        ? "Waiting"
        : entry.status === "running"
          ? "Running"
          : "Ran";
    return `${verb} ${shortCmd}${suffix}`;
  }
  if (lower.includes("read") && path) {
    const verb = isSleeping
      ? "Sleeping"
      : isWaiting
        ? "Waiting"
        : entry.status === "running"
          ? "Reading"
          : "Read";
    return `${verb} ${path}${suffix}`;
  }
  if (isSleeping) return `Sleeping: ${tool}`;
  if (isWaiting) return `Waiting: ${tool}`;
  return `${tool}${suffix}`;
}

function deriveThinkingSummary(entry: TranscriptEntry): string {
  if (entry.summary) return entry.summary;
  if (entry.streaming || entry.status === "running") return "Thinking...";
  const firstLine = entry.content.split("\n")[0]?.trim() ?? "";
  if (!firstLine) return "Thought process";
  return firstLine.length > 64 ? `${firstLine.slice(0, 61)}...` : firstLine;
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName.toLowerCase();
  return (
    tag === "input" ||
    tag === "textarea" ||
    tag === "select" ||
    target.isContentEditable
  );
}

export type DaemonSwapRole = "worker" | "respondent" | "orchestrator" | "delegate" | "lead";

export function toDaemonSwapRole(role?: string): DaemonSwapRole | undefined {
  if (!role) return undefined;
  const normalized = role.trim().toLowerCase();
  if (
    normalized === "worker" ||
    normalized === "builder" ||
    normalized === "planner" ||
    normalized === "shaper"
  ) {
    return "worker";
  }
  if (
    normalized === "respondent" ||
    normalized === "reviewer" ||
    normalized === "verifier"
  ) {
    return "respondent";
  }
  if (normalized === "orchestrator" || normalized === "delegate" || normalized === "lead") {
    return normalized;
  }
  return undefined;
}

const MODEL_PRESETS = [
  { provider: "anthropic", model: "claude-sonnet-4", label: "Claude Sonnet 4" },
  { provider: "anthropic", model: "claude-opus-4", label: "Claude Opus 4" },
  { provider: "google", model: "gemini-2.5-pro", label: "Gemini 2.5 Pro" },
  { provider: "openai", model: "gpt-5", label: "GPT-5" },
];

interface OptimisticEcho {
  entry: TranscriptEntry;
  baselineIds: Set<string>;
}

export interface ThreadConsoleProps {
  thread: ThreadSummary | null;
  task?: TaskSummary | null;
  openCards?: CardItem[];
  busyCardIds?: Readonly<Record<string, boolean>>;
  source?: DataSource;
  showBackButton?: boolean;
  zoomed?: boolean;
  focusRequestKey?: number;
  onToggleZoom?: () => void;
  onClose?: () => void;
  onOpenTask: (taskKey: string) => void;
  onSendMessage?: (
    route: ComposerRoute,
    thread: ThreadSummary,
    message: string,
    source?: DataSource,
  ) => Promise<void>;
  onDecideCard?: (card: CardItem, optionId: string, note?: string) => Promise<boolean | void>;
  onTogglePause?: (taskKey: string, paused: boolean) => Promise<void>;
  onSwapModel?: (payload: SwapThreadPayload, source?: DataSource) => Promise<void>;
}

function ToolEntryCard({ entry }: { entry: TranscriptEntry }) {
  const [open, setOpen] = useState(false);
  const summary = deriveToolSummary(entry);
  const durationLabel = formatDurationMs(entry.durationMs);
  const formattedArgs = useMemo(() => {
    if (!entry.args) return null;
    if (typeof entry.args === "string") return entry.args;
    return JSON.stringify(entry.args, null, 2);
  }, [entry.args]);
  const outputText = entry.output ?? entry.content;

  return (
    <Collapsible.Root
      open={open}
      onOpenChange={setOpen}
      data-tool-status={entry.status ?? "unspecified"}
      className="rounded-xl border border-[var(--border)] bg-[var(--bg)] overflow-hidden"
    >
      <Collapsible.Trigger
        type="button"
        className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs hover:bg-[var(--surface-muted)]/70 transition-colors cursor-pointer"
      >
        <span className="flex items-center gap-2 min-w-0">
          {entry.status === "running" ? (
            <IconLoader2 size={13} className="shrink-0 animate-spin text-[var(--accent)]" />
          ) : entry.status === "done" ? (
            <IconCheck size={13} className="shrink-0 text-[var(--success)]" />
          ) : entry.status === "error" ? (
            <IconAlertCircle size={13} className="shrink-0 text-[var(--danger)]" />
          ) : entry.status === "sleeping" ? (
            <IconZzz size={13} className="shrink-0 text-[var(--warning)]" />
          ) : entry.status === "waiting" ? (
            <IconClock size={13} className="shrink-0 text-[var(--warning)]" />
          ) : (
            <IconTool size={13} className="shrink-0 text-[var(--text-subtle)]" />
          )}
          <span className="font-mono-code truncate font-medium text-[var(--text)]">
            {summary}
          </span>
        </span>
        <span className="flex shrink-0 items-center gap-2 text-[10px] text-[var(--text-subtle)]">
          {(entry.status === "sleeping" || entry.status === "waiting") && (
            <span className="rounded bg-[var(--warning-soft)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--warning)]">
              {entry.status}
            </span>
          )}
          {durationLabel && <span className="font-mono-code">{durationLabel}</span>}
          <span>{formatShortTime(entry.timestamp)}</span>
          <IconChevronRight
            size={13}
            className={cn("transition-transform duration-150", open && "rotate-90")}
          />
        </span>
      </Collapsible.Trigger>

      <Collapsible.Panel className="border-t border-[var(--border)] bg-[var(--surface)]/70 px-3 py-2.5 space-y-2">
        {formattedArgs && (
          <CodeBlock
            code={formattedArgs}
            lang={typeof entry.args === "string" ? "bash" : "json"}
            label={entry.toolName ? `${entry.toolName} args` : "arguments"}
            compact
          />
        )}
        {entry.diff && <CodeBlock code={entry.diff} lang="diff" label="diff" compact />}
        {outputText && (
          <CodeBlock
            code={outputText}
            lang="bash"
            label={entry.exitCode !== undefined ? `output (exit ${entry.exitCode})` : "output"}
            compact
          />
        )}
        {entry.stderr && (
          <CodeBlock
            code={entry.stderr}
            lang="text"
            label="stderr"
            compact
            className="border-[var(--danger)]/40"
          />
        )}
      </Collapsible.Panel>
    </Collapsible.Root>
  );
}

function ThinkingEntryCard({ entry }: { entry: TranscriptEntry }) {
  const [open, setOpen] = useState(Boolean(entry.streaming));
  const summary = deriveThinkingSummary(entry);
  const durationLabel = formatDurationMs(entry.durationMs);

  return (
    <Collapsible.Root
      open={open}
      onOpenChange={setOpen}
      className="rounded-xl border border-[var(--border)]/80 bg-[var(--surface-muted)]/45 overflow-hidden"
    >
      <Collapsible.Trigger
        type="button"
        className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs hover:bg-[var(--surface-muted)] transition-colors cursor-pointer"
      >
        <span className="flex items-center gap-2 min-w-0">
          <IconSparkles
            size={13}
            className={cn(
              "shrink-0 text-[var(--accent)]",
              (entry.streaming || entry.status === "running") && "animate-pulse",
            )}
          />
          <span className="truncate italic text-[var(--text-muted)]">{summary}</span>
        </span>
        <span className="flex shrink-0 items-center gap-2 text-[10px] text-[var(--text-subtle)]">
          {durationLabel && <span className="font-mono-code">{durationLabel}</span>}
          {entry.tokenCount !== undefined && (
            <span>{formatTokens(entry.tokenCount)}</span>
          )}
          <IconChevronRight
            size={13}
            className={cn("transition-transform duration-150", open && "rotate-90")}
          />
        </span>
      </Collapsible.Trigger>

      <Collapsible.Panel className="border-t border-[var(--border)]/70 px-3 py-2.5">
        <p className="whitespace-pre-wrap break-words border-l-2 border-[var(--accent)]/40 pl-2.5 text-xs leading-relaxed text-[var(--text-muted)]">
          {entry.content}
        </p>
      </Collapsible.Panel>
    </Collapsible.Root>
  );
}

function TranscriptRow({ entry }: { entry: TranscriptEntry }) {
  if (entry.kind === "tool") {
    return <ToolEntryCard entry={entry} />;
  }
  if (entry.kind === "thinking") {
    return <ThinkingEntryCard entry={entry} />;
  }

  return (
    <div
      data-streaming={entry.streaming ? "true" : undefined}
      className={cn(
        "rounded-xl border p-3 text-xs",
        entry.kind === "user"
          ? "border-[var(--accent)]/40 bg-[var(--accent-soft)]/40"
          : entry.kind === "system"
            ? "border-[var(--border)] bg-[var(--surface-muted)]/60 text-[var(--text-muted)]"
            : entry.streaming
              ? "border-[var(--accent)]/50 bg-[var(--surface)]"
              : "border-[var(--border)] bg-[var(--surface)]",
      )}
    >
      <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--text-subtle)]">
        <span className="flex items-center gap-1.5 font-semibold text-[var(--text-muted)]">
          <span>{entry.author}</span>
          {entry.streaming && (
            <span className="inline-flex items-center gap-1 text-[10px] font-normal text-[var(--accent-text)]">
              <span className="inline-block h-1.5 w-1.5 rounded-full bg-[var(--accent)] animate-pulse" />
              Streaming
            </span>
          )}
          {entry.deliveryStatus === "sending" && (
            <span className="text-[10px] font-normal text-[var(--text-subtle)]">Sending...</span>
          )}
          {entry.deliveryStatus === "delivered" && (
            <span className="inline-flex items-center gap-0.5 text-[10px] font-normal text-[var(--success)]">
              <IconCheck size={10} />
              Delivered
            </span>
          )}
          {entry.deliveryStatus === "failed" && (
            <span className="text-[10px] font-normal text-[var(--danger)]">Delivery failed</span>
          )}
        </span>
        <span className="flex items-center gap-2">
          {entry.tokenCount !== undefined && <span>{formatTokens(entry.tokenCount)}</span>}
          <span>{formatShortTime(entry.timestamp)}</span>
        </span>
      </div>
      <div className="mt-1.5">
        <RichTranscriptText content={entry.content} />
      </div>
    </div>
  );
}

export function ThreadConsole({
  thread,
  task = null,
  openCards = [],
  busyCardIds,
  source,
  showBackButton = false,
  zoomed: controlledZoomed,
  focusRequestKey = 0,
  onToggleZoom,
  onClose,
  onOpenTask,
  onSendMessage,
  onDecideCard,
  onTogglePause,
  onSwapModel,
}: ThreadConsoleProps) {
  const opMutation = useOperationMutation();
  const [internalZoomed, setInternalZoomed] = useState(false);
  const zoomed = controlledZoomed ?? internalZoomed;

  const toggleZoom = useCallback(() => {
    if (onToggleZoom) {
      onToggleZoom();
    } else {
      setInternalZoomed((prev) => !prev);
    }
  }, [onToggleZoom]);

  const threadId = thread?.id ?? null;
  useThreadSubscription(threadId);
  const { data: transcript, isLoading } = useThreadTranscript(threadId);

  const [draftsByThread, setDraftsByThread] = useState<Record<string, string>>({});
  const [pendingThreads, setPendingThreads] = useState<Record<string, boolean>>({});
  const [historyByThread, setHistoryByThread] = useState<Record<string, string[]>>({});
  const [historyCursor, setHistoryCursor] = useState<number>(-1);
  const [optimisticByThread, setOptimisticByThread] = useState<Record<string, OptimisticEcho[]>>(
    {},
  );

  const [autoFollow, setAutoFollow] = useState(true);
  const [unreadCount, setUnreadCount] = useState(0);
  const [cardDialogOpen, setCardDialogOpen] = useState(false);
  const [cardNotesById, setCardNotesById] = useState<Record<string, string>>({});
  const [localBusyCardIds, setLocalBusyCardIds] = useState<Record<string, boolean>>({});
  const [swapDialogOpen, setSwapDialogOpen] = useState(false);
  const [swapProvider, setSwapProvider] = useState("anthropic");
  const [swapModel, setSwapModel] = useState("claude-sonnet-4");
  const [swapReason, setSwapReason] = useState("Operator requested model swap");

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const consoleRef = useRef<HTMLElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const lastHandledFocusKeyRef = useRef(0);
  const composerHasFocusRef = useRef(false);
  const prevCanSendRef = useRef(false);
  const prevCommittedCountRef = useRef(0);
  const autoFollowRef = useRef(autoFollow);
  autoFollowRef.current = autoFollow;
  const programmaticScrollRef = useRef(false);
  const retiredServerIdsByThreadRef = useRef<Record<string, Set<string>>>({});

  const draftKey = thread ? `${source ?? "live"}:${thread.id}` : "";
  const draft = draftKey ? (draftsByThread[draftKey] ?? "") : "";
  const sending = draftKey ? Boolean(pendingThreads[draftKey]) : false;
  const sentHistory = draftKey ? (historyByThread[draftKey] ?? []) : [];
  const optimisticEchoes = draftKey ? (optimisticByThread[draftKey] ?? []) : [];

  // Permanently retire delivered optimistic echoes once a matching new server user message arrives
  useEffect(() => {
    if (!draftKey || !transcript?.entries.length) return;
    const currentEchoes = optimisticByThread[draftKey];
    if (!currentEchoes || currentEchoes.length === 0) return;

    const retiredSet =
      retiredServerIdsByThreadRef.current[draftKey] ??
      (retiredServerIdsByThreadRef.current[draftKey] = new Set<string>());

    let changed = false;
    const remaining: OptimisticEcho[] = [];
    for (const echo of currentEchoes) {
      if (echo.entry.deliveryStatus === "delivered") {
        const match = transcript.entries.find(
          (srv) =>
            srv.kind === "user" &&
            !echo.baselineIds.has(srv.id) &&
            !retiredSet.has(srv.id) &&
            srv.content.trim() === echo.entry.content.trim(),
        );
        if (match) {
          retiredSet.add(match.id);
          changed = true;
          continue;
        }
      }
      remaining.push(echo);
    }

    if (changed) {
      setOptimisticByThread((prev) => ({ ...prev, [draftKey]: remaining }));
    }
  }, [draftKey, transcript?.entries, optimisticByThread]);

  const threadOpenCards = useMemo(() => {
    if (!thread) return [];
    return openCards.filter(
      (c) =>
        isPersonHeldCard(c) &&
        (c.threadId === thread.id || (thread.taskKey && c.taskKey === thread.taskKey)),
    );
  }, [openCards, thread]);

  const mergedEntries = useMemo(() => {
    const serverEntries = transcript?.entries ?? [];
    const liveState = transcript?.liveState;
    const liveToolByCallId = new Map(
      (liveState?.activeTools ?? [])
        .filter((t) => Boolean(t.id))
        .map((t) => [t.id!, t]),
    );
    const overlaidCallIds = new Set<string>();

    // Overlay live slot status/output onto matching tool entries by toolCallId (callId)
    const base: TranscriptEntry[] = serverEntries.map((entry) => {
      if (entry.kind === "tool" && entry.toolCallId && liveToolByCallId.has(entry.toolCallId)) {
        const slot = liveToolByCallId.get(entry.toolCallId)!;
        overlaidCallIds.add(entry.toolCallId);
        const slotStatus = slot.status ?? entry.status ?? "running";
        return {
          ...entry,
          status: slotStatus,
          output: slot.output ?? entry.output,
          stderr: slot.stderr ?? entry.stderr,
          diff: slot.diff ?? entry.diff,
          summary: slot.summary ?? entry.summary,
          streaming: slotStatus === "running",
        };
      }
      return entry;
    });

    for (const echo of optimisticEchoes) {
      base.push(echo.entry);
    }

    if (liveState) {
      const nowIso = new Date().toISOString();

      if (liveState.streamingThinking) {
        base.push({
          id: "__live_thinking__",
          timestamp: nowIso,
          kind: "thinking",
          author: "Thinking",
          content: liveState.streamingThinking,
          status: "running",
          streaming: true,
        });
      }

      if (liveState.activeTools) {
        for (const [idx, tool] of liveState.activeTools.entries()) {
          if (tool.id && overlaidCallIds.has(tool.id)) continue;
          const slotStatus = tool.status ?? "running";
          base.push({
            id: `__live_tool_${tool.id ?? idx}`,
            timestamp: tool.startedAt ?? nowIso,
            kind: "tool",
            author: "Tool",
            toolCallId: tool.id,
            toolName: tool.name,
            args: tool.args,
            summary: tool.summary,
            output: tool.output,
            stderr: tool.stderr,
            diff: tool.diff,
            content: "",
            status: slotStatus,
            streaming: slotStatus === "running",
          });
        }
      }

      if (liveState.streamingText) {
        base.push({
          id: "__live_assistant__",
          timestamp: nowIso,
          kind: "assistant",
          author: thread?.title ?? "Agent",
          content: liveState.streamingText,
          status: "running",
          streaming: true,
        });
      }
    }

    return base;
  }, [transcript?.entries, transcript?.liveState, optimisticEchoes, thread?.title]);

  const virtualizer = useVirtualizer({
    count: mergedEntries.length,
    getScrollElement: () => scrollContainerRef.current,
    estimateSize: () => 96,
    overscan: 8,
    initialRect: { width: 480, height: 600 },
    observeElementRect: (instance, cb) => {
      const el = instance.scrollElement;
      if (!el) return;
      const notify = () => {
        const rect = el.getBoundingClientRect();
        cb({
          width: rect.width > 0 ? rect.width : 480,
          height: rect.height > 0 ? rect.height : 600,
        });
      };
      notify();
      if (typeof ResizeObserver === "undefined") return;
      const observer = new ResizeObserver(() => notify());
      observer.observe(el);
      return () => observer.disconnect();
    },
  });

  const totalVirtualSize = virtualizer.getTotalSize();

  const pinToBottom = useCallback(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    programmaticScrollRef.current = true;
    el.scrollTop = el.scrollHeight;
    if (mergedEntries.length > 0) {
      try {
        virtualizer.scrollToIndex(mergedEntries.length - 1, { align: "end" });
      } catch {
        // Ignore scroll errors during unmount
      }
    }
    el.scrollTop = el.scrollHeight;
    programmaticScrollRef.current = false;
  }, [mergedEntries.length, virtualizer]);

  // Reset scroll follow and history cursor when switching threads
  useEffect(() => {
    setAutoFollow(true);
    setUnreadCount(0);
    setHistoryCursor(-1);
    prevCommittedCountRef.current = 0;
  }, [threadId]);

  const committedCount = transcript?.entries.length ?? 0;
  const liveContentKey =
    (transcript?.liveState?.streamingText?.length ?? 0) +
    (transcript?.liveState?.streamingThinking?.length ?? 0) +
    (transcript?.liveState?.activeTools?.length ?? 0);

  // Auto-follow bottom on new entries, live text growth, or total height changes (e.g. expanded cards)
  useEffect(() => {
    const prevCommitted = prevCommittedCountRef.current;
    prevCommittedCountRef.current = committedCount;

    if (mergedEntries.length === 0) return;

    if (autoFollow) {
      pinToBottom();
    } else if (committedCount > prevCommitted && prevCommitted > 0) {
      setUnreadCount((prev) => prev + (committedCount - prevCommitted));
    }
  }, [committedCount, mergedEntries.length, totalVirtualSize, liveContentKey, autoFollow, pinToBottom]);

  // Keep viewport pinned to bottom when container height changes (e.g. composer grows)
  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      if (autoFollowRef.current) {
        pinToBottom();
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [pinToBottom, threadId]);

  // Auto-grow textarea height
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(Math.max(el.scrollHeight, 36), 160)}px`;
  }, [draft, threadId]);

  const effectiveStatus: ThreadStatus = transcript?.status ?? thread?.status ?? "idle";
  const effectiveRetired = Boolean(transcript?.retired || thread?.retired);
  const canSend = Boolean(thread && isAgentInteractive(effectiveStatus, effectiveRetired));

  // Handle each explicit focus request once without re-triggering when canSend changes
  useEffect(() => {
    if (focusRequestKey <= 0 || !threadId) return;
    if (lastHandledFocusKeyRef.current === focusRequestKey) return;
    lastHandledFocusKeyRef.current = focusRequestKey;
    if (canSend && textareaRef.current) {
      textareaRef.current.focus();
    } else if (consoleRef.current) {
      consoleRef.current.focus();
    }
  }, [focusRequestKey, threadId]);

  // Recover focus into the console on retirement ONLY if the composer held focus
  useEffect(() => {
    const wasInteractive = prevCanSendRef.current;
    prevCanSendRef.current = canSend;
    if (wasInteractive && !canSend && composerHasFocusRef.current) {
      composerHasFocusRef.current = false;
      consoleRef.current?.focus();
    }
  }, [canSend]);
  const effectiveModel =
    transcript?.model && transcript.model !== "unknown"
      ? transcript.model
      : (thread?.model ?? "unknown");
  const effectiveTotalTokens = transcript?.totalTokens ?? thread?.totalTokens ?? 0;
  const effectiveInputTokens = transcript?.inputTokens ?? thread?.inputTokens ?? 0;
  const effectiveOutputTokens = transcript?.outputTokens ?? thread?.outputTokens ?? 0;

  const runningToolNames = useMemo(() => {
    const names: string[] = [];
    const seen = new Set<string>();
    const liveTools = transcript?.liveState?.activeTools;
    if (liveTools !== undefined) {
      for (const tool of liveTools) {
        if ((!tool.status || tool.status === "running") && !seen.has(tool.name)) {
          seen.add(tool.name);
          names.push(tool.name);
        }
      }
      return names;
    }
    if (transcript?.activeTool && !seen.has(transcript.activeTool)) {
      seen.add(transcript.activeTool);
      names.push(transcript.activeTool);
    }
    if (transcript?.live !== false) {
      for (const entry of transcript?.entries ?? []) {
        if (
          entry.kind === "tool" &&
          entry.status === "running" &&
          entry.toolName &&
          !seen.has(entry.toolName)
        ) {
          seen.add(entry.toolName);
          names.push(entry.toolName);
        }
      }
    }
    return names;
  }, [transcript?.liveState?.activeTools, transcript?.activeTool, transcript?.live, transcript?.entries]);

  const isLiveStreaming = Boolean(
    thread &&
      (effectiveStatus === "running" ||
        transcript?.live ||
        runningToolNames.length > 0 ||
        Boolean(transcript?.liveState?.streamingText) ||
        Boolean(transcript?.liveState?.streamingThinking)),
  );

  const composerRoute: ComposerRoute = thread ? resolveComposerRoute(thread, task) : "tell";

  // Keyboard shortcuts: z (zoom), c (answer card), s (swap model), p (pause/resume)
  useEffect(() => {
    if (!thread) return;
    const handleKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (cardDialogOpen || swapDialogOpen) return;
      if (e.key === "Escape" && zoomed) {
        e.preventDefault();
        toggleZoom();
        return;
      }
      if (isEditableElement(e.target)) return;
      const key = e.key.toLowerCase();
      if (key === "z") {
        e.preventDefault();
        toggleZoom();
      } else if (key === "c" && threadOpenCards.length > 0) {
        e.preventDefault();
        setCardDialogOpen(true);
      } else if (key === "s") {
        e.preventDefault();
        setSwapDialogOpen(true);
      } else if (key === "p" && task && onTogglePause) {
        e.preventDefault();
        void onTogglePause(task.key, task.paused);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [
    thread,
    zoomed,
    toggleZoom,
    cardDialogOpen,
    swapDialogOpen,
    threadOpenCards.length,
    task,
    onTogglePause,
  ]);

  const handleScroll = useCallback(() => {
    if (programmaticScrollRef.current) return;
    const el = scrollContainerRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    if (distanceFromBottom > 48) {
      setAutoFollow(false);
    } else if (distanceFromBottom <= 24) {
      setAutoFollow(true);
      setUnreadCount(0);
    }
  }, []);

  const handleJumpToLatest = useCallback(() => {
    setAutoFollow(true);
    setUnreadCount(0);
    pinToBottom();
  }, [pinToBottom]);

  const setDraft = useCallback(
    (value: string) => {
      if (!draftKey) return;
      setDraftsByThread((prev) => ({ ...prev, [draftKey]: value }));
    },
    [draftKey],
  );

  const sendCurrentDraft = useCallback(async () => {
    if (!thread || !draftKey || !canSend) return;
    const trimmed = draft.trim();
    if (!trimmed || sending) return;

    const boundSource = source;
    const route = resolveComposerRoute(thread, task);
    const optimisticId = `opt-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const baselineIds = new Set((transcript?.entries ?? []).map((e) => e.id));
    const optimisticEntry: TranscriptEntry = {
      id: optimisticId,
      timestamp: new Date().toISOString(),
      kind: "user",
      author: "You",
      content: trimmed,
      optimistic: true,
      deliveryStatus: "sending",
    };

    setPendingThreads((prev) => ({ ...prev, [draftKey]: true }));
    setOptimisticByThread((prev) => ({
      ...prev,
      [draftKey]: [...(prev[draftKey] ?? []), { entry: optimisticEntry, baselineIds }],
    }));

    try {
      if (onSendMessage) {
        await onSendMessage(route, thread, trimmed, boundSource);
      } else {
        await opMutation.mutateAsync({
          name: route,
          payload: buildComposerPayload(route, thread, trimmed),
          source: boundSource,
        });
      }

      setOptimisticByThread((prev) => ({
        ...prev,
        [draftKey]: (prev[draftKey] ?? []).map((item) =>
          item.entry.id === optimisticId
            ? { ...item, entry: { ...item.entry, deliveryStatus: "delivered" } }
            : item,
        ),
      }));
      setHistoryByThread((prev) => ({
        ...prev,
        [draftKey]: [...(prev[draftKey] ?? []), trimmed],
      }));
      setHistoryCursor(-1);
      setDraftsByThread((prev) => {
        if ((prev[draftKey] ?? "").trim() !== trimmed) return prev;
        return { ...prev, [draftKey]: "" };
      });
    } catch {
      setOptimisticByThread((prev) => ({
        ...prev,
        [draftKey]: (prev[draftKey] ?? []).map((item) =>
          item.entry.id === optimisticId
            ? { ...item, entry: { ...item.entry, deliveryStatus: "failed" } }
            : item,
        ),
      }));
    } finally {
      setPendingThreads((prev) => {
        if (!prev[draftKey]) return prev;
        const next = { ...prev };
        delete next[draftKey];
        return next;
      });
    }
  }, [thread, draftKey, canSend, draft, sending, source, task, transcript?.entries, onSendMessage, opMutation]);

  const handleFormSubmit = (e: FormEvent) => {
    e.preventDefault();
    void sendCurrentDraft();
  };

  const handleComposerKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void sendCurrentDraft();
      return;
    }

    if (e.key === "ArrowUp" && sentHistory.length > 0 && (draft === "" || historyCursor >= 0)) {
      e.preventDefault();
      const nextCursor =
        historyCursor < 0 ? sentHistory.length - 1 : Math.max(0, historyCursor - 1);
      setHistoryCursor(nextCursor);
      setDraft(sentHistory[nextCursor] ?? "");
      return;
    }

    if (e.key === "ArrowDown" && historyCursor >= 0) {
      e.preventDefault();
      if (historyCursor >= sentHistory.length - 1) {
        setHistoryCursor(-1);
        setDraft("");
      } else {
        const nextCursor = historyCursor + 1;
        setHistoryCursor(nextCursor);
        setDraft(sentHistory[nextCursor] ?? "");
      }
    }
  };

  const handleConfirmSwap = async (e: FormEvent) => {
    e.preventDefault();
    if (!thread || !swapModel.trim()) return;
    // Target exclusively by threadId (never both task + thread), while retaining
    // the daemon-schema role (`worker` | `respondent` | `orchestrator` | `delegate` | `lead`)
    // and project for multi-role disambiguation.
    const daemonRole = toDaemonSwapRole(thread.role);
    const payload: SwapThreadPayload = {
      threadId: thread.id,
      provider: swapProvider.trim() || "anthropic",
      model: swapModel.trim(),
      reason: swapReason.trim() || "Operator model swap",
      ...(daemonRole ? { role: daemonRole } : {}),
      ...(thread.projectId ? { project: thread.projectId } : {}),
    };
    try {
      if (onSwapModel) {
        await onSwapModel(payload, source);
      } else {
        await opMutation.mutateAsync({
          name: "swap-thread",
          payload,
          source,
        });
        toast.success(`Swapped model to ${payload.model}`);
      }
      setSwapDialogOpen(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to swap model");
    }
  };

  const handleAnswerInlineCard = async (card: CardItem, optionId: string) => {
    if (localBusyCardIds[card.id] || busyCardIds?.[card.id]) {
      return;
    }
    const note = (cardNotesById[card.id] ?? "").trim() || undefined;
    setLocalBusyCardIds((prev) => ({ ...prev, [card.id]: true }));
    try {
      if (onDecideCard) {
        const result = await onDecideCard(card, optionId, note);
        if (result === false) {
          return;
        }
      } else {
        await opMutation.mutateAsync({
          name: "decide",
          payload: note ? { cardId: card.id, optionId, note } : { cardId: card.id, optionId },
          source,
        });
        toast.success("Decision recorded");
      }
      setCardNotesById((prev) => {
        if (!(card.id in prev)) return prev;
        const next = { ...prev };
        delete next[card.id];
        return next;
      });
      if (threadOpenCards.length <= 1) {
        setCardDialogOpen(false);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to answer card");
    } finally {
      setLocalBusyCardIds((prev) => {
        if (!prev[card.id]) return prev;
        const next = { ...prev };
        delete next[card.id];
        return next;
      });
    }
  };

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

  const virtualItems = virtualizer.getVirtualItems();

  return (
    <aside
      ref={consoleRef}
      tabIndex={-1}
      aria-label={`Thread ${thread.title}`}
      data-zoomed={zoomed ? "true" : "false"}
      className={cn(
        "flex h-full flex-col bg-[var(--surface)] text-[var(--text)] focus:outline-none",
        zoomed && "fixed inset-0 z-40 shadow-[var(--shadow-lg)]",
      )}
    >
      <header className="border-b border-[var(--border)] px-3.5 py-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            {showBackButton && onClose && !zoomed && (
              <Button variant="ghost" size="icon" aria-label="Back to threads" onClick={onClose}>
                <IconArrowLeft size={16} />
              </Button>
            )}
            <IconTerminal2 size={15} className="shrink-0 text-[var(--accent)]" />
            <h2 className="truncate text-sm font-semibold">{thread.title}</h2>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            {threadOpenCards.length > 0 && (
              <Button
                variant="outline"
                size="xs"
                aria-label="Answer open card"
                title="Answer open card (c)"
                onClick={() => setCardDialogOpen(true)}
                className="border-[var(--warning)]/50 text-[var(--warning)]"
              >
                <IconMessageQuestion size={13} />
                <span className="hidden sm:inline">Card</span>
                <span className="font-mono-code text-[10px]">({threadOpenCards.length})</span>
              </Button>
            )}

            <Button
              variant="ghost"
              size="icon"
              aria-label="Swap model"
              title="Swap model (s)"
              onClick={() => {
                setSwapModel(effectiveModel);
                setSwapDialogOpen(true);
              }}
            >
              <IconSwitchHorizontal size={15} />
            </Button>

            {task && onTogglePause && (
              <Button
                variant="ghost"
                size="icon"
                aria-label={task.paused ? `Resume ${task.key}` : `Pause ${task.key}`}
                title={task.paused ? "Resume task (p)" : "Pause task (p)"}
                onClick={() => void onTogglePause(task.key, task.paused)}
              >
                {task.paused ? <IconPlayerPlay size={15} /> : <IconPlayerPause size={15} />}
              </Button>
            )}

            <Button
              variant="ghost"
              size="icon"
              aria-label={zoomed ? "Exit full-screen console" : "Zoom thread console"}
              title={zoomed ? "Exit zoom (z)" : "Zoom console (z)"}
              onClick={toggleZoom}
            >
              {zoomed ? <IconMinimize size={15} /> : <IconMaximize size={15} />}
            </Button>

            {!showBackButton && onClose && (
              <Button variant="ghost" size="icon" aria-label="Close thread pane" onClick={onClose}>
                <IconX size={15} />
              </Button>
            )}
          </div>
        </div>

        <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px]">
          <Badge variant={threadStatusVariant(effectiveStatus)}>{effectiveStatus}</Badge>
          <span className="inline-flex items-center gap-1 rounded bg-[var(--surface-muted)] px-1.5 py-0.5 text-[var(--text-muted)]">
            <IconCpu size={11} />
            {effectiveModel}
          </span>
          <span
            className="text-[var(--text-subtle)]"
            title={`Input: ${formatTokens(effectiveInputTokens)} · Output: ${formatTokens(effectiveOutputTokens)}`}
          >
            {formatTokens(effectiveTotalTokens)}
          </span>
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

      <div className="relative flex-1 overflow-hidden">
        <div
          ref={scrollContainerRef}
          onScroll={handleScroll}
          data-testid="thread-scroll-container"
          className="h-full overflow-y-auto px-3.5 py-3"
        >
          {isLoading ? (
            <p className="text-xs text-[var(--text-muted)]">Loading transcript...</p>
          ) : mergedEntries.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)]">No transcript messages yet.</p>
          ) : (
            <div
              style={{
                height: `${totalVirtualSize}px`,
                width: "100%",
                position: "relative",
              }}
            >
              {virtualItems.map((virtualItem) => {
                const entry = mergedEntries[virtualItem.index];
                if (!entry) return null;
                return (
                  <div
                    key={entry.id}
                    data-index={virtualItem.index}
                    ref={virtualizer.measureElement}
                    style={{
                      position: "absolute",
                      top: 0,
                      left: 0,
                      width: "100%",
                      transform: `translateY(${virtualItem.start}px)`,
                    }}
                    className="pb-2.5"
                  >
                    <TranscriptRow entry={entry} />
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {!autoFollow && (
          <div className="pointer-events-none absolute inset-x-0 bottom-3 flex justify-center">
            <Button
              variant="primary"
              size="xs"
              onClick={handleJumpToLatest}
              className="pointer-events-auto rounded-full shadow-[var(--shadow-sm)]"
            >
              <IconArrowDown size={12} />
              <span>Jump to latest</span>
              {unreadCount > 0 && (
                <span data-testid="unread-count" className="font-mono-code">
                  ({unreadCount})
                </span>
              )}
            </Button>
          </div>
        )}
      </div>

      {isLiveStreaming && (
        <div
          role="status"
          aria-live="polite"
          className="flex items-center justify-between gap-2 border-t border-[var(--border)] bg-[var(--accent-soft)]/35 px-3.5 py-1.5 text-[11px] text-[var(--accent-text)]"
        >
          <span className="flex items-center gap-2 min-w-0">
            <span
              className="inline-block h-2 w-2 shrink-0 rounded-full bg-[var(--accent)] animate-pulse"
              aria-hidden="true"
            />
            <span className="truncate font-medium">
              {runningToolNames.length > 0
                ? `Running ${runningToolNames.join(", ")}...`
                : transcript?.liveState?.streamingThinking && !transcript?.liveState?.streamingText
                  ? "Streaming thinking..."
                  : transcript?.liveState?.streamingText
                    ? "Streaming reply..."
                    : effectiveStatus === "waiting"
                      ? "Live session · waiting for input"
                      : "Streaming live turn..."}
            </span>
          </span>
          <span className="font-mono-code shrink-0 text-[10px] opacity-80">{effectiveModel}</span>
        </div>
      )}

      {canSend ? (
        <form
          onSubmit={handleFormSubmit}
          className="border-t border-[var(--border)] bg-[var(--surface)] p-3 space-y-1.5"
        >
          <div className="flex items-end gap-2">
            <textarea
              ref={textareaRef}
              rows={1}
              value={draft}
              onChange={(e) => {
                setHistoryCursor(-1);
                setDraft(e.target.value);
              }}
              onFocus={() => {
                composerHasFocusRef.current = true;
              }}
              onBlur={() => {
                composerHasFocusRef.current = false;
              }}
              onKeyDown={handleComposerKeyDown}
              placeholder={`Message ${thread.title}...`}
              aria-label="Send message to thread"
              className="min-h-[36px] max-h-[160px] flex-1 resize-none rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2.5 py-2 text-xs leading-relaxed text-[var(--text)] placeholder:text-[var(--text-subtle)] focus:border-[var(--accent)] focus:outline-none"
            />
            <Button
              type="submit"
              variant="primary"
              size="sm"
              disabled={!draft.trim() || sending}
              className="shrink-0"
            >
              <IconSend size={13} />
              Send
            </Button>
          </div>
          <div className="flex items-center justify-between text-[10px] text-[var(--text-subtle)]">
            <span>Enter to send · Shift+Enter newline · ↑/↓ history</span>
            <span
              data-testid="composer-route-badge"
              className="font-mono-code rounded bg-[var(--surface-muted)] px-1.5 py-0.5 text-[var(--text-muted)]"
            >
              {composerRoute}
            </span>
          </div>
        </form>
      ) : (
        <div
          role="status"
          className="border-t border-[var(--border)] bg-[var(--surface-muted)]/60 px-3 py-2.5 text-center text-xs text-[var(--text-muted)]"
        >
          This agent session is retired. Transcript is read-only.
        </div>
      )}

      <ModalDialog
        open={cardDialogOpen}
        onOpenChange={setCardDialogOpen}
        title="Answer open card"
        description={
          threadOpenCards.length > 0
            ? `${threadOpenCards.length} open card${threadOpenCards.length === 1 ? "" : "s"} for ${thread.title}`
            : "No open cards for this thread."
        }
      >
        {threadOpenCards.length === 0 ? (
          <p className="text-xs text-[var(--text-muted)]">All cards have been answered.</p>
        ) : (
          <div className="space-y-4">
            {threadOpenCards.map((card) => {
              const isCardBusy = Boolean(localBusyCardIds[card.id] || busyCardIds?.[card.id]);
              return (
                <div
                  key={card.id}
                  data-card-id={card.id}
                  className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3 space-y-2.5"
                >
                  <div>
                    <p className="text-sm font-semibold text-[var(--text)]">{card.title}</p>
                    <p className="mt-1 text-xs text-[var(--text-muted)]">{card.question}</p>
                  </div>
                  <input
                    type="text"
                    value={cardNotesById[card.id] ?? ""}
                    onChange={(e) =>
                      setCardNotesById((prev) => ({ ...prev, [card.id]: e.target.value }))
                    }
                    placeholder="Optional note..."
                    aria-label={`Decision note for ${card.title}`}
                    disabled={isCardBusy}
                    className="h-8 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 text-xs text-[var(--text)] focus:border-[var(--accent)] focus:outline-none disabled:opacity-50"
                  />
                  <div className="flex flex-wrap gap-1.5">
                    {card.options.map((opt) => (
                      <Button
                        key={opt.id}
                        variant={opt.suggested ? "primary" : "outline"}
                        size="xs"
                        disabled={isCardBusy}
                        onClick={() => void handleAnswerInlineCard(card, opt.id)}
                      >
                        {opt.label}
                      </Button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </ModalDialog>

      <ModalDialog
        open={swapDialogOpen}
        onOpenChange={setSwapDialogOpen}
        title="Swap thread model"
        description={`Switch the active model for ${thread.title} via swap-thread.`}
      >
        <form onSubmit={handleConfirmSwap} className="space-y-3">
          <div className="flex flex-wrap gap-1.5">
            {MODEL_PRESETS.map((preset) => (
              <button
                key={preset.model}
                type="button"
                onClick={() => {
                  setSwapProvider(preset.provider);
                  setSwapModel(preset.model);
                }}
                className={cn(
                  "rounded-md border px-2 py-1 text-xs cursor-pointer transition-colors",
                  swapModel === preset.model
                    ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]"
                    : "border-[var(--border)] bg-[var(--bg)] text-[var(--text-muted)] hover:text-[var(--text)]",
                )}
              >
                {preset.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <label className="space-y-1 text-xs">
              <span className="font-medium text-[var(--text-muted)]">Provider</span>
              <input
                type="text"
                value={swapProvider}
                onChange={(e) => setSwapProvider(e.target.value)}
                aria-label="Model provider"
                className="h-8 w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2.5 text-xs text-[var(--text)] focus:border-[var(--accent)] focus:outline-none"
              />
            </label>
            <label className="space-y-1 text-xs">
              <span className="font-medium text-[var(--text-muted)]">Model</span>
              <input
                type="text"
                value={swapModel}
                onChange={(e) => setSwapModel(e.target.value)}
                aria-label="Model name"
                className="h-8 w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2.5 text-xs text-[var(--text)] focus:border-[var(--accent)] focus:outline-none"
              />
            </label>
          </div>

          <label className="block space-y-1 text-xs">
            <span className="font-medium text-[var(--text-muted)]">Reason</span>
            <input
              type="text"
              value={swapReason}
              onChange={(e) => setSwapReason(e.target.value)}
              aria-label="Swap reason"
              className="h-8 w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2.5 text-xs text-[var(--text)] focus:border-[var(--accent)] focus:outline-none"
            />
          </label>

          <div className="flex justify-end gap-2 pt-1">
            <Button variant="ghost" size="sm" onClick={() => setSwapDialogOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" size="sm" disabled={!swapModel.trim()}>
              Swap model
            </Button>
          </div>
        </form>
      </ModalDialog>
    </aside>
  );
}
