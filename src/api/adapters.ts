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
  type GateQuestionResult,
  type GateReviewResult,
  type GateRun,
  type LiveToolCall,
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
  type ThreadLiveState,
  type ThreadStatus,
  type ThreadSummary,
  type ThreadTranscript,
  type TranscriptEntry,
  type TranscriptEntryKind,
  type WsFrame,
} from "./types";

type JsonRecord = Record<string, unknown>;

interface PipelineGateItemMeta {
  id: string;
  kind?: string;
  label?: string;
  command?: string;
  askedOfKind?: "human" | "agent" | string;
  askedOfRole?: string;
}

interface PipelineStageMeta {
  id: string;
  label: string;
  gateItems: Map<string, PipelineGateItemMeta>;
}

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
  if (val === "retired" || val === "closed" || val === "stopped" || val === "finished") {
    return "completed";
  }
  if (val === "active" || val === "working" || val === "streaming" || val === "busy") {
    return "running";
  }
  return "idle";
}

function isRecordRetired(
  rec: JsonRecord,
  nested?: JsonRecord | null,
  statusVal?: unknown,
): boolean {
  if (asBoolean(rec.retired, false) || asBoolean(nested?.retired, false)) {
    return true;
  }
  const stateStr = asString(statusVal ?? nested?.state ?? rec.state ?? rec.status).toLowerCase();
  return stateStr === "retired";
}

function normalizeDelegateStatus(raw: unknown): DelegateStatus {
  const val = asString(raw, "idle").toLowerCase();
  if (val === "active" || val === "idle" || val === "waiting" || val === "paused") {
    return val;
  }
  if (val === "running" || val === "working" || val === "busy") return "active";
  return "idle";
}

function hasChildrenDoneGate(pipelineJson: unknown): boolean {
  const parsed = parseJsonValue(pipelineJson);
  if (!parsed || typeof parsed !== "object") return false;
  const pipelineRec = asRecord(parsed);
  const stages = asArray(pipelineRec.stages);
  for (const stage of stages) {
    const stageRec = asRecord(stage);
    const items = asArray(stageRec.gate);
    for (const item of items) {
      const itemRec = asRecord(item);
      const kind = asString(itemRec.kind ?? itemRec.type).toLowerCase();
      if (kind === "children-done") {
        return true;
      }
    }
  }
  return false;
}

function normalizeKind(rec: JsonRecord): TaskKind {
  const shapedKind = asString(rec.shaped_kind).toLowerCase();
  if (shapedKind === "goal" || shapedKind === "ticket" || shapedKind === "task") {
    return shapedKind;
  }
  if (hasChildrenDoneGate(rec.pipeline_json)) {
    return "goal";
  }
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

  const holder = asString(rec.holder_kind ?? rec.holder, "person");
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
      : asOptionalString(asRecord(pipelineVal).label ?? asRecord(pipelineVal).name ?? asRecord(pipelineVal).id);
  const stageVal = rec.stage;
  const stage =
    typeof stageVal === "string"
      ? stageVal
      : asOptionalString(asRecord(stageVal).label ?? asRecord(stageVal).id);

  const rawPriority = asOptionalString(rec.priority);
  const priority =
    rawPriority === "low" ||
    rawPriority === "normal" ||
    rawPriority === "high" ||
    rawPriority === "urgent"
      ? rawPriority
      : undefined;

  const dependsOn = adaptDependenciesFromJson(
    rec.depends_on_json ?? rec.dependsOn ?? rec.depends_on,
  )
    .filter((dep) => dep.relation === "blocked_by")
    .map((dep) => dep.key);

  return {
    key: asString(rec.key),
    projectId: asString(rec.project_id ?? rec.projectId),
    title: asString(rec.title),
    kind: normalizeKind(rec),
    phase: normalizePhase(rec.phase),
    rawPhase: asOptionalString(rec.phase),
    stage,
    pipeline,
    paused: asBoolean(rec.paused, false),
    parentKey: asOptionalString(rec.parent_key ?? rec.parentKey),
    childKeys: Array.isArray(rec.child_keys ?? rec.childKeys)
      ? asArray(rec.child_keys ?? rec.childKeys).map((k) => asString(k)).filter(Boolean)
      : undefined,
    dependsOn: dependsOn.length > 0 ? dependsOn : undefined,
    openCardCount: asNumber(rec.open_card_count ?? rec.openCardCount, 0),
    activeThreadId: asOptionalString(
      rec.worker_thread_id ?? rec.threadId ?? rec.activeThreadId,
    ),
    orchestratorThreadId: asOptionalString(
      rec.orchestrator_thread_id ?? rec.orchestratorThreadId,
    ),
    branch: asOptionalString(rec.branch),
    priority,
    createdAt: asIsoTimestamp(rec.created_at ?? rec.createdAt),
    updatedAt: asIsoTimestamp(rec.updated_at ?? rec.updatedAt),
  };
}

function extractTokens(rec: JsonRecord): { input: number; output: number; total: number } {
  const rawTokens = rec.usage ?? rec.tokens;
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

function extractElapsedSeconds(rec: JsonRecord): number {
  if (typeof rec.elapsedSeconds === "number" && Number.isFinite(rec.elapsedSeconds)) {
    return Math.max(0, Math.floor(rec.elapsedSeconds));
  }
  if (typeof rec.elapsed_seconds === "number" && Number.isFinite(rec.elapsed_seconds)) {
    return Math.max(0, Math.floor(rec.elapsed_seconds));
  }
  if (typeof rec.elapsedMs === "number" && Number.isFinite(rec.elapsedMs)) {
    return Math.max(0, Math.floor(rec.elapsedMs / 1000));
  }
  if (typeof rec.uptimeMs === "number" && Number.isFinite(rec.uptimeMs)) {
    return Math.max(0, Math.floor(rec.uptimeMs / 1000));
  }
  const sinceVal = rec.since ?? rec.lastActivityAt ?? rec.started_at ?? rec.startedAt;
  if (typeof sinceVal === "number" && Number.isFinite(sinceVal)) {
    const ms = sinceVal < 1_000_000_000_000 ? sinceVal * 1000 : sinceVal;
    return Math.max(0, Math.floor((Date.now() - ms) / 1000));
  }
  if (typeof sinceVal === "string" && sinceVal.length > 0) {
    const ms = new Date(sinceVal).getTime();
    if (Number.isFinite(ms)) {
      return Math.max(0, Math.floor((Date.now() - ms) / 1000));
    }
  }
  return 0;
}

export function adaptThread(raw: unknown): ThreadSummary {
  const rec = asRecord(raw);
  const id = asString(rec.threadId ?? rec.thread_id ?? rec.id);
  const tokens = extractTokens(rec);
  const statusObj = rec.status && typeof rec.status === "object" ? asRecord(rec.status) : null;
  const statusField = statusObj ? statusObj.state : rec.state ?? rec.status;
  const retired = isRecordRetired(rec, statusObj, statusField);

  const projectId = asString(
    rec.project_id ??
      rec.projectId ??
      rec.project ??
      (asString(rec.targetKind).toLowerCase() === "project" ? rec.targetId : undefined),
  );

  return {
    id,
    projectId,
    taskKey: asOptionalString(rec.task_key ?? rec.taskKey),
    title: asString(rec.targetLabel ?? rec.title, id || "Thread"),
    role: asString(rec.role ?? rec.kind, "agent"),
    model: asString(rec.model, "unknown"),
    status: retired ? "completed" : normalizeThreadStatus(statusField),
    ...(retired ? { retired: true } : {}),
    inputTokens: tokens.input,
    outputTokens: tokens.output,
    totalTokens: tokens.total,
    elapsedSeconds: extractElapsedSeconds(rec),
    startedAt: asIsoTimestamp(rec.since ?? rec.started_at ?? rec.startedAt),
    updatedAt: asIsoTimestamp(rec.lastActivityAt ?? rec.updated_at ?? rec.updatedAt),
    lastMessagePreview: asOptionalString(
      rec.last_message_preview ?? rec.lastMessagePreview ?? rec.preview,
    ),
  };
}

export function adaptTaskThreadLink(
  raw: unknown,
  fallbackProjectId: string,
  fallbackTaskKey: string,
): ThreadSummary {
  const rec = asRecord(raw);
  const id = asString(rec.thread_id ?? rec.threadId ?? rec.id);
  const statusObj = rec.status && typeof rec.status === "object" ? asRecord(rec.status) : null;
  const statusVal = statusObj ? statusObj.state : rec.status ?? rec.state;
  const retired = isRecordRetired(rec, statusObj, statusVal);
  const tokens = extractTokens(rec);
  const role = asString(rec.kind ?? rec.role, "agent");

  return {
    id,
    projectId: asString(rec.project_id ?? rec.projectId, fallbackProjectId),
    taskKey: asOptionalString(rec.task_key ?? rec.taskKey) ?? fallbackTaskKey,
    title: asString(rec.title ?? rec.label, `${fallbackTaskKey} ${role}`),
    role,
    model: asString(rec.model ?? statusObj?.model, "unknown"),
    status: retired ? "completed" : normalizeThreadStatus(statusVal),
    ...(retired ? { retired: true } : {}),
    inputTokens: tokens.input,
    outputTokens: tokens.output,
    totalTokens: tokens.total,
    elapsedSeconds: extractElapsedSeconds(statusObj ?? rec),
    startedAt: asIsoTimestamp(rec.created_at ?? rec.started_at ?? rec.startedAt),
    updatedAt: asIsoTimestamp(rec.updated_at ?? rec.updatedAt ?? statusObj?.updatedAt),
    lastMessagePreview: asOptionalString(rec.last_message_preview ?? rec.preview),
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
        elapsedSeconds: extractElapsedSeconds(rawDelegate),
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

export function adaptDelegateNote(
  raw: unknown,
  projectNamesById?: Map<string, string>,
): DelegateNote {
  const rec = asRecord(raw);
  const projectId = asString(rec.project ?? rec.project_id ?? rec.projectId);
  const projectName =
    asOptionalString(rec.project_name ?? rec.projectName) ??
    projectNamesById?.get(projectId) ??
    (projectId || "project");
  const delegateName = asString(
    rec.author_label ?? rec.delegate_name ?? rec.delegateName ?? rec.author,
    "delegate",
  );
  const createdAt = asIsoTimestamp(rec.updated_at ?? rec.created_at ?? rec.createdAt);
  const id = asString(rec.id, `${projectId}:${delegateName}:${createdAt}`);

  return {
    id,
    projectId,
    projectName,
    delegateName,
    message: asString(rec.body ?? rec.message ?? rec.text),
    taskKey: asOptionalString(rec.task_key ?? rec.taskKey),
    createdAt,
  };
}

function extractPipelineStagesMeta(raw: unknown): PipelineStageMeta[] {
  const rec = asRecord(raw);
  const inner =
    rec.pipeline && typeof rec.pipeline === "object" ? asRecord(rec.pipeline) : rec;
  return asArray(inner.stages).map((stage, idx) => {
    if (typeof stage === "string") {
      return { id: stage, label: stage, gateItems: new Map() };
    }
    const sRec = asRecord(stage);
    const id = asString(sRec.id, `stage-${idx}`);
    const label = asString(sRec.label ?? sRec.name, id);
    const gateItems = new Map<string, PipelineGateItemMeta>();
    for (const rawItem of asArray(sRec.gate)) {
      const iRec = asRecord(rawItem);
      const itemId = asString(iRec.id);
      if (!itemId) continue;
      const askedOfObj =
        iRec.askedOf && typeof iRec.askedOf === "object" ? asRecord(iRec.askedOf) : null;
      const askedOfKind = askedOfObj
        ? asOptionalString(askedOfObj.kind)
        : asOptionalString(iRec.askedOf);
      const askedOfRole = askedOfObj
        ? asOptionalString(askedOfObj.role ?? askedOfObj.label)
        : undefined;
      gateItems.set(itemId, {
        id: itemId,
        kind: asOptionalString(iRec.kind ?? iRec.type),
        label: asOptionalString(iRec.label ?? iRec.name),
        command: asOptionalString(iRec.command),
        askedOfKind,
        askedOfRole,
      });
    }
    return { id, label, gateItems };
  });
}

export function adaptPipeline(raw: unknown): PipelineSummary {
  const rec = asRecord(raw);
  const inner =
    rec.pipeline && typeof rec.pipeline === "object" ? asRecord(rec.pipeline) : rec;
  const stagesMeta = extractPipelineStagesMeta(raw);
  const defaultFor = Array.isArray(rec.defaultFor)
    ? rec.defaultFor.map((item) => asString(item)).filter(Boolean)
    : undefined;
  return {
    id: asString(inner.id ?? inner.name),
    name: asString(inner.label ?? inner.name ?? inner.id),
    description: asOptionalString(inner.description),
    stages: stagesMeta.map((s) => s.label).filter(Boolean),
    builtin: typeof rec.builtin === "boolean" ? rec.builtin : undefined,
    defaultFor,
  };
}

export function adaptBootstrap(raw: unknown): BootstrapResponse {
  const rec = asRecord(raw);
  const rawTasks = asArray(rec.tasks).map(adaptTask);

  const childrenByParent = new Map<string, string[]>();
  for (const task of rawTasks) {
    if (task.parentKey) {
      const list = childrenByParent.get(task.parentKey) ?? [];
      list.push(task.key);
      childrenByParent.set(task.parentKey, list);
    }
  }

  const tasksWithGoals = rawTasks.map((task) => {
    const inferredChildren = childrenByParent.get(task.key);
    const isGoal = task.kind === "goal" || childrenByParent.has(task.key);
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
  const rawProjects = asArray(rec.projects).map(adaptProject);
  const projectNamesById = new Map(rawProjects.map((p) => [p.id, p.name]));
  const delegateNotes = asArray(rec.delegateNotes).map((note) =>
    adaptDelegateNote(note, projectNamesById),
  );

  const projects = rawProjects.map((project) => {
    let delegate = project.delegate;
    if (!delegate) {
      const delegateThread = threads.find(
        (th) => th.role.toLowerCase() === "delegate" && th.projectId === project.id,
      );
      if (delegateThread) {
        const delegateStatus = normalizeDelegateStatus(delegateThread.status);
        let elapsedSeconds = delegateThread.elapsedSeconds ?? 0;
        let activityIso: string | undefined;
        if (elapsedSeconds === 0 && delegateStatus !== "idle") {
          const noteTimes = delegateNotes
            .filter((n) => n.projectId === project.id)
            .map((n) => new Date(n.createdAt).getTime())
            .filter((ms) => Number.isFinite(ms) && ms > 0);
          const taskTimes = tasksWithGoals
            .filter((t) => t.projectId === project.id)
            .map((t) => new Date(t.updatedAt).getTime())
            .filter((ms) => Number.isFinite(ms) && ms > 0);
          const latestActivityMs =
            noteTimes.length > 0
              ? Math.max(...noteTimes)
              : taskTimes.length > 0
                ? Math.max(...taskTimes)
                : 0;
          if (latestActivityMs > 0) {
            activityIso = new Date(latestActivityMs).toISOString();
            elapsedSeconds = Math.max(0, Math.floor((Date.now() - latestActivityMs) / 1000));
          }
        }
        delegate = {
          name: delegateThread.title,
          status: delegateStatus,
          startedAt: activityIso ?? delegateThread.startedAt,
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
      // Evidence submitted by a worker is distinct from a verified pass outcome
      return {
        number,
        text: item,
        status: ev?.evidence || ev?.result ? "in_progress" : "pending",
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
      status = "in_progress";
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
          phase: undefined,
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
          phase: rec.phase !== undefined ? normalizePhase(rec.phase) : undefined,
          rawPhase: asOptionalString(rec.phase),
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

function isPersonTarget(askedOf?: string): boolean {
  if (!askedOf) return false;
  const lowered = askedOf.trim().toLowerCase();
  return lowered === "person" || lowered === "human" || lowered === "user";
}

function adaptDaemonGateRun(
  raw: unknown,
  idx: number,
  stagesMeta: PipelineStageMeta[],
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
  const stageMeta = stageIndex !== undefined ? stagesMeta[stageIndex] : undefined;
  const stage =
    stageMeta?.label ??
    asOptionalString(rec.stage) ??
    (stageIndex !== undefined ? `stage ${stageIndex + 1}` : "gate");

  const checks: GateCheckResult[] = [];
  const reviews: GateReviewResult[] = [];
  const questions: GateQuestionResult[] = [];

  for (const [rIdx, rawResult] of asArray(rec.results).entries()) {
    const res = asRecord(rawResult);
    const kind = asString(res.kind).toLowerCase();
    const itemId = asString(res.item_id, `item-${rIdx}`);
    const gateItem = stageMeta?.gateItems.get(itemId);

    if (kind === "question") {
      if (isPersonTarget(gateItem?.askedOfKind)) {
        questions.push({
          id: itemId,
          label: asString(gateItem?.label, itemId),
          respondent: asString(res.respondent, "Human"),
          outcome: asString(res.outcome, "pending"),
          summary: asString(res.output ?? res.summary),
        });
      } else {
        reviews.push({
          id: itemId,
          reviewer: asString(res.respondent ?? gateItem?.askedOfRole ?? gateItem?.label, "Reviewer"),
          outcome: normalizeReviewOutcome(res.outcome),
          summary: asString(res.output ?? res.summary),
          findings: Array.isArray(res.findings)
            ? res.findings.map((f) => asString(f)).filter(Boolean)
            : undefined,
        });
      }
    } else {
      checks.push({
        id: itemId,
        name: asString(gateItem?.label ?? res.name ?? res.item_id, `Check ${rIdx + 1}`),
        command: asString(gateItem?.command ?? res.command ?? res.item_id),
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
    startedAt: asIsoTimestamp(rec.created_at ?? rec.started_at),
    finishedAt:
      rec.ended_at !== undefined && rec.ended_at !== null
        ? asIsoTimestamp(rec.ended_at)
        : rec.finished_at !== undefined && rec.finished_at !== null
          ? asIsoTimestamp(rec.finished_at)
          : undefined,
    checks,
    reviews,
    ...(questions.length > 0 ? { questions } : {}),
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
    createdAt: asIsoTimestamp(rec.at ?? rec.created_at ?? rec.createdAt),
  };
}

export function adaptTaskDetail(raw: unknown): TaskDetail {
  const rec = asRecord(raw);
  const taskRec = asRecord(rec.task);
  const baseTask = adaptTask(taskRec);

  const pipelineObj = rec.pipeline ? adaptPipeline(rec.pipeline) : undefined;
  const stagesMeta = rec.pipeline ? extractPipelineStagesMeta(rec.pipeline) : [];
  const pipeline = pipelineObj?.name || baseTask.pipeline;

  const stageVal = rec.stage;
  const stage =
    typeof stageVal === "string"
      ? stageVal
      : asOptionalString(asRecord(stageVal).label ?? asRecord(stageVal).id) ?? baseTask.stage;

  const acceptanceCriteria = adaptProofsAndEvidence(
    taskRec.proofs_json,
    taskRec.evidence_json,
  );
  const dependencies = adaptDependenciesFromJson(taskRec.depends_on_json);
  const gateRuns = asArray(rec.runs).map((run, idx) =>
    adaptDaemonGateRun(run, idx, stagesMeta),
  );
  const openCards = asArray(rec.cards)
    .map((c) => adaptCard(c, baseTask.projectId))
    .filter((card) => !card.status || card.status === "open");
  const threads = asArray(rec.threads).map((t) =>
    adaptTaskThreadLink(t, baseTask.projectId, baseTask.key),
  );
  const children = asArray(rec.children).map(adaptTask);
  const recentEvents = asArray(rec.recentEvents).map(adaptEvent);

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

function extractTextContent(raw: unknown): string {
  if (typeof raw === "string") return raw;
  if (Array.isArray(raw)) {
    return raw
      .map((block) => {
        if (typeof block === "string") return block;
        const b = asRecord(block);
        return asString(b.text ?? b.thinking ?? b.content ?? b.output);
      })
      .filter(Boolean)
      .join("\n");
  }
  return "";
}

function extractArgs(raw: unknown): Record<string, unknown> | string | undefined {
  if (typeof raw === "string" && raw.trim().length > 0) return raw;
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    return raw as Record<string, unknown>;
  }
  return undefined;
}

function normalizeLiveToolStatus(
  raw: unknown,
  isError?: boolean,
): LiveToolCall["status"] {
  const val = asOptionalString(raw)?.toLowerCase();
  if (
    val === "running" ||
    val === "done" ||
    val === "error" ||
    val === "waiting" ||
    val === "sleeping"
  ) {
    return val;
  }
  if (val === "completed" || val === "ok" || val === "success") return "done";
  if (val === "failed" || isError) return "error";
  if (val === "pending" || val === "queued") return "waiting";
  return undefined;
}

function adaptLiveToolCall(raw: unknown): LiveToolCall | null {
  if (typeof raw === "string" && raw.trim().length > 0) {
    return { name: raw.trim() };
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const rec = asRecord(raw);
  const name = asOptionalString(rec.name ?? rec.toolName ?? rec.tool_name);
  if (!name) return null;
  return {
    id: asOptionalString(rec.callId ?? rec.call_id ?? rec.id ?? rec.toolCallId ?? rec.tool_call_id),
    name,
    args: extractArgs(rec.args ?? rec.arguments ?? rec.input),
    summary: asOptionalString(rec.summary ?? rec.title),
    status: normalizeLiveToolStatus(rec.status, asBoolean(rec.isError ?? rec.is_error, false)),
    output: asOptionalString(rec.output ?? rec.stdout ?? rec.result),
    stderr: asOptionalString(rec.stderr),
    diff: asOptionalString(rec.diff ?? rec.patch),
    startedAt:
      rec.startedAt || rec.started_at ? asIsoTimestamp(rec.startedAt ?? rec.started_at) : undefined,
  };
}

export function adaptLiveState(rawLive: unknown): {
  live: boolean;
  liveState?: ThreadLiveState;
  status?: ThreadStatus;
  activeTool?: string;
} {
  if (typeof rawLive === "boolean") {
    return { live: rawLive };
  }
  if (!rawLive || typeof rawLive !== "object" || Array.isArray(rawLive)) {
    return { live: false };
  }
  const liveObj = asRecord(rawLive);
  const state = asOptionalString(liveObj.state);
  const streamingText = asOptionalString(liveObj.streamingText ?? liveObj.streaming_text);
  const streamingThinking = asOptionalString(
    liveObj.streamingThinking ?? liveObj.streaming_thinking,
  );
  const rawTools = liveObj.activeTools ?? liveObj.active_tools;
  let activeTools: LiveToolCall[] | undefined;
  if (Array.isArray(rawTools)) {
    // Preserve empty array explicitly so an authoritative `activeTools: []` clears stale tools
    activeTools = rawTools
      .map(adaptLiveToolCall)
      .filter((t): t is LiveToolCall => t !== null);
  } else {
    const singular = adaptLiveToolCall(
      liveObj.activeTool ?? liveObj.active_tool ?? liveObj.toolName,
    );
    if (singular) activeTools = [singular];
  }

  const runningTools = (activeTools ?? []).filter(
    (t) => !t.status || t.status === "running",
  );
  const hasActiveStreaming = Boolean(
    streamingText || streamingThinking || runningTools.length > 0,
  );
  const live = Boolean(
    hasActiveStreaming ||
      (state && state.toLowerCase() !== "idle" && state.toLowerCase() !== "completed"),
  );

  const liveState: ThreadLiveState = {
    ...(state ? { state } : {}),
    ...(streamingText ? { streamingText } : {}),
    ...(streamingThinking ? { streamingThinking } : {}),
    ...(activeTools !== undefined ? { activeTools } : {}),
  };

  return {
    live,
    liveState,
    status: state ? normalizeThreadStatus(state) : hasActiveStreaming ? "running" : undefined,
    activeTool: runningTools[0]?.name,
  };
}

function normalizeEntryStatus(
  raw: unknown,
  isError?: boolean,
): TranscriptEntry["status"] {
  const rawStatus = asOptionalString(raw)?.toLowerCase();
  if (
    rawStatus === "running" ||
    rawStatus === "done" ||
    rawStatus === "error" ||
    rawStatus === "waiting" ||
    rawStatus === "sleeping"
  ) {
    return rawStatus;
  }
  if (rawStatus === "completed" || rawStatus === "ok" || rawStatus === "success") {
    return "done";
  }
  if (rawStatus === "failed" || isError) {
    return "error";
  }
  if (rawStatus === "pending" || rawStatus === "queued") {
    return "waiting";
  }
  return undefined;
}

export function adaptTranscriptEntry(raw: unknown, idx: number): TranscriptEntry {
  const rec = asRecord(raw);
  const rawRole = asString(rec.role ?? rec.kind ?? rec.type, "assistant");
  const lowered = rawRole.toLowerCase();
  let kind: TranscriptEntryKind = "assistant";
  if (lowered === "user" || lowered === "human") {
    kind = "user";
  } else if (lowered === "thinking" || lowered === "thought" || lowered === "reasoning") {
    kind = "thinking";
  } else if (
    lowered === "toolresult" ||
    lowered === "tool_result" ||
    lowered === "tool" ||
    lowered === "toolcall" ||
    lowered === "tool_call" ||
    lowered === "tool_use"
  ) {
    kind = "tool";
  } else if (lowered === "system") {
    kind = "system";
  }

  const isError = asBoolean(rec.isError ?? rec.is_error, false);
  const status =
    normalizeEntryStatus(rec.status, isError) ??
    (kind === "tool" && (lowered === "toolresult" || lowered === "tool_result")
      ? isError
        ? "error"
        : "done"
      : undefined);

  const content =
    extractTextContent(rec.content) ||
    asString(rec.text ?? rec.body ?? rec.thinking);
  const output = asOptionalString(rec.output ?? rec.stdout ?? rec.result);
  const stderr = asOptionalString(rec.stderr);
  const diff = asOptionalString(rec.diff ?? rec.patch);
  const args = extractArgs(rec.args ?? rec.arguments ?? rec.input);
  const durationMs =
    typeof rec.durationMs === "number"
      ? rec.durationMs
      : typeof rec.duration_ms === "number"
        ? rec.duration_ms
        : undefined;
  const exitCode =
    typeof rec.exitCode === "number"
      ? rec.exitCode
      : typeof rec.exit_code === "number"
        ? rec.exit_code
        : undefined;

  return {
    id: asString(rec.id, `entry-${idx}`),
    timestamp: asIsoTimestamp(rec.timestamp ?? rec.created_at),
    kind,
    author: asString(
      rec.author,
      kind === "user"
        ? "You"
        : kind === "tool"
          ? "Tool"
          : kind === "thinking"
            ? "Thinking"
            : kind === "system"
              ? "Factory"
              : "Agent",
    ),
    content,
    summary: asOptionalString(rec.summary ?? rec.title),
    toolCallId: asOptionalString(rec.toolCallId ?? rec.tool_call_id ?? rec.callId ?? rec.call_id),
    toolName: asOptionalString(rec.toolName ?? rec.tool_name ?? rec.name),
    args,
    output,
    stderr,
    diff,
    durationMs,
    exitCode,
    status,
    streaming: typeof rec.streaming === "boolean" ? rec.streaming : undefined,
    tokenCount:
      typeof rec.tokenCount === "number"
        ? rec.tokenCount
        : typeof rec.tokens === "number"
          ? rec.tokens
          : undefined,
  };
}

export function mergeToolResultIntoEntry(
  target: TranscriptEntry,
  result: TranscriptEntry,
): TranscriptEntry {
  const resultOutput = result.output ?? (result.content || undefined);
  const nextStatus = result.status ?? target.status;
  return {
    ...target,
    toolName: target.toolName ?? result.toolName,
    summary: result.summary ?? target.summary,
    args: target.args ?? result.args,
    output: resultOutput ?? target.output,
    stderr: result.stderr ?? target.stderr,
    diff: result.diff ?? target.diff,
    content: target.content || result.content,
    durationMs: result.durationMs ?? target.durationMs,
    exitCode: result.exitCode ?? target.exitCode,
    status: nextStatus,
    streaming: nextStatus === "done" || nextStatus === "error" ? false : target.streaming,
  };
}

export function adaptTranscriptEntries(rawMessages: unknown[]): TranscriptEntry[] {
  const entries: TranscriptEntry[] = [];
  const toolIndexByCallId = new Map<string, number>();

  for (const [idx, raw] of rawMessages.entries()) {
    const rec = asRecord(raw);
    const rawRole = asString(rec.role ?? rec.kind ?? rec.type, "assistant").toLowerCase();
    const baseId = asString(rec.id, `entry-${idx}`);
    const timestamp = asIsoTimestamp(rec.timestamp ?? rec.created_at);

    // Handle toolResult / tool_result correlated by toolCallId
    if (rawRole === "toolresult" || rawRole === "tool_result") {
      const adapted = adaptTranscriptEntry(raw, idx);
      if (adapted.toolCallId && toolIndexByCallId.has(adapted.toolCallId)) {
        const targetIdx = toolIndexByCallId.get(adapted.toolCallId)!;
        entries[targetIdx] = mergeToolResultIntoEntry(entries[targetIdx]!, adapted);
      } else {
        if (adapted.toolCallId) {
          toolIndexByCallId.set(adapted.toolCallId, entries.length);
        }
        entries.push(adapted);
      }
      continue;
    }

    // Handle assistant messages that carry embedded thinking, toolCalls, or structured content blocks
    const rawToolCalls = asArray(rec.toolCalls ?? rec.tool_calls);
    const rawThinking = asOptionalString(rec.thinking);
    const contentBlocks = Array.isArray(rec.content) ? rec.content : null;

    if (
      rawRole === "assistant" &&
      (rawThinking || rawToolCalls.length > 0 || contentBlocks !== null)
    ) {
      if (rawThinking) {
        entries.push({
          id: `${baseId}:thinking`,
          timestamp,
          kind: "thinking",
          author: "Thinking",
          content: rawThinking,
          durationMs:
            typeof rec.thinkingDurationMs === "number"
              ? rec.thinkingDurationMs
              : undefined,
        });
      }

      if (contentBlocks) {
        const textParts: string[] = [];
        for (const [bIdx, block] of contentBlocks.entries()) {
          if (typeof block === "string") {
            textParts.push(block);
            continue;
          }
          const b = asRecord(block);
          const bType = asString(b.type).toLowerCase();
          if (bType === "thinking" || bType === "thought") {
            const thought = asOptionalString(b.thinking ?? b.text ?? b.content);
            if (thought) {
              entries.push({
                id: `${baseId}:thinking:${bIdx}`,
                timestamp,
                kind: "thinking",
                author: "Thinking",
                content: thought,
              });
            }
          } else if (bType === "tool_use" || bType === "tool_call" || bType === "toolcall") {
            const tcId = asOptionalString(
              b.callId ?? b.call_id ?? b.id ?? b.toolCallId ?? b.tool_call_id,
            );
            const tcEntry: TranscriptEntry = {
              id: `${baseId}:tool:${tcId ?? bIdx}`,
              timestamp,
              kind: "tool",
              author: "Tool",
              toolCallId: tcId,
              toolName: asOptionalString(b.name ?? b.toolName ?? b.tool_name),
              args: extractArgs(b.input ?? b.args ?? b.arguments),
              content: "",
              status: normalizeEntryStatus(b.status),
            };
            if (tcId) toolIndexByCallId.set(tcId, entries.length);
            entries.push(tcEntry);
          } else {
            const text = asOptionalString(b.text ?? b.content);
            if (text) textParts.push(text);
          }
        }
        const joinedText = textParts.join("\n").trim();
        if (joinedText) {
          entries.push({
            id: baseId,
            timestamp,
            kind: "assistant",
            author: asString(rec.author, "Agent"),
            content: joinedText,
            tokenCount:
              typeof rec.tokenCount === "number"
                ? rec.tokenCount
                : typeof rec.tokens === "number"
                  ? rec.tokens
                  : undefined,
          });
        }
      } else {
        const assistantText = asString(rec.content ?? rec.text ?? rec.body).trim();
        if (assistantText) {
          entries.push({
            id: baseId,
            timestamp,
            kind: "assistant",
            author: asString(rec.author, "Agent"),
            content: assistantText,
            tokenCount:
              typeof rec.tokenCount === "number"
                ? rec.tokenCount
                : typeof rec.tokens === "number"
                  ? rec.tokens
                  : undefined,
          });
        }
      }

      for (const [tcIdx, rawTc] of rawToolCalls.entries()) {
        const tc = asRecord(rawTc);
        const tcId = asOptionalString(
          tc.callId ?? tc.call_id ?? tc.id ?? tc.toolCallId ?? tc.tool_call_id,
        );
        const tcEntry: TranscriptEntry = {
          id: `${baseId}:tool:${tcId ?? tcIdx}`,
          timestamp,
          kind: "tool",
          author: "Tool",
          toolCallId: tcId,
          toolName: asOptionalString(tc.name ?? tc.toolName ?? tc.tool_name),
          summary: asOptionalString(tc.summary ?? tc.title),
          args: extractArgs(tc.args ?? tc.arguments ?? tc.input),
          output: asOptionalString(tc.output ?? tc.stdout ?? tc.result),
          stderr: asOptionalString(tc.stderr),
          diff: asOptionalString(tc.diff ?? tc.patch),
          durationMs:
            typeof tc.durationMs === "number"
              ? tc.durationMs
              : typeof tc.duration_ms === "number"
                ? tc.duration_ms
                : undefined,
          exitCode:
            typeof tc.exitCode === "number"
              ? tc.exitCode
              : typeof tc.exit_code === "number"
                ? tc.exit_code
                : undefined,
          content: asString(tc.content),
          status: normalizeEntryStatus(tc.status, asBoolean(tc.isError ?? tc.is_error, false)),
        };
        if (tcId) toolIndexByCallId.set(tcId, entries.length);
        entries.push(tcEntry);
      }

      continue;
    }

    const adapted = adaptTranscriptEntry(raw, idx);
    if (adapted.kind === "tool" && adapted.toolCallId) {
      toolIndexByCallId.set(adapted.toolCallId, entries.length);
    }
    entries.push(adapted);
  }

  return entries;
}

export function adaptThreadTranscript(raw: unknown, fallbackThreadId: string): ThreadTranscript {
  const rec = asRecord(raw);
  const adaptedLive = adaptLiveState(rec.live);
  const activeTool =
    adaptedLive.activeTool ?? asOptionalString(rec.activeTool ?? rec.active_tool);

  const liveRec = rec.live && typeof rec.live === "object" ? asRecord(rec.live) : null;
  const statusRaw = adaptedLive.status ?? rec.state ?? rec.status;
  const retired = isRecordRetired(rec, liveRec, statusRaw);
  const status = retired
    ? "completed"
    : normalizeThreadStatus(statusRaw ?? (adaptedLive.live ? "running" : "idle"));
  const hasUsage = Boolean(rec.usage || rec.tokens || rec.totalTokens || rec.total_tokens);
  const tokens = hasUsage ? extractTokens(rec) : undefined;

  return {
    source: "live",
    threadId: asString(rec.threadId ?? rec.id, fallbackThreadId),
    title: asString(rec.targetLabel ?? rec.title, fallbackThreadId),
    role: asString(rec.role, "agent"),
    model: asString(rec.model, "unknown"),
    status,
    ...(retired ? { retired: true } : {}),
    taskKey: asOptionalString(rec.task_key ?? rec.taskKey),
    live: adaptedLive.live,
    liveState: adaptedLive.liveState,
    activeTool,
    inputTokens: tokens?.input,
    outputTokens: tokens?.output,
    totalTokens: tokens?.total,
    entries: adaptTranscriptEntries(asArray(rec.messages ?? rec.entries)),
  };
}

export function formatOperationPayload(
  name: FactoryOperationName,
  payload: OperationPayload,
): Record<string, unknown> {
  if (name === "create-task") {
    const { projectId, pipeline, ...rest } = payload as Partial<CreateTaskPayload> &
      Record<string, unknown>;
    return {
      ...rest,
      ...(projectId !== undefined ? { project: projectId } : {}),
      ...(pipeline ? { pipelineId: pipeline } : {}),
    };
  }

  if (name === "create-ticket") {
    const { projectId, ...rest } = payload as Partial<CreateTicketPayload> &
      Record<string, unknown>;
    return {
      ...rest,
      ...(projectId !== undefined ? { project: projectId } : {}),
    };
  }

  if (name === "decide") {
    const { cardId, optionId, ...rest } = payload as Partial<DecidePayload> &
      Record<string, unknown>;
    return {
      ...rest,
      ...(cardId !== undefined ? { card: cardId } : {}),
      ...(optionId !== undefined ? { option: optionId } : {}),
    };
  }

  if (name === "pause" || name === "resume" || name === "cancel") {
    const { taskKey, ...rest } = payload as Partial<TaskKeyPayload> & Record<string, unknown>;
    return {
      ...rest,
      ...(taskKey !== undefined ? { key: taskKey } : {}),
    };
  }

  if (name === "tell") {
    const { threadId, text, ...rest } = payload as Partial<TellPayload> & Record<string, unknown>;
    return {
      ...rest,
      ...(threadId !== undefined ? { thread: threadId } : {}),
      ...(text !== undefined ? { text } : {}),
    };
  }

  if (name === "steer" || name === "message") {
    const { taskKey, threadId, text, ...rest } = payload as Partial<SteerOrMessagePayload> &
      Record<string, unknown>;
    return {
      ...rest,
      ...(taskKey !== undefined ? { key: taskKey } : {}),
      ...(text !== undefined ? { text } : {}),
      ...(threadId !== undefined ? { thread: threadId } : {}),
    };
  }

  if (name === "swap-thread") {
    const { taskKey, threadId, ...rest } = payload as Partial<SwapThreadPayload> &
      Record<string, unknown>;
    return {
      ...rest,
      ...(taskKey !== undefined ? { task: taskKey } : {}),
      ...(threadId !== undefined ? { thread: threadId } : {}),
    };
  }

  if (name === "tell-person") {
    const { projectId, taskKey, text, ...rest } = payload as Partial<TellPersonPayload> &
      Record<string, unknown>;
    return {
      ...rest,
      ...(projectId !== undefined ? { project: projectId } : {}),
      ...(text !== undefined ? { text } : {}),
      ...(taskKey !== undefined ? { key: taskKey } : {}),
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
    const cardRec = ev.card && typeof ev.card === "object" ? asRecord(ev.card) : undefined;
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
        holder: asOptionalString(ev.holder ?? ev.asked_of ?? ev.askedOf ?? cardRec?.holder),
        taskKey: asOptionalString(ev.task_key ?? ev.taskKey ?? ev.key ?? cardRec?.task_key ?? cardRec?.taskKey),
        projectId: asOptionalString(ev.project_id ?? ev.projectId ?? ev.project ?? cardRec?.project_id ?? cardRec?.projectId),
        threadId: asOptionalString(ev.threadId ?? ev.thread_id ?? cardRec?.threadId ?? cardRec?.thread_id),
        cardId: asOptionalString(ev.cardId ?? ev.card_id ?? cardRec?.id),
        createdAt: asIsoTimestamp(ev.at ?? ev.created_at ?? ev.createdAt, new Date().toISOString()),
      },
    };
  }

  if (rec.type === "thread_subscribed") {
    const threadId = asString(rec.threadId ?? rec.thread_id);
    if (!threadId) return null;
    const snapshotRaw =
      rec.snapshot && typeof rec.snapshot === "object"
        ? rec.snapshot
        : rec.transcript && typeof rec.transcript === "object"
          ? rec.transcript
          : rec;
    return {
      type: "thread_subscribed",
      threadId,
      transcript: adaptThreadTranscript(snapshotRaw, threadId),
    };
  }

  if (rec.type === "thread_update") {
    const threadId = asString(rec.threadId ?? rec.thread_id);
    if (!threadId) return null;
    const update = rec.update && typeof rec.update === "object" ? asRecord(rec.update) : rec;
    const appendedMessages = adaptTranscriptEntries(asArray(update.appendedMessages));
    const hasLive = update.live !== undefined;
    const adaptedLive = hasLive ? adaptLiveState(update.live) : undefined;
    const activeTool =
      adaptedLive?.activeTool ?? asOptionalString(update.activeTool ?? update.active_tool);
    const usage = update.usage ? extractTokens(update) : undefined;
    const statusRaw = adaptedLive?.status ?? update.state ?? update.status;
    const liveRec = update.live && typeof update.live === "object" ? asRecord(update.live) : null;
    const retired = isRecordRetired(update, liveRec, statusRaw) || asBoolean(rec.retired, false);

    return {
      type: "thread_update",
      threadId,
      taskKey: asOptionalString(rec.task_key ?? rec.taskKey ?? update.task_key ?? update.taskKey),
      status: retired ? "completed" : statusRaw ? normalizeThreadStatus(statusRaw) : undefined,
      ...(retired ? { retired: true } : {}),
      live: adaptedLive?.live,
      liveState: adaptedLive?.liveState,
      activeTool,
      usage,
      totalTokens: usage?.total,
      appendedMessages: appendedMessages.length > 0 ? appendedMessages : undefined,
      entry: appendedMessages[appendedMessages.length - 1],
      updatedAt: asIsoTimestamp(
        update.updated_at ?? update.updatedAt ?? rec.updated_at ?? rec.updatedAt,
        new Date().toISOString(),
      ),
    };
  }

  return null;
}
