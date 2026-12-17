export type DataSource = "live" | "demo";

export type TaskKind = "task" | "ticket" | "goal";

export type TaskPhase =
  | "queued"
  | "active"
  | "running"
  | "review"
  | "blocked"
  | "paused"
  | "done"
  | "cancelled";

export type DelegateStatus = "active" | "idle" | "waiting" | "paused";

export type ThreadStatus = "running" | "idle" | "waiting" | "error" | "completed";

export type CriterionStatus = "pending" | "in_progress" | "passed" | "failed";

export type CheckOutcome = "passed" | "failed" | "running" | "pending" | "skipped";

export type ReviewOutcome = "approved" | "changes_requested" | "pending" | "running";

export type CardHolder = "person" | "human" | "agent" | "delegate" | (string & {});

export interface DelegateInfo {
  name: string;
  status: DelegateStatus;
  startedAt?: string;
  elapsedSeconds: number;
  currentFocus?: string;
}

export interface ProjectSummary {
  id: string;
  name: string;
  keyPrefix: string;
  description?: string;
  delegate?: DelegateInfo;
  activeTaskCount: number;
  openCardCount: number;
}

export interface TaskSummary {
  key: string;
  projectId: string;
  title: string;
  kind: TaskKind;
  phase: TaskPhase;
  rawPhase?: string;
  stage?: string;
  pipeline?: string;
  paused: boolean;
  parentKey?: string;
  childKeys?: string[];
  dependsOn?: string[];
  openCardCount: number;
  activeThreadId?: string;
  orchestratorThreadId?: string;
  branch?: string;
  priority?: "low" | "normal" | "high" | "urgent";
  updatedAt: string;
  createdAt: string;
}

export interface CardOption {
  id: string;
  label: string;
  detail?: string;
  suggested?: boolean;
}

export interface CardItem {
  id: string;
  taskKey?: string;
  projectId: string;
  title: string;
  summary: string;
  question: string;
  kind: "decision" | "approval" | "question" | "review";
  holder: CardHolder;
  status?: string;
  options: CardOption[];
  threadId?: string;
  author?: string;
  createdAt: string;
}

export function isPersonHeldCard(card: Pick<CardItem, "holder">): boolean {
  const normalized = card.holder.trim().toLowerCase();
  return normalized === "person" || normalized === "human" || normalized === "user";
}

export interface DelegateNote {
  id: string;
  projectId: string;
  projectName: string;
  delegateName: string;
  message: string;
  taskKey?: string;
  createdAt: string;
}

export interface ThreadSummary {
  id: string;
  projectId: string;
  taskKey?: string;
  title: string;
  role: string;
  model: string;
  status: ThreadStatus;
  retired?: boolean;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  elapsedSeconds?: number;
  startedAt: string;
  updatedAt: string;
  lastMessagePreview?: string;
}

export interface PipelineSummary {
  id: string;
  name: string;
  description?: string;
  stages: string[];
  builtin?: boolean;
  defaultFor?: string[];
}

export interface BootstrapResponse {
  source: DataSource;
  projects: ProjectSummary[];
  tasks: TaskSummary[];
  openCards: CardItem[];
  delegateNotes: DelegateNote[];
  threads: ThreadSummary[];
  pipelines: PipelineSummary[];
  version: string;
}

export interface AcceptanceCriterion {
  number: number;
  text: string;
  status: CriterionStatus;
  result?: string;
  evidence?: string;
}

export interface GateCheckResult {
  id: string;
  name: string;
  command: string;
  outcome: CheckOutcome;
  durationMs?: number;
  output?: string;
}

export interface GateReviewResult {
  id: string;
  reviewer: string;
  outcome: ReviewOutcome;
  summary: string;
  findings?: string[];
}

export interface GateQuestionResult {
  id: string;
  label: string;
  respondent: string;
  outcome: string;
  summary: string;
}

export interface GateRun {
  round: number;
  stage: string;
  status: "passed" | "failed" | "running" | "pending";
  startedAt: string;
  finishedAt?: string;
  checks: GateCheckResult[];
  reviews: GateReviewResult[];
  questions?: GateQuestionResult[];
}

export interface TaskDependency {
  key: string;
  title: string;
  phase?: TaskPhase;
  rawPhase?: string;
  relation: "blocks" | "blocked_by";
}

export interface FactoryEvent {
  id: string;
  type: string;
  summary: string;
  taskKey?: string;
  projectId?: string;
  threadId?: string;
  createdAt: string;
}

export interface TaskDetail extends TaskSummary {
  source: DataSource;
  brief: string;
  request?: string;
  acceptanceCriteria: AcceptanceCriterion[];
  gateRuns: GateRun[];
  children: TaskSummary[];
  dependencies: TaskDependency[];
  openCards: CardItem[];
  threads: ThreadSummary[];
  recentEvents: FactoryEvent[];
}

export type TranscriptEntryKind = "user" | "assistant" | "tool" | "thinking" | "system";

export interface LiveToolCall {
  id?: string;
  name: string;
  args?: Record<string, unknown> | string;
  summary?: string;
  status?: "running" | "done" | "error" | "waiting" | "sleeping";
  output?: string;
  stderr?: string;
  diff?: string;
  startedAt?: string;
}

export interface ThreadLiveState {
  state?: string;
  streamingText?: string;
  streamingThinking?: string;
  activeTools?: LiveToolCall[];
}

export interface TranscriptEntry {
  id: string;
  timestamp: string;
  kind: TranscriptEntryKind;
  author: string;
  content: string;
  summary?: string;
  toolCallId?: string;
  toolName?: string;
  args?: Record<string, unknown> | string;
  output?: string;
  stderr?: string;
  diff?: string;
  durationMs?: number;
  exitCode?: number;
  status?: "running" | "done" | "error" | "waiting" | "sleeping";
  streaming?: boolean;
  tokenCount?: number;
  optimistic?: boolean;
  deliveryStatus?: "sending" | "delivered" | "failed";
}

export interface ThreadTranscript {
  source: DataSource;
  threadId: string;
  title: string;
  role: string;
  model: string;
  status: ThreadStatus;
  retired?: boolean;
  taskKey?: string;
  live: boolean;
  liveState?: ThreadLiveState;
  activeTool?: string;
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
  entries: TranscriptEntry[];
}

export type FactoryOperationName =
  | "create-task"
  | "create-ticket"
  | "decide"
  | "pause"
  | "resume"
  | "steer"
  | "message"
  | "tell"
  | "swap-thread"
  | "cancel"
  | "tell-person"
  | (string & {});

export interface CreateTaskPayload {
  projectId: string;
  title: string;
  brief: string;
  pipeline?: string;
  parentKey?: string;
  kind?: TaskKind;
  proof?: string[];
  start?: boolean;
  [key: string]: unknown;
}

export interface CreateTicketPayload {
  projectId: string;
  title?: string;
  request: string;
  [key: string]: unknown;
}

export interface DecidePayload {
  cardId: string;
  optionId: string;
  note?: string;
  [key: string]: unknown;
}

export interface TaskKeyPayload {
  taskKey: string;
  reason?: string;
  [key: string]: unknown;
}

export interface TellPayload {
  threadId: string;
  text: string;
  [key: string]: unknown;
}

export interface SteerOrMessagePayload {
  taskKey: string;
  text: string;
  threadId?: string;
  [key: string]: unknown;
}

export interface SwapThreadPayload {
  taskKey?: string;
  threadId?: string;
  project?: string;
  provider: string;
  model: string;
  reason: string;
  role?: string;
  requestId?: string;
  [key: string]: unknown;
}

export interface TellPersonPayload {
  projectId: string;
  text: string;
  taskKey?: string;
  [key: string]: unknown;
}

export type OperationPayload =
  | CreateTaskPayload
  | CreateTicketPayload
  | DecidePayload
  | TaskKeyPayload
  | TellPayload
  | SteerOrMessagePayload
  | SwapThreadPayload
  | TellPersonPayload
  | Record<string, unknown>;

export interface OperationResponse {
  ok: boolean;
  op: string;
  result?: Record<string, unknown>;
  text?: string;
  taskKey?: string;
  cardId?: string;
  threadId?: string;
  message?: string;
}

export interface WsEventFrame {
  type: "event";
  event: {
    id: string;
    kind:
      | "card"
      | "card_opened"
      | "card_answered"
      | "task_created"
      | "task_updated"
      | "merged"
      | "task_merged"
      | "tell-person"
      | "delegate_note"
      | "gate_updated"
      | "gate_failed"
      | (string & {});
    title?: string;
    summary: string;
    body?: string;
    holder?: CardHolder;
    taskKey?: string;
    projectId?: string;
    threadId?: string;
    cardId?: string;
    createdAt: string;
  };
}

export interface WsThreadSubscribedFrame {
  type: "thread_subscribed";
  threadId: string;
  transcript: ThreadTranscript;
}

export interface WsThreadUpdateFrame {
  type: "thread_update";
  threadId: string;
  taskKey?: string;
  status?: ThreadStatus;
  retired?: boolean;
  live?: boolean;
  liveState?: ThreadLiveState;
  activeTool?: string;
  totalTokens?: number;
  usage?: { input: number; output: number; total: number };
  appendedMessages?: TranscriptEntry[];
  entry?: TranscriptEntry;
  updatedAt: string;
}

export type WsFrame = WsEventFrame | WsThreadSubscribedFrame | WsThreadUpdateFrame;

export type ConnectionState =
  | "connecting"
  | "connected"
  | "reconnecting"
  | "disconnected"
  | "demo";
