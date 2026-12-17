import {
  isPersonHeldCard,
  type AcceptanceCriterion,
  type BootstrapResponse,
  type CardItem,
  type CardOption,
  type CheckOutcome,
  type CreateTaskPayload,
  type CreateTicketPayload,
  type CriterionStatus,
  type DecidePayload,
  type DelegateInfo,
  type DelegateNote,
  type DelegateStatus,
  type FactoryEvent,
  type FactoryOperationName,
  type GateCheckResult,
  type GateReviewResult,
  type GateRun,
  type OperationPayload,
  type OperationResponse,
  type PipelineSummary,
  type ProjectSummary,
  type ReviewOutcome,
  type SteerOrMessagePayload,
  type SwapThreadPayload,
  type TaskDependency,
  type TaskDetail,
  type TaskKeyPayload,
  type TaskKind,
  type TaskPhase,
  type TaskSummary,
  type TellPayload,
  type TellPersonPayload,
  type ThreadStatus,
  type ThreadSummary,
  type ThreadTranscript,
  type TranscriptEntry,
  type TranscriptEntryKind,
  type WsFrame,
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

function asIsoTimestamp(value: unknown, fallback = new Date(0).toISOString()): string {
  if (typeof value === "number" && Number.isFinite(value)) {
    const ms = value < 1_000_000_000_000 ? value * 1000 : value;
    return new Date(ms).toISOString();
  }
  if (typeof value === "string" && value.length > 0) {
    return value;
  }
  return fallback;
}

function parseJsonValue(raw: unknown): unknown {
  if (typeof raw !== "string" || !raw.trim()) return raw;
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
}

function parseJsonArray(raw: unknown): unknown[] {
  const parsed = parseJsonValue(raw);
  return Array.isArray(parsed) ? parsed : [];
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
  if (
    val === "building" ||
    val === "merging" ||
    val === "working" ||
    val === "gating" ||
    val === "acting"
  ) {
    return "running";
  }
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
  if (val === "active" || val === "working" || val === "streaming" || val === "busy") {
    return "running";
  }
  return "idle";
}

function normalizeDelegateStatus(raw: unknown): DelegateStatus {
  const val = asString(raw, "idle").toLowerCase();
  if (val === "active" || val === "idle" || val === "waiting" || val === "paused") {
    return val;
  }
  if (val === "running" || val === "working" || val === "busy") return "active";
  return "idle";
}

function normalizeKind(rec: JsonRecord): TaskKind {
  if (asBoolean(rec.is_goal, false)) return "goal";
  const val = asString(rec.kind, "task").toLowerCase();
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

export function adaptCard(raw: unknown, fallbackProjectId = ""): CardItem {
  const rec = asRecord(raw);
  const rawKind = asString(rec.kind, "decision").toLowerCase();
  const kind: CardItem["kind"] =
    rawKind === "approval" || rawKind === "question" || rawKind === "review"
      ? rawKind
      : "decision";

  const holder = asString(rec.holder, "person");
  const status = asOptionalString(rec.status);
  const options = adaptCardOptions(rec.options_json ?? rec.options);

  return {
    id: asString(rec.id, "card-unknown"),
    taskKey: asOptionalString(rec.task_key ?? rec.taskKey),
    projectId: asString(rec.project_id ?? rec.projectId, fallbackProjectId),
    title: asString(rec.title ?? rec.summary, "Decision needed"),
    summary: asString(rec.summary ?? rec.body ?? rec.question),
    question: asString(rec.question ?? rec.prompt ?? rec.summary),
    kind,
    holder,
    status,
    options,
    threadId: asOptionalString(rec.threadId ?? rec.thread_id),
    author: asOptionalString(rec.author),
    createdAt: asIsoTimestamp(rec.created_at ?? rec.createdAt),
  };
}

export function adaptTask(raw: unknown): TaskSummary {
  const rec = asRecord(raw);
  const pipelineVal = rec.pipeline ?? rec.pipeline_id;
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
    projectId: asString(rec.project_id ?? rec.projectId),
    title: asString(rec.title),
    kind: normalizeKind(rec),
    phase: normalizePhase(rec.phase),
    stage,
    pipeline,
    paused: asBoolean(rec.paused, false),
    parentKey: asOptionalString(rec.parent_key ?? rec.parentKey),
    childKeys: Array.isArray(rec.child_keys ?? rec.childKeys)
      ? asArray(rec.child_keys ?? rec.childKeys).map((k) => asString(k)).filter(Boolean)
      : undefined,
    openCardCount: asNumber(rec.open_card_count ?? rec.openCardCount, 0),
    activeThreadId: asOptionalString(
      rec.worker_thread_id ?? rec.threadId ?? rec.activeThreadId,
    ),
    branch: asOptionalString(rec.branch),
    priority,
    createdAt: asIsoTimestamp(rec.created_at ?? rec.createdAt),
    updatedAt: asIsoTimestamp(rec.updated_at ?? rec.updatedAt),
  };
}

function extractTokens(rec: JsonRecord): { input: number; output: number; total: number } {
  const rawTokens = rec.tokens;
  if (typeof rawTokens === "number" && Number.isFinite(rawTokens)) {
    return { input: 0, output: 0, total: rawTokens };
  }
  if (rawTokens && typeof rawTokens === "object") {
    const t = asRecord(rawTokens);
    const input = asNumber(t.input ?? t.inputTokens ?? t.input_tokens, 0);
    const output = asNumber(t.output ?? t.outputTokens ?? t.output_tokens, 0);
    const total = asNumber(t.total ?? t.totalTokens ?? t.total_tokens, input + output);
    return { input, output, total };
  }
  const input = asNumber(rec.input_tokens ?? rec.inputTokens, 0);
  const output = asNumber(rec.output_tokens ?? rec.outputTokens, 0);
  const total = asNumber(rec.total_tokens ?? rec.totalTokens, input + output);
  return { input, output, total };
}

export function adaptThread(raw: unknown): ThreadSummary {
  const rec = asRecord(raw);
  const id = asString(rec.threadId ?? rec.id);
  const tokens = extractTokens(rec);
  return {
    id,
    projectId: asString(rec.project_id ?? rec.projectId),
    taskKey: asOptionalString(rec.task_key ?? rec.taskKey),
    title: asString(rec.targetLabel ?? rec.title, id || "Thread"),
    role: asString(rec.role, "agent"),
    model: asString(rec.model, "unknown"),
    status: normalizeThreadStatus(rec.state ?? rec.status),
    inputTokens: tokens.input,
    outputTokens: tokens.output,
    totalTokens: tokens.total,
    startedAt: asIsoTimestamp(rec.started_at ?? rec.startedAt),
    updatedAt: asIsoTimestamp(rec.updated_at ?? rec.updatedAt),
    lastMessagePreview: asOptionalString(
      rec.last_message_preview ?? rec.lastMessagePreview ?? rec.preview,
    ),
  };
}

export function adaptProject(raw: unknown): ProjectSummary {
  const rec = asRecord(raw);
  const rawDelegate = rec.delegate ? asRecord(rec.delegate) : null;
  const delegate: DelegateInfo | undefined = rawDelegate
    ? {
        name: asString(rawDelegate.name, "delegate"),
        status: normalizeDelegateStatus(rawDelegate.state ?? rawDelegate.status),
        startedAt: asOptionalString(rawDelegate.started_at ?? rawDelegate.startedAt),
        elapsedSeconds: asNumber(
          rawDelegate.elapsed_seconds ?? rawDelegate.elapsedSeconds,
          0,
        ),
        currentFocus: asOptionalString(
          rawDelegate.current_focus ?? rawDelegate.currentFocus,
        ),
      }
    : undefined;

  return {
    id: asString(rec.id),
    name: asString(rec.name, asString(rec.id)),
    keyPrefix: asString(rec.key_prefix ?? rec.keyPrefix, "TASK"),
    description: asOptionalString(rec.description),
    delegate,
    activeTaskCount: asNumber(rec.active_task_count ?? rec.activeTaskCount, 0),
    openCardCount: asNumber(rec.open_card_count ?? rec.openCardCount, 0),
  };
}

export function adaptDelegateNote(raw: unknown): DelegateNote {
  const rec = asRecord(raw);
  return {
    id: asString(rec.id, `note-${Math.random().toString(36).slice(2, 8)}`),
    projectId: asString(rec.project_id ?? rec.projectId),
    projectName: asString(rec.project_name ?? rec.projectName, "project"),
    delegateName: asString(rec.delegate_name ?? rec.delegateName ?? rec.author, "delegate"),
    message: asString(rec.body ?? rec.message ?? rec.text),
    taskKey: asOptionalString(rec.task_key ?? rec.taskKey),
    createdAt: asIsoTimestamp(rec.created_at ?? rec.createdAt),
  };
}

export function adaptPipeline(raw: unknown): PipelineSummary {
  const rec = asRecord(raw);
  const inner =
    rec.pipeline && typeof rec.pipeline === "object" ? asRecord(rec.pipeline) : rec;
  const rawStages = asArray(inner.stages).map((s) =>
    typeof s === "string" ? s : asString(asRecord(s).name ?? asRecord(s).id),
  );
  const defaultFor = Array.isArray(rec.defaultFor)
    ? rec.defaultFor.map((item) => asString(item)).filter(Boolean)
    : undefined;
  return {
    id: asString(inner.id ?? inner.name),
    name: asString(inner.name ?? inner.id),
    description: asOptionalString(inner.description),
    stages: rawStages.filter(Boolean),
    builtin: typeof rec.builtin === "boolean" ? rec.builtin : undefined,
    defaultFor,
  };
}

export function adaptBootstrap(raw: unknown): BootstrapResponse {
  const rec = asRecord(raw);
  const rawTasks = asArray(rec.tasks).map(adaptTask);

  // Mark any task that has children referencing it via parentKey as a goal
  const parentKeysWithChildren = new Set<string>();
  const childrenByParent = new Map<string, string[]>();
  for (const task of rawTasks) {
    if (task.parentKey) {
      parentKeysWithChildren.add(task.parentKey);
      const list = childrenByParent.get(task.parentKey) ?? [];
      list.push(task.key);
      childrenByParent.set(task.parentKey, list);
    }
  }

  const tasksWithGoals = rawTasks.map((task) => {
    const inferredChildren = childrenByParent.get(task.key);
    const isGoal = task.kind === "goal" || parentKeysWithChildren.has(task.key);
    return {
      ...task,
      kind: isGoal ? ("goal" as const) : task.kind,
      childKeys: task.childKeys ?? inferredChildren,
    };
  });

  const taskProjectByKey = new Map(tasksWithGoals.map((t) => [t.key, t.projectId]));

  const openCards = asArray(rec.openCards ?? rec.cards)
    .map((item) => {
      const cardRec = asRecord(item);
      const taskKey = asOptionalString(cardRec.task_key ?? cardRec.taskKey);
      const fallbackProjectId = taskKey ? (taskProjectByKey.get(taskKey) ?? "") : "";
      return adaptCard(item, fallbackProjectId);
    })
    .filter((card) => !card.status || card.status === "open");

  const personCards = openCards.filter(isPersonHeldCard);
  const threads = asArray(rec.threads).map(adaptThread);

  const projects = asArray(rec.projects).map((item) => {
    const project = adaptProject(item);
    let delegate = project.delegate;
    if (!delegate) {
      const delegateThread = threads.find(
        (th) =>
          th.role.toLowerCase() === "delegate" &&
          (th.projectId === project.id || th.title.toLowerCase().includes(project.name.toLowerCase())),
      );
      if (delegateThread) {
        const startedMs = new Date(delegateThread.startedAt).getTime();
        const updatedMs = new Date(delegateThread.updatedAt).getTime();
        const elapsedSeconds =
          Number.isFinite(startedMs) && Number.isFinite(updatedMs) && updatedMs > startedMs
            ? Math.floor((updatedMs - startedMs) / 1000)
            : 0;
        delegate = {
          name: delegateThread.title,
          status: normalizeDelegateStatus(delegateThread.status),
          startedAt: delegateThread.startedAt,
          elapsedSeconds,
          currentFocus: delegateThread.lastMessagePreview,
        };
      }
    }
    return {
      ...project,
      delegate,
      activeTaskCount: tasksWithGoals.filter(
        (t) =>
          t.projectId === project.id &&
          (t.phase === "running" || t.phase === "active" || t.phase === "review"),
      ).length,
      openCardCount: personCards.filter((c) => c.projectId === project.id).length,
    };
  });

  const tasks = tasksWithGoals.map((task) => ({
    ...task,
    openCardCount: personCards.filter((c) => c.taskKey === task.key).length,
  }));

  const delegateNotes = asArray(rec.delegateNotes).map(adaptDelegateNote);
  const pipelines = asArray(rec.pipelines).map(adaptPipeline);

  return {
    source: "live",
    projects,
    tasks,
    openCards,
    delegateNotes,
    threads,
    pipelines,
    version: asString(rec.version, "0.0.0"),
  };
}

function adaptProofsAndEvidence(
  proofsJson: unknown,
  evidenceJson: unknown,
): AcceptanceCriterion[] {
  const proofs = parseJsonArray(proofsJson);
  const parsedEvidence = parseJsonValue(evidenceJson);

  const evidenceByNumber = new Map<number, { result?: string; evidence?: string }>();
  if (Array.isArray(parsedEvidence)) {
    for (const item of parsedEvidence) {
      const rec = asRecord(item);
      const num = asNumber(rec.criterion ?? rec.number, 0);
      if (num > 0) {
        evidenceByNumber.set(num, {
          result: asOptionalString(rec.result),
          evidence: asOptionalString(rec.evidence),
        });
      }
    }
  } else if (parsedEvidence && typeof parsedEvidence === "object") {
    for (const [k, v] of Object.entries(asRecord(parsedEvidence))) {
      const num = Number(k);
      if (!Number.isFinite(num)) continue;
      if (typeof v === "string") {
        evidenceByNumber.set(num, { evidence: v });
      } else if (v && typeof v === "object") {
        const rec = asRecord(v);
        evidenceByNumber.set(num, {
          result: asOptionalString(rec.result),
          evidence: asOptionalString(rec.evidence),
        });
      }
    }
  }

  return proofs.map((item, idx) => {
    const number = idx + 1;
    const ev = evidenceByNumber.get(number);
    if (typeof item === "string") {
      return {
        number,
        text: item,
        status: ev?.evidence || ev?.result ? "passed" : "pending",
        result: ev?.result,
        evidence: ev?.evidence,
      };
    }
    const rec = asRecord(item);
    const critNum = asNumber(rec.number ?? rec.criterion, number);
    const matchedEv = evidenceByNumber.get(critNum) ?? ev;
    const rawStatus = asString(rec.status, "").toLowerCase();
    let status: CriterionStatus = "pending";
    if (
      rawStatus === "passed" ||
      rawStatus === "failed" ||
      rawStatus === "in_progress" ||
      rawStatus === "pending"
    ) {
      status = rawStatus;
    } else if (rawStatus === "done" || rawStatus === "met") {
      status = "passed";
    } else if (matchedEv?.evidence || matchedEv?.result || rec.evidence || rec.result) {
      status = "passed";
    }
    return {
      number: critNum,
      text: asString(rec.text ?? rec.description ?? rec.criterion),
      status,
      result: asOptionalString(rec.result) ?? matchedEv?.result,
      evidence: asOptionalString(rec.evidence) ?? matchedEv?.evidence,
    };
  });
}

function adaptDependenciesFromJson(dependsOnJson: unknown): TaskDependency[] {
  const items = parseJsonArray(dependsOnJson);
  return items
    .map((item): TaskDependency | null => {
      if (typeof item === "string" && item.trim()) {
        return {
          key: item.trim(),
          title: item.trim(),
          phase: "queued",
          relation: "blocked_by",
        };
      }
      if (item && typeof item === "object") {
        const rec = asRecord(item);
        const key = asString(rec.key);
        if (!key) return null;
        return {
          key,
          title: asString(rec.title, key),
          phase: normalizePhase(rec.phase),
          relation: rec.relation === "blocks" ? "blocks" : "blocked_by",
        };
      }
      return null;
    })
    .filter((d): d is TaskDependency => d !== null);
}

function normalizeCheckOutcome(raw: unknown): CheckOutcome {
  const val = asString(raw, "pending").toLowerCase();
  if (
    val === "passed" ||
    val === "failed" ||
    val === "running" ||
    val === "skipped" ||
    val === "pending"
  ) {
    return val;
  }
  if (val === "pass" || val === "ok" || val === "approved") return "passed";
  if (val === "fail" || val === "error" || val === "rejected") return "failed";
  return "pending";
}

function normalizeReviewOutcome(raw: unknown): ReviewOutcome {
  const val = asString(raw, "pending").toLowerCase();
  if (
    val === "approved" ||
    val === "changes_requested" ||
    val === "running" ||
    val === "pending"
  ) {
    return val;
  }
  if (val === "approve" || val === "pass" || val === "passed") return "approved";
  if (val === "request_changes" || val === "rejected" || val === "fail" || val === "failed") {
    return "changes_requested";
  }
  return "pending";
}

function adaptDaemonGateRun(
  raw: unknown,
  idx: number,
  pipelineStages: string[],
): GateRun {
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

  const stageIndex = typeof rec.stage_index === "number" ? rec.stage_index : undefined;
  const stageFromPipeline =
    stageIndex !== undefined && pipelineStages[stageIndex]
      ? pipelineStages[stageIndex]!
      : undefined;
  const stage =
    stageFromPipeline ??
    asOptionalString(rec.stage) ??
    (stageIndex !== undefined ? `stage ${stageIndex + 1}` : "gate");

  const checks: GateCheckResult[] = [];
  const reviews: GateReviewResult[] = [];

  for (const [rIdx, rawResult] of asArray(rec.results).entries()) {
    const res = asRecord(rawResult);
    const kind = asString(res.kind).toLowerCase();
    const itemId = asString(res.item_id, `item-${rIdx}`);
    if (kind === "review") {
      reviews.push({
        id: itemId,
        reviewer: asString(res.respondent, "Reviewer"),
        outcome: normalizeReviewOutcome(res.outcome),
        summary: asString(res.output ?? res.summary),
        findings: Array.isArray(res.findings)
          ? res.findings.map((f) => asString(f)).filter(Boolean)
          : undefined,
      });
    } else {
      checks.push({
        id: itemId,
        name: asString(res.name ?? res.item_id, `Check ${rIdx + 1}`),
        command: asString(res.command ?? res.item_id),
        outcome: normalizeCheckOutcome(res.outcome),
        durationMs: typeof res.duration_ms === "number" ? res.duration_ms : undefined,
        output: asOptionalString(res.output),
      });
    }
  }

  return {
    round: asNumber(rec.round, idx + 1),
    stage,
    status,
    startedAt: asIsoTimestamp(rec.started_at ?? rec.startedAt),
    finishedAt: rec.finished_at !== undefined ? asIsoTimestamp(rec.finished_at) : undefined,
    checks,
    reviews,
  };
}

function adaptEvent(raw: unknown, idx: number): FactoryEvent {
  const rec = asRecord(raw);
  return {
    id: asString(rec.id, `ev-${idx}`),
    type: asString(rec.type ?? rec.kind, "event"),
    summary: asString(rec.body ?? rec.summary ?? rec.message),
    taskKey: asOptionalString(rec.task_key ?? rec.taskKey),
    projectId: asOptionalString(rec.project_id ?? rec.projectId),
    threadId: asOptionalString(rec.threadId ?? rec.thread_id),
    createdAt: asIsoTimestamp(rec.created_at ?? rec.createdAt),
  };
}

export function adaptTaskDetail(raw: unknown): TaskDetail {
  const rec = asRecord(raw);
  const taskRec = asRecord(rec.task);
  const baseTask = adaptTask(taskRec);

  const pipelineObj = rec.pipeline ? adaptPipeline(rec.pipeline) : undefined;
  const pipeline = pipelineObj?.name || baseTask.pipeline;
  const pipelineStages = pipelineObj?.stages ?? [];

  const stageVal = rec.stage;
  const stage =
    typeof stageVal === "string"
      ? stageVal
      : asOptionalString(asRecord(stageVal).name) ?? baseTask.stage;

  const acceptanceCriteria = adaptProofsAndEvidence(
    taskRec.proofs_json,
    taskRec.evidence_json,
  );
  const dependencies = adaptDependenciesFromJson(taskRec.depends_on_json);
  const gateRuns = asArray(rec.runs).map((run, idx) =>
    adaptDaemonGateRun(run, idx, pipelineStages),
  );
  const openCards = asArray(rec.cards)
    .map((c) => adaptCard(c, baseTask.projectId))
    .filter((card) => !card.status || card.status === "open");
  const threads = asArray(rec.threads).map(adaptThread);
  const children = asArray(rec.children).map(adaptTask);
  const recentEvents = asArray(rec.events).map(adaptEvent);

  return {
    ...baseTask,
    source: "live",
    pipeline,
    stage,
    openCardCount: openCards.filter(isPersonHeldCard).length,
    activeThreadId: baseTask.activeThreadId ?? threads[0]?.id,
    brief: asString(taskRec.brief ?? taskRec.request),
    request: asOptionalString(taskRec.request),
    acceptanceCriteria,
    gateRuns,
    children,
    dependencies,
    openCards,
    threads,
    recentEvents,
  };
}

export function adaptTranscriptEntry(raw: unknown, idx: number): TranscriptEntry {
  const rec = asRecord(raw);
  const rawRole = asString(rec.role ?? rec.kind, "assistant");
  const lowered = rawRole.toLowerCase();
  let kind: TranscriptEntryKind = "assistant";
  if (lowered === "user" || lowered === "human") {
    kind = "user";
  } else if (
    lowered === "toolresult" ||
    lowered === "tool_result" ||
    lowered === "tool" ||
    lowered === "toolcall" ||
    lowered === "tool_call"
  ) {
    kind = "tool";
  } else if (lowered === "system") {
    kind = "system";
  }

  const rawStatus = asOptionalString(rec.status);
  const status =
    rawStatus === "running" || rawStatus === "done" || rawStatus === "error"
      ? rawStatus
      : undefined;

  return {
    id: asString(rec.id, `entry-${idx}`),
    timestamp: asIsoTimestamp(rec.timestamp ?? rec.created_at),
    kind,
    author: asString(
      rec.author,
      kind === "user" ? "You" : kind === "tool" ? "Tool" : kind === "system" ? "Factory" : "Agent",
    ),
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
  const rawLive = rec.live;
  const liveObj = rawLive && typeof rawLive === "object" ? asRecord(rawLive) : null;
  const liveState = liveObj ? asOptionalString(liveObj.state) : undefined;
  const live =
    typeof rawLive === "boolean"
      ? rawLive
      : Boolean(liveObj && (!liveState || liveState.toLowerCase() !== "idle"));

  const status = normalizeThreadStatus(liveState ?? rec.state ?? rec.status ?? (live ? "running" : "idle"));

  return {
    source: "live",
    threadId: asString(rec.threadId ?? rec.id, fallbackThreadId),
    title: asString(rec.targetLabel ?? rec.title, fallbackThreadId),
    role: asString(rec.role, "agent"),
    model: asString(rec.model, "unknown"),
    status,
    taskKey: asOptionalString(rec.task_key ?? rec.taskKey),
    live,
    entries: asArray(rec.messages).map(adaptTranscriptEntry),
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

  if (name === "tell") {
    const p = payload as TellPayload;
    return {
      thread: p.threadId,
      text: p.text,
    };
  }

  if (name === "steer" || name === "message") {
    const p = payload as SteerOrMessagePayload;
    return {
      key: p.taskKey,
      text: p.text,
      ...(p.threadId ? { thread: p.threadId } : {}),
    };
  }

  if (name === "swap-thread") {
    const p = payload as SwapThreadPayload;
    return {
      ...(p.taskKey ? { task: p.taskKey } : {}),
      ...(p.threadId ? { thread: p.threadId } : {}),
      provider: p.provider,
      model: p.model,
      reason: p.reason,
    };
  }

  if (name === "tell-person") {
    const p = payload as TellPersonPayload;
    return {
      project: p.projectId,
      text: p.text,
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
    result?.threadId ?? result?.thread_id ?? result?.thread ?? rec.threadId,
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
        taskKey: asOptionalString(ev.task_key ?? ev.taskKey ?? ev.key),
        projectId: asOptionalString(ev.project_id ?? ev.projectId ?? ev.project),
        threadId: asOptionalString(ev.threadId ?? ev.thread_id),
        cardId: asOptionalString(ev.cardId ?? ev.card_id),
        createdAt: asIsoTimestamp(ev.created_at ?? ev.createdAt, new Date().toISOString()),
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
      taskKey: asOptionalString(rec.task_key ?? rec.taskKey),
      status: rec.state || rec.status ? normalizeThreadStatus(rec.state ?? rec.status) : undefined,
      totalTokens:
        typeof rec.totalTokens === "number"
          ? rec.totalTokens
          : typeof rec.total_tokens === "number"
            ? rec.total_tokens
            : undefined,
      entry: rawEntry ? adaptTranscriptEntry(rawEntry, 0) : undefined,
      updatedAt: asIsoTimestamp(rec.updated_at ?? rec.updatedAt, new Date().toISOString()),
    };
  }

  return null;
}
