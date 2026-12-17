import {
  useMutation,
  useQuery,
  useQueryClient,
  type UseMutationResult,
  type UseQueryResult,
} from "@tanstack/react-query";
import {
  createContext,
  createElement,
  useContext,
  useEffect,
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
  WsFrame,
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

export function useFactoryRealtime(
  selectedThreadId: string | null = null,
  onFrame?: (frame: WsFrame) => void,
): { connectionState: ConnectionState; offlineFallback: boolean } {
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
          void queryClient.invalidateQueries({
            queryKey: factoryQueryKeys.threadTranscript("live", frame.threadId),
          });
          void queryClient.invalidateQueries({ queryKey: factoryQueryKeys.bootstrap("live") });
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

  return { connectionState, offlineFallback };
}
