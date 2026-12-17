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
  FactoryOperationName,
  OperationPayload,
  OperationResponse,
  TaskDetail,
  ThreadTranscript,
  WsFrame,
} from "./types";

export const factoryQueryKeys = {
  all: ["factory"] as const,
  bootstrap: () => [...factoryQueryKeys.all, "bootstrap"] as const,
  taskDetail: (taskKey: string) => [...factoryQueryKeys.all, "task", taskKey] as const,
  threadTranscript: (threadId: string) => [...factoryQueryKeys.all, "thread", threadId] as const,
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

export function useBootstrap(): UseQueryResult<BootstrapResponse, Error> {
  const client = useFactoryClient();
  return useQuery({
    queryKey: factoryQueryKeys.bootstrap(),
    queryFn: () => client.getBootstrap(),
    staleTime: 10_000,
  });
}

export function useTaskDetail(taskKey: string | null): UseQueryResult<TaskDetail, Error> {
  const client = useFactoryClient();
  return useQuery({
    queryKey: factoryQueryKeys.taskDetail(taskKey ?? ""),
    queryFn: () => client.getTaskDetail(taskKey!),
    enabled: Boolean(taskKey),
    staleTime: 5_000,
  });
}

export function useThreadTranscript(
  threadId: string | null,
): UseQueryResult<ThreadTranscript, Error> {
  const client = useFactoryClient();
  return useQuery({
    queryKey: factoryQueryKeys.threadTranscript(threadId ?? ""),
    queryFn: () => client.getThreadTranscript(threadId!),
    enabled: Boolean(threadId),
    staleTime: 3_000,
  });
}

export interface OperationVariables {
  name: FactoryOperationName;
  payload: OperationPayload;
}

export function useOperationMutation(): UseMutationResult<
  OperationResponse,
  Error,
  OperationVariables
> {
  const client = useFactoryClient();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ name, payload }) => client.runOperation(name, payload),
    onSuccess: (result, variables) => {
      void queryClient.invalidateQueries({ queryKey: factoryQueryKeys.bootstrap() });

      const payloadRecord = variables.payload as Record<string, unknown>;
      const taskKey =
        result.taskKey ??
        (typeof payloadRecord.taskKey === "string" ? payloadRecord.taskKey : undefined) ??
        (typeof payloadRecord.key === "string" ? payloadRecord.key : undefined);
      if (taskKey) {
        void queryClient.invalidateQueries({ queryKey: factoryQueryKeys.taskDetail(taskKey) });
      }

      const threadId =
        result.threadId ??
        (typeof payloadRecord.threadId === "string" ? payloadRecord.threadId : undefined);
      if (threadId) {
        void queryClient.invalidateQueries({
          queryKey: factoryQueryKeys.threadTranscript(threadId),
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
        if (frame.type === "event") {
          void queryClient.invalidateQueries({ queryKey: factoryQueryKeys.bootstrap() });
          if (frame.event.taskKey) {
            void queryClient.invalidateQueries({
              queryKey: factoryQueryKeys.taskDetail(frame.event.taskKey),
            });
          }
          if (frame.event.threadId) {
            void queryClient.invalidateQueries({
              queryKey: factoryQueryKeys.threadTranscript(frame.event.threadId),
            });
          }
        } else if (frame.type === "thread_update") {
          void queryClient.invalidateQueries({
            queryKey: factoryQueryKeys.threadTranscript(frame.threadId),
          });
          void queryClient.invalidateQueries({ queryKey: factoryQueryKeys.bootstrap() });
          if (frame.taskKey) {
            void queryClient.invalidateQueries({
              queryKey: factoryQueryKeys.taskDetail(frame.taskKey),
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
