import {
  isPersonHeldCard,
  type AcceptanceCriterion,
  BootstrapResponse,
  CardItem,
  CardOption,
  CheckOutcome,
  CreateTaskPayload,
  CreateTicketPayload,
  CriterionStatus,
  DecidePayload,
  DelegateInfo,
  DelegateNote,
  DelegateStatus,
  FactoryEvent,
  FactoryOperationName,
  GateCheckResult,
  GateReviewResult,
  GateRun,
  OperationPayload,
  OperationResponse,
  PipelineSummary,
  ProjectSummary,
  ReviewOutcome,
  SwapThreadPayload,
  TaskDependency,
  TaskDetail,
  TaskKeyPayload,
  TaskKind,
  TaskPhase,
  TaskSummary,
  TellPersonPayload,
  ThreadMessagePayload,
  ThreadStatus,
  ThreadSummary,
  ThreadTranscript,
  TranscriptEntry,
  TranscriptEntryKind,
  WsFrame,
} from "./types";

type JsonRecord = Record<string, unknown>;

function asRecord(value: unknown): JsonRecord {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as JsonRecord)
    : {};
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function asString(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function asOptionalString(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

function asNumber(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function asBoolean(value: unknown, fallback = false): boolean {
  if (typeof value === "boolean") return value;
  if (typeof value === "number") return value !== 0;
  return fallback;
}

function parseJsonArray(raw: unknown): unknown[] {
  if (Array.isArray(raw)) return raw;
  if (typeof raw !== "string" || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function normalizePhase(raw: unknown): TaskPhase {
  const val = asString(raw, "queued").toLowerCase();
  if (
    val === "queued" ||
    val === "active" ||
    val === "running" ||
    val === "review" ||
    val === "blocked" ||
    val === "paused" ||
    val === "done" ||
    val === "cancelled"
  ) {
    return val;
  }
  if (val === "working" || val === "gating" || val === "acting") return "running";
  if (val === "drafting" || val === "shaping") return "queued";
  return "active";
}

function normalizeThreadStatus(raw: unknown): ThreadStatus {
  const val = asString(raw, "idle").toLowerCase();
  if (
    val === "running" ||
    val === "idle" ||
    val === "waiting" ||
    val === "error" ||
    val === "completed"
  ) {
    return val;
  }
  if (val === "active" || val === "working") return "running";
  return "idle";
}

function normalizeDelegateStatus(raw: unknown): DelegateStatus {
  const val = asString(raw, "idle").toLowerCase();
  if (val === "active" || val === "idle" || val === "waiting" || val === "paused") {
    return val;
  }
  if (val === "running" || val === "working") return "active";
  return "idle";
}

function normalizeKind(raw: unknown): TaskKind {
  const val = asString(raw, "task").toLowerCase();
  if (val === "goal" || val === "ticket" || val === "task") return val;
  return "task";
}

function adaptCardOptions(rawOptions: unknown): CardOption[] {
  const items = parseJsonArray(rawOptions);
  return items.map((item, idx) => {
    if (typeof item === "string") {
      return { id: item, label: item };
    }
    const rec = asRecord(item);
    const id = asString(rec.id ?? rec.value ?? rec.key, `opt-${idx}`);
    const label = asString(rec.label ?? rec.title ?? rec.name, id);
    return {
      id,
      label,
      detail: asOptionalString(rec.detail ?? rec.description),
      suggested: asBoolean(rec.suggested ?? rec.recommended, false),
    };
  });
}

export function adaptCard(raw: unknown): CardItem {
  const rec = asRecord(raw);
  const rawKind = asString(rec.kind, "decision").toLowerCase();
  const kind: CardItem["kind"] =
    rawKind === "approval" || rawKind === "question" || rawKind === "review"
      ? rawKind
      : "decision";

  const holder = asString(
    rec.holder ?? rec.held_by ?? rec.holder_kind ?? rec.holderKind,
    "person",
  );

  const options = adaptCardOptions(rec.options ?? rec.options_json ?? rec.optionsJson);

  return {
    id: asString(rec.id, "card-unknown"),
    taskKey: asOptionalString(rec.taskKey ?? rec.task_key ?? rec.key),
    projectId: asString(rec.projectId ?? rec.project_id ?? rec.project),
    title: asString(rec.title ?? rec.summary, "Decision needed"),
    summary: asString(rec.summary ?? rec.body ?? rec.question),
    question: asString(rec.question ?? rec.prompt ?? rec.summary),
    kind,
    holder,
    options,
    threadId: asOptionalString(rec.threadId ?? rec.thread_id),
    author: asOptionalString(rec.author ?? rec.from),
    createdAt: asString(rec.createdAt ?? rec.created_at, new Date(0).toISOString()),
  };
}

export function adaptTask(raw: unknown): TaskSummary {
  const rec = asRecord(raw);
  const pipelineVal = rec.pipeline ?? rec.pipeline_id ?? rec.pipelineId;
  const pipeline =
    typeof pipelineVal === "string"
      ? pipelineVal
      : asOptionalString(asRecord(pipelineVal).name ?? asRecord(pipelineVal).id);
  const stageVal = rec.stage;
  const stage =
    typeof stageVal === "string" ? stageVal : asOptionalString(asRecord(stageVal).name);

  const rawPriority = asOptionalString(rec.priority);
  const priority =
    rawPriority === "low" ||
    rawPriority === "normal" ||
    rawPriority === "high" ||
    rawPriority === "urgent"
      ? rawPriority
      : undefined;

  return {
    key: asString(rec.key),
    projectId: asString(rec.projectId ?? rec.project_id ?? rec.project),
    title: asString(rec.title),
    kind: normalizeKind(rec.kind),
    phase: normalizePhase(rec.phase ?? rec.status),
    stage,
    pipeline,
    paused: asBoolean(rec.paused, false),
    parentKey: asOptionalString(rec.parentKey ?? rec.parent_key ?? rec.goal_key),
    childKeys: Array.isArray(rec.childKeys ?? rec.child_keys)
      ? asArray(rec.childKeys ?? rec.child_keys).map((k) => asString(k)).filter(Boolean)
      : undefined,
    openCardCount: asNumber(rec.openCardCount ?? rec.open_card_count, 0),
    activeThreadId: asOptionalString(
      rec.activeThreadId ?? rec.active_thread_id ?? rec.threadId ?? rec.thread_id,
    ),
    branch: asOptionalString(rec.branch),
    priority,
    createdAt: asString(rec.createdAt ?? rec.created_at, new Date(0).toISOString()),
    updatedAt: asString(rec.updatedAt ?? rec.updated_at, new Date(0).toISOString()),
  };
}

export function adaptProject(raw: unknown): ProjectSummary {
  const rec = asRecord(raw);
  const rawDelegate = rec.delegate ? asRecord(rec.delegate) : null;
  const delegate: DelegateInfo | undefined = rawDelegate
    ? {
        name: asString(rawDelegate.name ?? rawDelegate.id, "delegate"),
        status: normalizeDelegateStatus(rawDelegate.status),
        startedAt: asOptionalString(rawDelegate.startedAt ?? rawDelegate.started_at),
        elapsedSeconds: asNumber(
          rawDelegate.elapsedSeconds ?? rawDelegate.elapsed_seconds,
          0,
        ),
        currentFocus: asOptionalString(
          rawDelegate.currentFocus ?? rawDelegate.current_focus,
        ),
      }
    : undefined;

  return {
    id: asString(rec.id),
    name: asString(rec.name, asString(rec.id)),
    keyPrefix: asString(rec.keyPrefix ?? rec.key_prefix, "TASK"),
    description: asOptionalString(rec.description),
    delegate,
    activeTaskCount: asNumber(rec.activeTaskCount ?? rec.active_task_count, 0),
    openCardCount: asNumber(rec.openCardCount ?? rec.open_card_count, 0),
  };
}

export function adaptDelegateNote(raw: unknown): DelegateNote {
  const rec = asRecord(raw);
  return {
    id: asString(rec.id, `note-${Math.random().toString(36).slice(2, 8)}`),
    projectId: asString(rec.projectId ?? rec.project_id ?? rec.project),
    projectName: asString(rec.projectName ?? rec.project_name ?? rec.project, "project"),
    delegateName: asString(rec.delegateName ?? rec.delegate_name ?? rec.author, "delegate"),
    message: asString(rec.message ?? rec.body ?? rec.text),
    taskKey: asOptionalString(rec.taskKey ?? rec.task_key),
    createdAt: asString(rec.createdAt ?? rec.created_at, new Date(0).toISOString()),
  };
}

export function adaptThread(raw: unknown): ThreadSummary {
  const rec = asRecord(raw);
  const id = asString(rec.id ?? rec.threadId ?? rec.thread_id);
  const inputTokens = asNumber(rec.inputTokens ?? rec.input_tokens, 0);
  const outputTokens = asNumber(rec.outputTokens ?? rec.output_tokens, 0);
  const totalTokens = asNumber(
    rec.totalTokens ?? rec.total_tokens,
    inputTokens + outputTokens,
  );
  return {
    id,
    projectId: asString(rec.projectId ?? rec.project_id ?? rec.project),
    taskKey: asOptionalString(rec.taskKey ?? rec.task_key),
    title: asString(rec.title ?? rec.label, id || "Thread"),
    role: asString(rec.role, "agent"),
    model: asString(rec.model, "unknown"),
    status: normalizeThreadStatus(rec.status),
    inputTokens,
    outputTokens,
    totalTokens,
    startedAt: asString(rec.startedAt ?? rec.started_at, new Date(0).toISOString()),
    updatedAt: asString(rec.updatedAt ?? rec.updated_at, new Date(0).toISOString()),
    lastMessagePreview: asOptionalString(
      rec.lastMessagePreview ?? rec.last_message_preview ?? rec.preview,
    ),
  };
}

export function adaptPipeline(raw: unknown): PipelineSummary {
  const rec = asRecord(raw);
  const rawStages = asArray(rec.stages).map((s) =>
    typeof s === "string" ? s : asString(asRecord(s).name ?? asRecord(s).id),
  );
  return {
    id: asString(rec.id ?? rec.name),
    name: asString(rec.name ?? rec.id),
    description: asOptionalString(rec.description),
    stages: rawStages.filter(Boolean),
  };
}

export function adaptBootstrap(raw: unknown): BootstrapResponse {
  const rec = asRecord(raw);
  const openCards = asArray(rec.openCards ?? rec.open_cards ?? rec.cards).map(adaptCard);
  const personCards = openCards.filter(isPersonHeldCard);
  const projects = asArray(rec.projects).map((item) => {
    const project = adaptProject(item);
    return {
      ...project,
      openCardCount: personCards.filter((c) => c.projectId === project.id).length,
    };
  });
  const tasks = asArray(rec.tasks).map((item) => {
    const task = adaptTask(item);
    return {
      ...task,
      openCardCount: personCards.filter((c) => c.taskKey === task.key).length,
    };
  });
  const delegateNotes = asArray(
    rec.delegateNotes ?? rec.delegate_notes ?? rec.notes,
  ).map(adaptDelegateNote);
  const threads = asArray(rec.threads).map(adaptThread);
  const pipelines = asArray(rec.pipelines).map(adaptPipeline);

  return {
    projects,
    tasks,
    openCards,
    delegateNotes,
    threads,
    pipelines,
    version: asString(rec.version, "0.0.0"),
  };
}

function adaptCriterion(raw: unknown, idx: number): AcceptanceCriterion {
  if (typeof raw === "string") {
    return { number: idx + 1, text: raw, status: "pending" };
  }
  const rec = asRecord(raw);
  const rawStatus = asString(rec.status, "pending").toLowerCase();
  const status: CriterionStatus =
    rawStatus === "passed" ||
    rawStatus === "failed" ||
    rawStatus === "in_progress" ||
    rawStatus === "pending"
      ? rawStatus
      : rawStatus === "done" || rawStatus === "met"
        ? "passed"
        : "pending";
  return {
    number: asNumber(rec.number ?? rec.index, idx + 1),
    text: asString(rec.text ?? rec.criterion ?? rec.description),
    status,
    result: asOptionalString(rec.result ?? rec.summary),
    evidence: asOptionalString(rec.evidence ?? rec.proof),
  };
}

function adaptGateCheck(raw: unknown, idx: number): GateCheckResult {
  const rec = asRecord(raw);
  const rawOutcome = asString(rec.outcome ?? rec.status, "pending").toLowerCase();
  const outcome: CheckOutcome =
    rawOutcome === "passed" ||
    rawOutcome === "failed" ||
    rawOutcome === "running" ||
    rawOutcome === "skipped" ||
    rawOutcome === "pending"
      ? rawOutcome
      : rawOutcome === "pass" || rawOutcome === "ok"
        ? "passed"
        : rawOutcome === "fail" || rawOutcome === "error"
          ? "failed"
          : "pending";
  return {
    id: asString(rec.id, `check-${idx}`),
    name: asString(rec.name ?? rec.label, `Check ${idx + 1}`),
    command: asString(rec.command ?? rec.cmd),
    outcome,
    durationMs:
      typeof rec.durationMs === "number"
        ? rec.durationMs
        : typeof rec.duration_ms === "number"
          ? rec.duration_ms
          : undefined,
    output: asOptionalString(rec.output ?? rec.tail ?? rec.log),
  };
}

function adaptGateReview(raw: unknown, idx: number): GateReviewResult {
  const rec = asRecord(raw);
  const rawOutcome = asString(rec.outcome ?? rec.status ?? rec.verdict, "pending").toLowerCase();
  const outcome: ReviewOutcome =
    rawOutcome === "approved" ||
    rawOutcome === "changes_requested" ||
    rawOutcome === "running" ||
    rawOutcome === "pending"
      ? rawOutcome
      : rawOutcome === "approve"
        ? "approved"
        : rawOutcome === "request_changes" || rawOutcome === "rejected"
          ? "changes_requested"
          : "pending";
  const rawFindings = asArray(rec.findings).map((f) =>
    typeof f === "string" ? f : asString(asRecord(f).summary ?? asRecord(f).text),
  );
  return {
    id: asString(rec.id, `review-${idx}`),
    reviewer: asString(rec.reviewer ?? rec.role ?? rec.author, "Reviewer"),
    outcome,
    summary: asString(rec.summary ?? rec.body ?? rec.note),
    findings: rawFindings.filter(Boolean),
  };
}

function adaptGateRun(raw: unknown, idx: number): GateRun {
  const rec = asRecord(raw);
  const rawStatus = asString(rec.status ?? rec.outcome, "pending").toLowerCase();
  const status: GateRun["status"] =
    rawStatus === "passed" ||
    rawStatus === "failed" ||
    rawStatus === "running" ||
    rawStatus === "pending"
      ? rawStatus
      : rawStatus === "pass"
        ? "passed"
        : rawStatus === "fail"
          ? "failed"
          : "pending";

  return {
    round: asNumber(rec.round ?? rec.attempt, idx + 1),
    stage: asString(rec.stage ?? rec.stage_name, "verify"),
    status,
    startedAt: asString(rec.startedAt ?? rec.started_at, new Date(0).toISOString()),
    finishedAt: asOptionalString(rec.finishedAt ?? rec.finished_at),
    checks: asArray(rec.checks).map(adaptGateCheck),
    reviews: asArray(rec.reviews).map(adaptGateReview),
  };
}

function adaptEvent(raw: unknown, idx: number): FactoryEvent {
  const rec = asRecord(raw);
  return {
    id: asString(rec.id, `ev-${idx}`),
    type: asString(rec.type ?? rec.kind, "event"),
    summary: asString(rec.summary ?? rec.body ?? rec.message),
    taskKey: asOptionalString(rec.taskKey ?? rec.task_key),
    projectId: asOptionalString(rec.projectId ?? rec.project_id),
    threadId: asOptionalString(rec.threadId ?? rec.thread_id),
    createdAt: asString(rec.createdAt ?? rec.created_at, new Date(0).toISOString()),
  };
}

function adaptDependency(raw: unknown): TaskDependency {
  const rec = asRecord(raw);
  return {
    key: asString(rec.key),
    title: asString(rec.title, asString(rec.key)),
    phase: normalizePhase(rec.phase ?? rec.status),
    relation: rec.relation === "blocks" ? "blocks" : "blocked_by",
  };
}

export function adaptTaskDetail(raw: unknown): TaskDetail {
  const rec = asRecord(raw);
  const nestedTask = rec.task && typeof rec.task === "object" ? asRecord(rec.task) : null;
  const baseTask = adaptTask(nestedTask ?? rec);

  const pipelineVal = rec.pipeline ?? nestedTask?.pipeline;
  const pipeline =
    typeof pipelineVal === "string"
      ? pipelineVal
      : asOptionalString(asRecord(pipelineVal).name ?? asRecord(pipelineVal).id) ??
        baseTask.pipeline;

  const stageVal = rec.stage ?? nestedTask?.stage;
  const stage =
    typeof stageVal === "string"
      ? stageVal
      : asOptionalString(asRecord(stageVal).name ?? asRecord(stageVal).id) ?? baseTask.stage;

  const rawCriteria =
    rec.acceptanceCriteria ??
    rec.acceptance_criteria ??
    rec.criteria ??
    nestedTask?.acceptanceCriteria ??
    nestedTask?.acceptance_criteria ??
    nestedTask?.criteria;

  const rawRuns = rec.gateRuns ?? rec.gate_runs ?? rec.runs;
  const rawCards = rec.openCards ?? rec.open_cards ?? rec.cards;
  const rawThreads = rec.threads ?? rec.threadLinks ?? rec.thread_links;
  const rawChildren = rec.children ?? nestedTask?.children;
  const rawDeps = rec.dependencies ?? nestedTask?.dependencies;
  const rawEvents = rec.recentEvents ?? rec.recent_events ?? rec.events;

  const openCards = asArray(rawCards).map(adaptCard);
  const threads = asArray(rawThreads).map(adaptThread);

  return {
    ...baseTask,
    pipeline,
    stage,
    openCardCount: openCards.length,
    activeThreadId: baseTask.activeThreadId ?? threads[0]?.id,
    brief: asString(rec.brief ?? nestedTask?.brief ?? nestedTask?.request ?? rec.request),
    request: asOptionalString(rec.request ?? nestedTask?.request),
    acceptanceCriteria: asArray(rawCriteria).map(adaptCriterion),
    gateRuns: asArray(rawRuns).map(adaptGateRun),
    children: asArray(rawChildren).map(adaptTask),
    dependencies: asArray(rawDeps).map(adaptDependency),
    openCards,
    threads,
    recentEvents: asArray(rawEvents).map(adaptEvent),
  };
}

export function adaptTranscriptEntry(raw: unknown, idx: number): TranscriptEntry {
  const rec = asRecord(raw);
  const rawKind = asString(rec.kind ?? rec.role, "assistant").toLowerCase();
  const kind: TranscriptEntryKind =
    rawKind === "user" || rawKind === "assistant" || rawKind === "tool" || rawKind === "system"
      ? rawKind
      : rawKind === "human"
        ? "user"
        : "assistant";
  const rawStatus = asOptionalString(rec.status);
  const status =
    rawStatus === "running" || rawStatus === "done" || rawStatus === "error"
      ? rawStatus
      : undefined;

  return {
    id: asString(rec.id, `entry-${idx}`),
    timestamp: asString(rec.timestamp ?? rec.created_at ?? rec.createdAt, new Date(0).toISOString()),
    kind,
    author: asString(rec.author ?? rec.role, kind === "user" ? "You" : "Agent"),
    content: asString(rec.content ?? rec.text ?? rec.body),
    toolName: asOptionalString(rec.toolName ?? rec.tool_name),
    status,
    tokenCount:
      typeof rec.tokenCount === "number"
        ? rec.tokenCount
        : typeof rec.tokens === "number"
          ? rec.tokens
          : undefined,
  };
}

export function adaptThreadTranscript(raw: unknown, fallbackThreadId: string): ThreadTranscript {
  const rec = asRecord(raw);
  const rawMessages = rec.messages ?? rec.entries;
  const live = asBoolean(rec.live, false);

  return {
    threadId: asString(rec.threadId ?? rec.thread_id ?? rec.id, fallbackThreadId),
    title: asString(rec.title, fallbackThreadId),
    role: asString(rec.role, "agent"),
    model: asString(rec.model, "unknown"),
    status: normalizeThreadStatus(rec.status ?? (live ? "running" : "idle")),
    taskKey: asOptionalString(rec.taskKey ?? rec.task_key),
    live,
    entries: asArray(rawMessages).map(adaptTranscriptEntry),
  };
}

export function formatOperationPayload(
  name: FactoryOperationName,
  payload: OperationPayload,
): Record<string, unknown> {
  if (name === "create-task") {
    const p = payload as CreateTaskPayload;
    return {
      project: p.projectId,
      title: p.title,
      brief: p.brief,
      ...(p.pipeline ? { pipelineId: p.pipeline } : {}),
      ...(p.parentKey ? { parentKey: p.parentKey } : {}),
      ...(p.kind ? { kind: p.kind } : {}),
    };
  }

  if (name === "create-ticket") {
    const p = payload as CreateTicketPayload;
    return {
      project: p.projectId,
      title: p.title,
      request: p.request,
    };
  }

  if (name === "decide") {
    const p = payload as DecidePayload;
    return {
      card: p.cardId,
      option: p.optionId,
      ...(p.note ? { note: p.note } : {}),
    };
  }

  if (name === "pause" || name === "resume" || name === "cancel") {
    const p = payload as TaskKeyPayload;
    return {
      key: p.taskKey,
      ...(p.reason ? { reason: p.reason } : {}),
    };
  }

  if (name === "tell" || name === "steer" || name === "message") {
    const p = payload as ThreadMessagePayload;
    return {
      ...(p.threadId ? { threadId: p.threadId } : {}),
      ...(p.taskKey ? { key: p.taskKey } : {}),
      message: p.message,
    };
  }

  if (name === "swap-thread") {
    const p = payload as SwapThreadPayload;
    return {
      key: p.taskKey,
      threadId: p.threadId,
    };
  }

  if (name === "tell-person") {
    const p = payload as TellPersonPayload;
    return {
      project: p.projectId,
      message: p.message,
      ...(p.taskKey ? { key: p.taskKey } : {}),
    };
  }

  return payload as Record<string, unknown>;
}

export function adaptOperationResponse(op: string, raw: unknown): OperationResponse {
  const rec = asRecord(raw);
  const result = rec.result && typeof rec.result === "object" ? asRecord(rec.result) : undefined;
  const text = asOptionalString(rec.text);
  const taskKey = asOptionalString(
    result?.key ?? result?.taskKey ?? result?.task_key ?? rec.taskKey ?? rec.key,
  );
  const cardId = asOptionalString(
    result?.cardId ?? result?.card_id ?? result?.card ?? rec.cardId,
  );
  const threadId = asOptionalString(
    result?.threadId ?? result?.thread_id ?? rec.threadId,
  );

  return {
    ok: asBoolean(rec.ok, false),
    op: asString(rec.op, op),
    result,
    text,
    taskKey,
    cardId,
    threadId,
    message: text ?? asOptionalString(rec.message ?? rec.error),
  };
}

export function adaptWsFrame(raw: unknown): WsFrame | null {
  const rec = asRecord(raw);
  if (rec.type === "event") {
    const ev = rec.event && typeof rec.event === "object" ? asRecord(rec.event) : rec;
    const body = asOptionalString(ev.body);
    const summary = body ?? asString(ev.summary ?? ev.message ?? ev.text);
    return {
      type: "event",
      event: {
        id: asString(ev.id, `ev-${Date.now()}`),
        kind: asString(ev.kind ?? ev.eventType ?? ev.type, "event"),
        title: asOptionalString(ev.title),
        summary,
        body,
        taskKey: asOptionalString(ev.taskKey ?? ev.task_key ?? ev.key),
        projectId: asOptionalString(ev.projectId ?? ev.project_id ?? ev.project),
        threadId: asOptionalString(ev.threadId ?? ev.thread_id),
        cardId: asOptionalString(ev.cardId ?? ev.card_id),
        createdAt: asString(ev.createdAt ?? ev.created_at, new Date().toISOString()),
      },
    };
  }

  if (rec.type === "thread_update") {
    const threadId = asString(rec.threadId ?? rec.thread_id);
    if (!threadId) return null;
    const rawEntry = rec.entry ?? rec.message;
    return {
      type: "thread_update",
      threadId,
      taskKey: asOptionalString(rec.taskKey ?? rec.task_key),
      status: rec.status ? normalizeThreadStatus(rec.status) : undefined,
      totalTokens:
        typeof rec.totalTokens === "number"
          ? rec.totalTokens
          : typeof rec.total_tokens === "number"
            ? rec.total_tokens
            : undefined,
      entry: rawEntry ? adaptTranscriptEntry(rawEntry, 0) : undefined,
      updatedAt: asString(rec.updatedAt ?? rec.updated_at, new Date().toISOString()),
    };
  }

  return null;
}
