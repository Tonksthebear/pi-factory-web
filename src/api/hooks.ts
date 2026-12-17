import {
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
  type UseMutationResult,
  type UseQueryResult,
} from "@tanstack/react-query";
import {
  createContext,
  createElement,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { mergeToolResultIntoEntry } from "./adapters";
import {
  defaultFactoryClient,
  type FactoryClient,
  type WsConnectionHandle,
} from "./client";
import type {
  BootstrapResponse,
  ConnectionState,
  DataSource,
  FactoryOperationName,
  OperationPayload,
  OperationResponse,
  TaskDetail,
  ThreadTranscript,
  TranscriptEntry,
  WsFrame,
  WsThreadSubscribedFrame,
  WsThreadUpdateFrame,
} from "./types";

export const factoryQueryKeys = {
  all: ["factory"] as const,
  source: (source: DataSource) => [...factoryQueryKeys.all, source] as const,
  bootstrap: (source: DataSource) => [...factoryQueryKeys.all, source, "bootstrap"] as const,
  taskDetail: (source: DataSource, taskKey: string) =>
    [...factoryQueryKeys.all, source, "task", taskKey] as const,
  threadTranscript: (source: DataSource, threadId: string) =>
    [...factoryQueryKeys.all, source, "thread", threadId] as const,
};

const FactoryClientContext = createContext<FactoryClient>(defaultFactoryClient);

export function FactoryClientProvider({
  client,
  children,
}: {
  client: FactoryClient;
  children: ReactNode;
}) {
  return createElement(FactoryClientContext.Provider, { value: client }, children);
}

export function useFactoryClient(): FactoryClient {
  return useContext(FactoryClientContext);
}

export function useDataSource(): DataSource {
  const client = useFactoryClient();
  const [source, setSource] = useState<DataSource>(() => client.getDataSource());

  useEffect(() => {
    setSource(client.getDataSource());
    return client.onOfflineFallbackChange(() => {
      setSource(client.getDataSource());
    });
  }, [client]);

  return source;
}

export function useBootstrap(): UseQueryResult<BootstrapResponse, Error> {
  const client = useFactoryClient();
  const source = useDataSource();
  return useQuery({
    queryKey: factoryQueryKeys.bootstrap(source),
    queryFn: () => client.getBootstrapForSource(source),
    staleTime: 10_000,
  });
}

export function useTaskDetail(taskKey: string | null): UseQueryResult<TaskDetail, Error> {
  const client = useFactoryClient();
  const source = useDataSource();
  return useQuery({
    queryKey: factoryQueryKeys.taskDetail(source, taskKey ?? ""),
    queryFn: () => client.getTaskDetailForSource(source, taskKey!),
    enabled: Boolean(taskKey),
    staleTime: 5_000,
  });
}

interface ThreadSyncRecord {
  revision: number;
  bufferedUpdates: WsThreadUpdateFrame[];
  hasWsSnapshot: boolean;
}

const threadSyncByClient = new WeakMap<QueryClient, Map<string, ThreadSyncRecord>>();

function getThreadSync(queryClient: QueryClient, threadId: string): ThreadSyncRecord {
  let map = threadSyncByClient.get(queryClient);
  if (!map) {
    map = new Map();
    threadSyncByClient.set(queryClient, map);
  }
  let rec = map.get(threadId);
  if (!rec) {
    rec = { revision: 0, bufferedUpdates: [], hasWsSnapshot: false };
    map.set(threadId, rec);
  }
  return rec;
}

export function useThreadTranscript(
  threadId: string | null,
): UseQueryResult<ThreadTranscript, Error> {
  const client = useFactoryClient();
  const queryClient = useQueryClient();
  const source = useDataSource();
  return useQuery({
    queryKey: factoryQueryKeys.threadTranscript(source, threadId ?? ""),
    queryFn: async () => {
      const id = threadId!;
      if (source !== "live") {
        return client.getThreadTranscriptForSource(source, id);
      }
      const sync = getThreadSync(queryClient, id);
      const startRevision = sync.revision;
      const fetched = await client.getThreadTranscriptForSource(source, id);

      // If WS already delivered thread_subscribed or newer updates while HTTP was in flight,
      // merge instead of overwriting newer live data with a stale HTTP snapshot.
      const existing = queryClient.getQueryData<ThreadTranscript>(
        factoryQueryKeys.threadTranscript("live", id),
      );
      if (existing && (sync.hasWsSnapshot || sync.revision > startRevision)) {
        return {
          ...fetched,
          ...existing,
          entries: mergeTranscriptEntries(fetched.entries, existing.entries),
        };
      }

      // Apply any thread_update frames that arrived before this snapshot entered the cache.
      let result = fetched;
      if (sync.bufferedUpdates.length > 0) {
        const pending = sync.bufferedUpdates.splice(0, sync.bufferedUpdates.length);
        for (const frame of pending) {
          result = applyUpdateToTranscript(result, frame);
        }
      }
      return result;
    },
    enabled: Boolean(threadId),
    staleTime: 3_000,
  });
}

export interface OperationVariables {
  name: FactoryOperationName;
  payload: OperationPayload;
  source?: DataSource;
}

export function useOperationMutation(): UseMutationResult<
  OperationResponse,
  Error,
  OperationVariables
> {
  const client = useFactoryClient();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ name, payload, source }) => client.runOperation(name, payload, source),
    onSuccess: (result, variables) => {
      const targetSource = variables.source ?? client.getDataSource();
      void queryClient.invalidateQueries({ queryKey: factoryQueryKeys.bootstrap(targetSource) });

      const payloadRecord = variables.payload as Record<string, unknown>;
      const taskKey =
        result.taskKey ??
        (typeof payloadRecord.taskKey === "string" ? payloadRecord.taskKey : undefined) ??
        (typeof payloadRecord.key === "string" ? payloadRecord.key : undefined);
      if (taskKey) {
        void queryClient.invalidateQueries({
          queryKey: factoryQueryKeys.taskDetail(targetSource, taskKey),
        });
      }

      const threadId =
        result.threadId ??
        (typeof payloadRecord.threadId === "string" ? payloadRecord.threadId : undefined);
      if (threadId) {
        void queryClient.invalidateQueries({
          queryKey: factoryQueryKeys.threadTranscript(targetSource, threadId),
        });
      }
    },
  });
}

function mergeTranscriptEntries(
  existing: TranscriptEntry[],
  appended: TranscriptEntry[],
): TranscriptEntry[] {
  if (appended.length === 0) return existing;
  const next = [...existing];
  const indexById = new Map(next.map((entry, idx) => [entry.id, idx]));
  const toolIndexByCallId = new Map<string, number>();
  for (const [idx, entry] of next.entries()) {
    if (entry.kind === "tool" && entry.toolCallId) {
      toolIndexByCallId.set(entry.toolCallId, idx);
    }
  }

  for (const incoming of appended) {
    if (incoming.kind === "tool" && incoming.toolCallId) {
      const matchedCallIdx = toolIndexByCallId.get(incoming.toolCallId);
      if (matchedCallIdx !== undefined) {
        next[matchedCallIdx] = mergeToolResultIntoEntry(next[matchedCallIdx]!, incoming);
        continue;
      }
    }
    const existingIdx = indexById.get(incoming.id);
    if (existingIdx !== undefined) {
      next[existingIdx] = { ...next[existingIdx], ...incoming };
    } else {
      const insertIdx = next.length;
      indexById.set(incoming.id, insertIdx);
      if (incoming.kind === "tool" && incoming.toolCallId) {
        toolIndexByCallId.set(incoming.toolCallId, insertIdx);
      }
      next.push(incoming);
    }
  }
  return next;
}

function applyUpdateToTranscript(
  prev: ThreadTranscript,
  frame: WsThreadUpdateFrame,
): ThreadTranscript {
  const appended = frame.appendedMessages ?? (frame.entry ? [frame.entry] : []);
  const nextLiveState =
    frame.liveState !== undefined
      ? frame.liveState
      : frame.live === false
        ? undefined
        : prev.liveState;
  return {
    ...prev,
    status: frame.status ?? prev.status,
    live: frame.live !== undefined ? frame.live : prev.live,
    liveState: nextLiveState,
    activeTool:
      frame.activeTool !== undefined
        ? frame.activeTool
        : frame.live === false
          ? undefined
          : nextLiveState?.activeTools?.[0]?.name ?? prev.activeTool,
    inputTokens: frame.usage?.input ?? prev.inputTokens,
    outputTokens: frame.usage?.output ?? prev.outputTokens,
    totalTokens: frame.usage?.total ?? frame.totalTokens ?? prev.totalTokens,
    entries: mergeTranscriptEntries(prev.entries, appended),
  };
}

export function applyThreadSubscribedToCache(
  queryClient: QueryClient,
  frame: WsThreadSubscribedFrame,
): void {
  const sync = getThreadSync(queryClient, frame.threadId);
  sync.revision += 1;
  sync.hasWsSnapshot = true;

  let transcript = frame.transcript;
  if (sync.bufferedUpdates.length > 0) {
    const pending = sync.bufferedUpdates.splice(0, sync.bufferedUpdates.length);
    for (const update of pending) {
      transcript = applyUpdateToTranscript(transcript, update);
    }
  }

  queryClient.setQueryData<ThreadTranscript>(
    factoryQueryKeys.threadTranscript("live", frame.threadId),
    transcript,
  );
}

export function applyThreadUpdateToCache(
  queryClient: QueryClient,
  frame: WsThreadUpdateFrame,
): void {
  const sync = getThreadSync(queryClient, frame.threadId);
  sync.revision += 1;

  const existing = queryClient.getQueryData<ThreadTranscript>(
    factoryQueryKeys.threadTranscript("live", frame.threadId),
  );
  if (!existing) {
    sync.bufferedUpdates.push(frame);
  } else {
    queryClient.setQueryData<ThreadTranscript>(
      factoryQueryKeys.threadTranscript("live", frame.threadId),
      applyUpdateToTranscript(existing, frame),
    );
  }

  const appended = frame.appendedMessages ?? (frame.entry ? [frame.entry] : []);
  queryClient.setQueryData<BootstrapResponse | undefined>(
    factoryQueryKeys.bootstrap("live"),
    (prev) => {
      if (!prev) return prev;
      const lastEntry = appended[appended.length - 1];
      return {
        ...prev,
        threads: prev.threads.map((th) => {
          if (th.id !== frame.threadId) return th;
          return {
            ...th,
            status: frame.status ?? th.status,
            inputTokens: frame.usage?.input ?? th.inputTokens,
            outputTokens: frame.usage?.output ?? th.outputTokens,
            totalTokens: frame.usage?.total ?? frame.totalTokens ?? th.totalTokens,
            updatedAt: frame.updatedAt,
            lastMessagePreview: lastEntry?.content ? lastEntry.content.slice(0, 140) : th.lastMessagePreview,
          };
        }),
      };
    },
  );
}

export interface ThreadSubscriptionController {
  subscribeThread: (threadId: string | null) => void;
  unsubscribeThread: (threadId: string) => void;
}

export interface FactoryRealtimeContextValue extends ThreadSubscriptionController {
  connectionState: ConnectionState;
  offlineFallback: boolean;
}

const FactoryRealtimeContext = createContext<ThreadSubscriptionController | null>(null);

export function FactoryRealtimeProvider({
  value,
  children,
}: {
  value: ThreadSubscriptionController;
  children: ReactNode;
}) {
  return createElement(FactoryRealtimeContext.Provider, { value }, children);
}

export function useFactoryRealtime(
  selectedThreadId: string | null = null,
  onFrame?: (frame: WsFrame) => void,
): FactoryRealtimeContextValue & { subscriptionController: ThreadSubscriptionController } {
  const client = useFactoryClient();
  const queryClient = useQueryClient();
  const [connectionState, setConnectionState] = useState<ConnectionState>(() =>
    client.isExplicitDemoMode() ? "demo" : "connecting",
  );
  const [offlineFallback, setOfflineFallback] = useState<boolean>(() =>
    client.isOfflineFallback(),
  );
  const onFrameRef = useRef(onFrame);
  onFrameRef.current = onFrame;
  const handleRef = useRef<WsConnectionHandle | null>(null);
  const desiredThreadRef = useRef<string | null>(selectedThreadId);

  useEffect(() => {
    return client.onOfflineFallbackChange((fallback) => {
      setOfflineFallback(fallback);
    });
  }, [client]);

  useEffect(() => {
    if (client.isExplicitDemoMode()) {
      setConnectionState("demo");
      return;
    }

    let hadDisconnectOrFallback = client.isOfflineFallback();
    let hasConnectedOnce = false;

    const handle = client.connectWebSocket({
      onStateChange: (next) => {
        setConnectionState(next);
        if (next === "reconnecting" || next === "disconnected") {
          hadDisconnectOrFallback = true;
        } else if (next === "connected") {
          if (hasConnectedOnce || hadDisconnectOrFallback) {
            void queryClient.invalidateQueries({ queryKey: factoryQueryKeys.all });
          }
          hasConnectedOnce = true;
          hadDisconnectOrFallback = false;
        }
      },
      onFrame: (frame) => {
        if (client.isOfflineFallback()) {
          void queryClient
            .fetchQuery({
              queryKey: factoryQueryKeys.bootstrap("live"),
              queryFn: () => client.getBootstrapForSource("live"),
            })
            .catch(() => undefined);
        }
        if (frame.type === "event") {
          void queryClient.invalidateQueries({ queryKey: factoryQueryKeys.bootstrap("live") });
          if (frame.event.taskKey) {
            void queryClient.invalidateQueries({
              queryKey: factoryQueryKeys.taskDetail("live", frame.event.taskKey),
            });
          }
          if (frame.event.threadId) {
            void queryClient.invalidateQueries({
              queryKey: factoryQueryKeys.threadTranscript("live", frame.event.threadId),
            });
          }
        } else if (frame.type === "thread_subscribed") {
          applyThreadSubscribedToCache(queryClient, frame);
        } else if (frame.type === "thread_update") {
          applyThreadUpdateToCache(queryClient, frame);
          if (!frame.appendedMessages && !frame.entry && !frame.liveState) {
            void queryClient.invalidateQueries({
              queryKey: factoryQueryKeys.threadTranscript("live", frame.threadId),
            });
          }
          if (frame.taskKey) {
            void queryClient.invalidateQueries({
              queryKey: factoryQueryKeys.taskDetail("live", frame.taskKey),
            });
          }
        }
        onFrameRef.current?.(frame);
      },
    });

    handleRef.current = handle;
    if (desiredThreadRef.current) {
      handle.subscribeThread(desiredThreadRef.current);
    }

    return () => {
      handleRef.current = null;
      handle.close();
    };
  }, [client, queryClient]);

  useEffect(() => {
    if (selectedThreadId !== null) {
      desiredThreadRef.current = selectedThreadId;
      handleRef.current?.subscribeThread(selectedThreadId);
    }
  }, [selectedThreadId]);

  const subscribeThread = useCallback((threadId: string | null) => {
    desiredThreadRef.current = threadId;
    handleRef.current?.subscribeThread(threadId);
  }, []);

  const unsubscribeThread = useCallback((threadId: string) => {
    if (desiredThreadRef.current === threadId) {
      desiredThreadRef.current = null;
    }
    handleRef.current?.unsubscribeThread(threadId);
  }, []);

  const subscriptionController = useMemo<ThreadSubscriptionController>(
    () => ({ subscribeThread, unsubscribeThread }),
    [subscribeThread, unsubscribeThread],
  );

  return useMemo(
    () => ({
      connectionState,
      offlineFallback,
      subscribeThread,
      unsubscribeThread,
      subscriptionController,
    }),
    [connectionState, offlineFallback, subscribeThread, unsubscribeThread, subscriptionController],
  );
}

export function useThreadSubscription(threadId: string | null): void {
  const controller = useContext(FactoryRealtimeContext);
  const client = useFactoryClient();
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!threadId) return;

    if (controller) {
      controller.subscribeThread(threadId);
      return () => {
        controller.unsubscribeThread(threadId);
      };
    }

    if (client.isExplicitDemoMode()) return;

    const handle = client.connectWebSocket({
      onFrame: (frame) => {
        if (frame.type === "thread_subscribed") {
          applyThreadSubscribedToCache(queryClient, frame);
        } else if (frame.type === "thread_update") {
          applyThreadUpdateToCache(queryClient, frame);
          if (!frame.appendedMessages && !frame.entry && !frame.liveState) {
            void queryClient.invalidateQueries({
              queryKey: factoryQueryKeys.threadTranscript("live", frame.threadId),
            });
          }
        }
      },
    });
    handle.subscribeThread(threadId);

    return () => {
      handle.unsubscribeThread(threadId);
      handle.close();
    };
  }, [threadId, controller, client, queryClient]);
}
