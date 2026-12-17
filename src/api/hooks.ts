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

export function useThreadTranscript(
  threadId: string | null,
): UseQueryResult<ThreadTranscript, Error> {
  const client = useFactoryClient();
  const source = useDataSource();
  return useQuery({
    queryKey: factoryQueryKeys.threadTranscript(source, threadId ?? ""),
    queryFn: () => client.getThreadTranscriptForSource(source, threadId!),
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
  for (const incoming of appended) {
    const existingIdx = indexById.get(incoming.id);
    if (existingIdx !== undefined) {
      next[existingIdx] = { ...next[existingIdx], ...incoming };
    } else {
      indexById.set(incoming.id, next.length);
      next.push(incoming);
    }
  }
  return next;
}

export function applyThreadUpdateToCache(
  queryClient: QueryClient,
  frame: WsThreadUpdateFrame,
): void {
  const appended = frame.appendedMessages ?? (frame.entry ? [frame.entry] : []);

  queryClient.setQueryData<ThreadTranscript | undefined>(
    factoryQueryKeys.threadTranscript("live", frame.threadId),
    (prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        status: frame.status ?? prev.status,
        live: frame.live !== undefined ? frame.live : prev.live,
        activeTool: frame.activeTool !== undefined ? frame.activeTool : frame.live === false ? undefined : prev.activeTool,
        inputTokens: frame.usage?.input ?? prev.inputTokens,
        outputTokens: frame.usage?.output ?? prev.outputTokens,
        totalTokens: frame.usage?.total ?? frame.totalTokens ?? prev.totalTokens,
        entries: mergeTranscriptEntries(prev.entries, appended),
      };
    },
  );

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

export interface FactoryRealtimeContextValue {
  connectionState: ConnectionState;
  offlineFallback: boolean;
  subscribeThread: (threadId: string | null) => void;
  unsubscribeThread: (threadId: string) => void;
}

const FactoryRealtimeContext = createContext<FactoryRealtimeContextValue | null>(null);

export function FactoryRealtimeProvider({
  value,
  children,
}: {
  value: FactoryRealtimeContextValue;
  children: ReactNode;
}) {
  return createElement(FactoryRealtimeContext.Provider, { value }, children);
}

export function useFactoryRealtime(
  selectedThreadId: string | null = null,
  onFrame?: (frame: WsFrame) => void,
): FactoryRealtimeContextValue {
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
  const selectedThreadRef = useRef<string | null>(selectedThreadId);
  selectedThreadRef.current = selectedThreadId;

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
        } else if (frame.type === "thread_update") {
          applyThreadUpdateToCache(queryClient, frame);
          if (!frame.appendedMessages && !frame.entry) {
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
    if (selectedThreadRef.current) {
      handle.subscribeThread(selectedThreadRef.current);
    }

    return () => {
      handleRef.current = null;
      handle.close();
    };
  }, [client, queryClient]);

  useEffect(() => {
    handleRef.current?.subscribeThread(selectedThreadId);
  }, [selectedThreadId]);

  const subscribeThread = useCallback((threadId: string | null) => {
    handleRef.current?.subscribeThread(threadId);
  }, []);

  const unsubscribeThread = useCallback((threadId: string) => {
    handleRef.current?.unsubscribeThread(threadId);
  }, []);

  return useMemo(
    () => ({ connectionState, offlineFallback, subscribeThread, unsubscribeThread }),
    [connectionState, offlineFallback, subscribeThread, unsubscribeThread],
  );
}

export function useThreadSubscription(threadId: string | null): void {
  const realtime = useContext(FactoryRealtimeContext);
  const client = useFactoryClient();
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!threadId) return;

    if (realtime) {
      realtime.subscribeThread(threadId);
      return () => {
        realtime.unsubscribeThread(threadId);
      };
    }

    if (client.isExplicitDemoMode()) return;

    const handle = client.connectWebSocket({
      onFrame: (frame) => {
        if (frame.type === "thread_update") {
          applyThreadUpdateToCache(queryClient, frame);
          if (!frame.appendedMessages && !frame.entry) {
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
  }, [threadId, realtime, client, queryClient]);
}
