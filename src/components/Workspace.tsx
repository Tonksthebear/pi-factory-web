import {
  IconCheck,
  IconCommand,
  IconMoon,
  IconPlus,
  IconSun,
} from "@tabler/icons-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Panel, PanelGroup, PanelResizeHandle } from "react-resizable-panels";
import { toast } from "sonner";
import {
  disableNotifications,
  enableNotifications,
  FACTORY_NAVIGATE_EVENT,
  FactoryRealtimeProvider,
  getNotificationStatus,
  isIosNonStandalone,
  isPersonHeldCard,
  maybeNotifyWsEvent,
  parseNotificationNavigation,
  sendTestNotification,
  useBootstrap,
  useFactoryRealtime,
  useOperationMutation,
  type CardItem,
  type ConnectionState,
  type DataSource,
  type FactoryNavigateMessage,
  type NotificationStatus,
  type SwapThreadPayload,
  type ThreadSummary,
  type WsFrame,
} from "../api";
import { useIsDesktop } from "../lib/media";
import { useTheme } from "../lib/theme";
import { AgentsTab } from "./AgentsTab";
import { CommandPalette } from "./CommandPalette";
import { CreateItemDialog } from "./CreateItemDialog";
import { MobileNav, type MobileTab } from "./MobileNav";
import { NotificationsMenu } from "./NotificationsMenu";
import { Sidebar } from "./Sidebar";
import { isRunningTask, type WorkFilter } from "./statusHelpers";
import { TaskDashboard } from "./TaskDashboard";
import {
  buildComposerPayload,
  ThreadConsole,
  type ComposerRoute,
} from "./ThreadConsole";
import { TodayTab } from "./TodayTab";
import { Badge } from "./ui/Badge";
import { Button } from "./ui/Button";
import { TabsList, TabsPanel, TabsRoot, TabsTab } from "./ui/Tabs";
import { WorkTab } from "./WorkTab";

type CenterTab = "today" | "work" | "agents";

function connectionBadge(
  state: ConnectionState,
  offlineFallback: boolean,
): { label: string; variant: "success" | "warning" | "muted" | "accent" } {
  if (state === "demo") {
    return { label: "Demo mode", variant: "accent" };
  }
  if (offlineFallback) {
    return { label: "Offline · demo", variant: "warning" };
  }
  if (state === "connected") {
    return { label: "Live", variant: "success" };
  }
  if (state === "reconnecting") {
    return { label: "Reconnecting", variant: "warning" };
  }
  if (state === "connecting") {
    return { label: "Connecting", variant: "muted" };
  }
  return { label: "Offline", variant: "warning" };
}

export function Workspace() {
  const isDesktop = useIsDesktop();
  const { theme, toggleTheme } = useTheme();
  const { data, isLoading, isError, error } = useBootstrap();
  const opMutation = useOperationMutation();

  const initialNav = useMemo(
    () =>
      parseNotificationNavigation({
        url: typeof window !== "undefined" ? window.location.href : undefined,
      }),
    [],
  );

  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);
  const [centerTab, setCenterTab] = useState<CenterTab>("today");
  const [mobileTab, setMobileTab] = useState<MobileTab>(() =>
    initialNav.taskKey ? "work" : "today",
  );
  const [workFilter, setWorkFilter] = useState<WorkFilter>("active");
  const [selectedTaskKey, setSelectedTaskKey] = useState<string | null>(
    () => initialNav.taskKey ?? null,
  );
  const [highlightedCardId, setHighlightedCardId] = useState<string | null>(
    () => initialNav.cardId ?? null,
  );
  const [pendingCardNavId, setPendingCardNavId] = useState<string | null>(
    () => initialNav.cardId ?? null,
  );
  const [selectedThreadId, setSelectedThreadId] = useState<string | null>(null);
  const [selectedThreadFallback, setSelectedThreadFallback] = useState<ThreadSummary | null>(null);
  const [threadFocusRequestKey, setThreadFocusRequestKey] = useState(0);
  const [consoleZoomed, setConsoleZoomed] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [createDialogOpen, setCreateDialogOpen] = useState(false);
  const [busyCardIds, setBusyCardIds] = useState<Record<string, boolean>>({});
  const busyCardIdsRef = useRef<Record<string, boolean>>({});

  const [notificationStatus, setNotificationStatus] = useState<NotificationStatus>(() => ({
    mode:
      typeof Notification !== "undefined" && Notification.permission === "denied"
        ? "blocked"
        : "off",
    permission: typeof Notification !== "undefined" ? Notification.permission : "unsupported",
    isIosNonStandalone: isIosNonStandalone(),
    pushSupported:
      !isIosNonStandalone() &&
      typeof navigator !== "undefined" &&
      "serviceWorker" in navigator &&
      typeof window !== "undefined" &&
      "PushManager" in window,
    localSupported: typeof Notification !== "undefined",
  }));
  const notificationStatusRef = useRef<NotificationStatus>(notificationStatus);
  notificationStatusRef.current = notificationStatus;

  useEffect(() => {
    let active = true;
    void getNotificationStatus().then((next) => {
      if (active) {
        notificationStatusRef.current = next;
        setNotificationStatus(next);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const handleEnableNotifications = useCallback(async () => {
    const next = await enableNotifications();
    notificationStatusRef.current = next;
    setNotificationStatus(next);
    return next;
  }, []);

  const handleDisableNotifications = useCallback(async () => {
    const next = await disableNotifications();
    notificationStatusRef.current = next;
    setNotificationStatus(next);
    return next;
  }, []);

  const handleSendTestNotification = useCallback(async () => {
    await sendTestNotification(notificationStatusRef.current);
  }, []);

  const handleWsFrame = useCallback((frame: WsFrame) => {
    if (frame.type !== "event") return;
    void maybeNotifyWsEvent(frame, notificationStatusRef.current);
    const description = frame.event.body ?? frame.event.summary;
    const kind = frame.event.kind;
    if (kind === "merged" || kind === "task_merged") {
      toast.success(frame.event.title ?? "Task merged", {
        description,
      });
    } else if (kind === "tell-person" || kind === "delegate_note") {
      toast(frame.event.title ?? "Note from delegate", {
        description,
      });
    }
  }, []);

  const realtime = useFactoryRealtime(null, handleWsFrame);
  const { connectionState, offlineFallback, subscriptionController } = realtime;

  const dataSource = data?.source;
  const projects = data?.projects ?? [];
  const allTasks = data?.tasks ?? [];
  const allCards = data?.openCards ?? [];
  const allNotes = data?.delegateNotes ?? [];
  const allThreads = data?.threads ?? [];
  const pipelines = data?.pipelines ?? [];

  const seenCardsRef = useRef<{ source: string; ids: Set<string> } | null>(null);
  useEffect(() => {
    if (!data) return;
    const personCards = data.openCards.filter(isPersonHeldCard);
    const currentIds = new Set(personCards.map((c) => c.id));
    if (!seenCardsRef.current || seenCardsRef.current.source !== data.source) {
      seenCardsRef.current = { source: data.source, ids: currentIds };
      return;
    }
    for (const card of personCards) {
      if (!seenCardsRef.current.ids.has(card.id)) {
        toast.info("New card needs you", {
          description: card.title,
        });
      }
    }
    seenCardsRef.current = { source: data.source, ids: currentIds };
  }, [data]);

  const filteredTasks = useMemo(
    () => (selectedProjectId ? allTasks.filter((t) => t.projectId === selectedProjectId) : allTasks),
    [allTasks, selectedProjectId],
  );

  const filteredCards = useMemo(
    () =>
      allCards.filter(
        (c) => isPersonHeldCard(c) && (!selectedProjectId || c.projectId === selectedProjectId),
      ),
    [allCards, selectedProjectId],
  );

  const filteredNotes = useMemo(
    () => (selectedProjectId ? allNotes.filter((n) => n.projectId === selectedProjectId) : allNotes),
    [allNotes, selectedProjectId],
  );

  const filteredThreads = useMemo(
    () =>
      selectedProjectId ? allThreads.filter((th) => th.projectId === selectedProjectId) : allThreads,
    [allThreads, selectedProjectId],
  );

  const runningCount = useMemo(
    () => filteredTasks.filter(isRunningTask).length,
    [filteredTasks],
  );

  const selectedThread = useMemo(() => {
    if (!selectedThreadId) return null;
    const live = allThreads.find((th) => th.id === selectedThreadId) ?? null;
    const fallback =
      selectedThreadFallback?.id === selectedThreadId ? selectedThreadFallback : null;
    if (live && fallback) {
      const retired = Boolean(live.retired || fallback.retired) || undefined;
      return {
        ...fallback,
        ...live,
        status: retired ? "completed" : live.status,
        retired,
        taskKey: live.taskKey ?? fallback.taskKey,
        role: live.role || fallback.role,
      };
    }
    return live ?? fallback;
  }, [allThreads, selectedThreadId, selectedThreadFallback]);

  const selectedThreadTask = useMemo(
    () =>
      selectedThread?.taskKey
        ? (allTasks.find((t) => t.key === selectedThread.taskKey) ?? null)
        : null,
    [allTasks, selectedThread],
  );

  useEffect(() => {
    if (!selectedThreadId) {
      setConsoleZoomed(false);
    }
  }, [selectedThreadId]);

  const goals = useMemo(() => allTasks.filter((t) => t.kind === "goal"), [allTasks]);

  const handleSelectTask = useCallback(
    (taskKey: string) => {
      setSelectedTaskKey(taskKey);
      if (!isDesktop && (mobileTab === "projects" || mobileTab === "threads")) {
        setMobileTab("work");
      }
    },
    [isDesktop, mobileTab],
  );

  const handleNavigateNotification = useCallback(
    (input: { taskKey?: string; cardId?: string; url?: string }) => {
      const target = parseNotificationNavigation(input);
      if (target.taskKey) {
        setSelectedProjectId(null);
        setSelectedTaskKey(target.taskKey);
        if (!isDesktop) {
          setMobileTab("work");
        }
      }
      if (target.cardId) {
        setHighlightedCardId(target.cardId);
        const matchedCard = allCards.find((card) => card.id === target.cardId);
        if (matchedCard) {
          if (!target.taskKey && matchedCard.taskKey) {
            setSelectedProjectId(null);
            setSelectedTaskKey(matchedCard.taskKey);
            if (!isDesktop) {
              setMobileTab("work");
            }
          } else if (!target.taskKey) {
            setSelectedTaskKey(null);
            setCenterTab("today");
            if (!isDesktop) {
              setMobileTab("today");
            }
          }
          if (matchedCard.threadId && (isDesktop || (!target.taskKey && !matchedCard.taskKey))) {
            setSelectedThreadId(matchedCard.threadId);
            setSelectedThreadFallback(null);
            setThreadFocusRequestKey((prev) => prev + 1);
          }
          setPendingCardNavId(null);
        } else {
          setPendingCardNavId(target.cardId);
        }
      }
    },
    [allCards, isDesktop],
  );

  useEffect(() => {
    if (!pendingCardNavId || allCards.length === 0) return;
    const matchedCard = allCards.find((card) => card.id === pendingCardNavId);
    if (!matchedCard) return;
    if (!selectedTaskKey && matchedCard.taskKey) {
      setSelectedProjectId(null);
      setSelectedTaskKey(matchedCard.taskKey);
      if (!isDesktop) {
        setMobileTab("work");
      }
    }
    if (matchedCard.threadId && isDesktop) {
      setSelectedThreadId(matchedCard.threadId);
      setSelectedThreadFallback(null);
      setThreadFocusRequestKey((prev) => prev + 1);
    }
    setPendingCardNavId(null);
  }, [pendingCardNavId, allCards, selectedTaskKey, isDesktop]);

  useEffect(() => {
    const onSwMessage = (event: MessageEvent) => {
      const data = event.data as Partial<FactoryNavigateMessage> | null;
      if (!data || data.type !== FACTORY_NAVIGATE_EVENT) return;
      handleNavigateNotification(data);
    };

    const onCustomNavigate = (event: Event) => {
      const custom = event as CustomEvent<Partial<FactoryNavigateMessage>>;
      if (!custom.detail || custom.detail.type !== FACTORY_NAVIGATE_EVENT) return;
      handleNavigateNotification(custom.detail);
    };

    const sw = typeof navigator !== "undefined" ? navigator.serviceWorker : undefined;
    sw?.addEventListener?.("message", onSwMessage);
    window.addEventListener(FACTORY_NAVIGATE_EVENT, onCustomNavigate);
    return () => {
      sw?.removeEventListener?.("message", onSwMessage);
      window.removeEventListener(FACTORY_NAVIGATE_EVENT, onCustomNavigate);
    };
  }, [handleNavigateNotification]);

  const handleOpenThread = useCallback(
    (threadId: string, fallbackThread?: ThreadSummary) => {
      setSelectedThreadId(threadId);
      setSelectedThreadFallback(fallbackThread ?? null);
      setThreadFocusRequestKey((prev) => prev + 1);
      if (!isDesktop) {
        setMobileTab("threads");
      }
    },
    [isDesktop],
  );

  const handleGoHome = useCallback(() => {
    setSelectedProjectId(null);
    setSelectedTaskKey(null);
    setCenterTab("today");
    if (!isDesktop) {
      setMobileTab("today");
    }
  }, [isDesktop]);

  const handleSelectProject = useCallback(
    (projectId: string | null) => {
      setSelectedProjectId(projectId);
      setSelectedTaskKey(null);
      if (!isDesktop && mobileTab === "projects") {
        setMobileTab("today");
      }
    },
    [isDesktop, mobileTab],
  );

  const handleDecideCard = useCallback(
    async (card: CardItem, optionId: string, note?: string): Promise<boolean> => {
      if (busyCardIdsRef.current[card.id]) {
        return false;
      }
      busyCardIdsRef.current = { ...busyCardIdsRef.current, [card.id]: true };
      setBusyCardIds((prev) => ({ ...prev, [card.id]: true }));
      try {
        const res = await opMutation.mutateAsync({
          name: "decide",
          payload: note ? { cardId: card.id, optionId, note } : { cardId: card.id, optionId },
          source: dataSource,
        });
        toast.success(res.message ?? "Decision recorded");
        return true;
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Failed to record decision");
        return false;
      } finally {
        const nextRef = { ...busyCardIdsRef.current };
        delete nextRef[card.id];
        busyCardIdsRef.current = nextRef;
        setBusyCardIds((prev) => {
          if (!prev[card.id]) return prev;
          const next = { ...prev };
          delete next[card.id];
          return next;
        });
      }
    },
    [dataSource, opMutation],
  );

  const handleTogglePause = useCallback(
    async (taskKey: string, paused: boolean) => {
      try {
        const op = paused ? "resume" : "pause";
        await opMutation.mutateAsync({ name: op, payload: { taskKey }, source: dataSource });
        toast.success(paused ? `Resumed ${taskKey}` : `Paused ${taskKey}`);
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Action failed");
      }
    },
    [dataSource, opMutation],
  );

  const handleSendMessage = useCallback(
    async (
      route: ComposerRoute,
      thread: ThreadSummary,
      text: string,
      boundSource?: DataSource,
    ) => {
      try {
        await opMutation.mutateAsync({
          name: route,
          payload: buildComposerPayload(route, thread, text),
          source: boundSource ?? dataSource,
        });
        toast.success("Message sent");
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Failed to send message");
        throw err;
      }
    },
    [dataSource, opMutation],
  );

  const handleSwapModel = useCallback(
    async (payload: SwapThreadPayload, boundSource?: DataSource) => {
      try {
        await opMutation.mutateAsync({
          name: "swap-thread",
          payload,
          source: boundSource ?? dataSource,
        });
        toast.success(`Swapped model to ${payload.model}`);
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Failed to swap model");
        throw err;
      }
    },
    [dataSource, opMutation],
  );

  const handleCreateTask = useCallback(
    async (input: {
      projectId: string;
      title: string;
      brief: string;
      proof?: string[];
      pipeline?: string;
      parentKey?: string;
      start?: boolean;
      source?: DataSource;
    }) => {
      const { source: boundSource, ...payload } = input;
      try {
        const res = await opMutation.mutateAsync({
          name: "create-task",
          payload,
          source: boundSource ?? dataSource,
        });
        toast.success(res.taskKey ? `Created task ${res.taskKey}` : "Task created");
        if (res.taskKey) {
          setSelectedTaskKey(res.taskKey);
        }
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Failed to create task");
        throw err;
      }
    },
    [dataSource, opMutation],
  );

  const handleCreateTicket = useCallback(
    async (input: { projectId: string; title?: string; request: string; source?: DataSource }) => {
      const { source: boundSource, ...payload } = input;
      try {
        const res = await opMutation.mutateAsync({
          name: "create-ticket",
          payload,
          source: boundSource ?? dataSource,
        });
        toast.success(res.taskKey ? `Created task ${res.taskKey}` : "Task created");
        if (res.taskKey) {
          setSelectedTaskKey(res.taskKey);
        }
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Failed to create task");
        throw err;
      }
    },
    [dataSource, opMutation],
  );

  const heroHeading =
    filteredCards.length === 0
      ? "Nothing needs you"
      : filteredCards.length === 1
        ? "1 card needs you"
        : `${filteredCards.length} cards need you`;

  const conn = connectionBadge(connectionState, offlineFallback);

  const heroHeader = (
    <header className="border-b border-[var(--border)] bg-[var(--surface)] px-4 py-3.5 sm:px-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="flex items-center gap-2 text-lg font-semibold tracking-tight text-[var(--text)]">
              {filteredCards.length === 0 && (
                <span
                  className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-[var(--success-soft)] text-[var(--success)]"
                  aria-hidden="true"
                >
                  <IconCheck size={13} />
                </span>
              )}
              <span className={filteredCards.length === 0 ? "text-[var(--success)]" : undefined}>
                {heroHeading}
              </span>
            </h1>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--surface-muted)] px-2.5 py-0.5 text-xs font-medium text-[var(--text-muted)]">
              <span
                className={
                  runningCount > 0
                    ? "text-[var(--success)] animate-pulse"
                    : "text-[var(--text-subtle)]"
                }
                aria-hidden="true"
              >
                ●
              </span>
              <span>{runningCount} running</span>
            </span>
            <Badge variant={conn.variant}>{conn.label}</Badge>
          </div>
          {selectedProjectId && (
            <p className="mt-1 text-xs text-[var(--text-muted)]">
              Filtered to{" "}
              <span className="font-medium text-[var(--text)]">
                {projects.find((p) => p.id === selectedProjectId)?.name}
              </span>
              {" · "}
              <button
                type="button"
                onClick={() => setSelectedProjectId(null)}
                className="underline hover:text-[var(--text)] cursor-pointer"
              >
                Show all
              </button>
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <Button variant="primary" size="sm" onClick={() => setCreateDialogOpen(true)}>
            <IconPlus size={14} />
            New task
          </Button>
          <Button
            variant="outline"
            size="sm"
            aria-label="Open command palette"
            onClick={() => setPaletteOpen(true)}
          >
            <IconCommand size={14} />
            <span className="hidden sm:inline">Cmd+K</span>
          </Button>
          <NotificationsMenu
            status={notificationStatus}
            onEnable={handleEnableNotifications}
            onDisable={handleDisableNotifications}
            onSendTest={handleSendTestNotification}
          />
          <Button
            variant="ghost"
            size="icon"
            aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} theme`}
            onClick={toggleTheme}
          >
            {theme === "dark" ? <IconSun size={16} /> : <IconMoon size={16} />}
          </Button>
        </div>
      </div>
    </header>
  );

  if (isLoading) {
    return (
      <div className="flex h-full items-center justify-center bg-[var(--bg)] text-sm text-[var(--text-muted)]">
        Loading Factory workspace...
      </div>
    );
  }

  if (isError) {
    return (
      <div className="flex h-full items-center justify-center bg-[var(--bg)] p-6">
        <div className="max-w-md rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 text-center">
          <h1 className="text-base font-semibold text-[var(--text)]">Unable to reach pi-factoryd</h1>
          <p className="mt-1.5 text-xs text-[var(--text-muted)]">{error.message}</p>
        </div>
      </div>
    );
  }

  const centerBody = selectedTaskKey ? (
    <div className="flex-1 overflow-y-auto px-4 py-4 sm:px-5">
      <TaskDashboard
        taskKey={selectedTaskKey}
        projects={projects}
        allTasks={allTasks}
        allThreads={allThreads}
        selectedThreadId={selectedThreadId}
        highlightedCardId={highlightedCardId}
        busyCardIds={busyCardIds}
        onGoHome={handleGoHome}
        onSelectProject={(projectId) => handleSelectProject(projectId)}
        onBack={() => setSelectedTaskKey(null)}
        onSelectTask={handleSelectTask}
        onOpenThread={handleOpenThread}
        onDecideCard={handleDecideCard}
        onTogglePause={handleTogglePause}
      />
    </div>
  ) : (
    <TabsRoot
      value={centerTab}
      onValueChange={(value) => setCenterTab(value as CenterTab)}
      className="flex-1 overflow-hidden"
    >
      <div className="border-b border-[var(--border)] bg-[var(--surface)]/60 px-4 py-2 sm:px-5">
        <TabsList aria-label="Workspace views">
          <TabsTab value="today">
            Today
            {filteredCards.length > 0 && <Badge variant="warning">{filteredCards.length}</Badge>}
          </TabsTab>
          <TabsTab value="work">
            Work
            <span className="text-[11px] opacity-70">{filteredTasks.length}</span>
          </TabsTab>
          <TabsTab value="agents">
            Agents
            <span className="text-[11px] opacity-70">{filteredThreads.length}</span>
          </TabsTab>
        </TabsList>
      </div>

      <div className="flex-1 overflow-y-auto px-4 py-4 sm:px-5">
        <TabsPanel value="today">
          <TodayTab
            cards={filteredCards}
            delegateNotes={filteredNotes}
            tasks={filteredTasks}
            projects={projects}
            busyCardIds={busyCardIds}
            highlightedCardId={highlightedCardId}
            onDecideCard={handleDecideCard}
            onOpenThread={handleOpenThread}
            onOpenTask={handleSelectTask}
          />
        </TabsPanel>

        <TabsPanel value="work">
          <WorkTab
            tasks={filteredTasks}
            projects={projects}
            filter={workFilter}
            onFilterChange={setWorkFilter}
            onSelectTask={handleSelectTask}
          />
        </TabsPanel>

        <TabsPanel value="agents">
          <AgentsTab
            threads={filteredThreads}
            projects={projects}
            selectedThreadId={selectedThreadId}
            onSelectThread={handleOpenThread}
            onOpenTask={handleSelectTask}
          />
        </TabsPanel>
      </div>
    </TabsRoot>
  );

  return (
    <FactoryRealtimeProvider value={subscriptionController}>
    <div className="h-full w-full overflow-hidden bg-[var(--bg)] text-[var(--text)]">
      {isDesktop ? (
        <PanelGroup direction="horizontal" autoSaveId="pi-factory-3pane" className="h-full">
          <Panel defaultSize={22} minSize={15} maxSize={35} className="min-w-0">
            <Sidebar
              projects={projects}
              tasks={allTasks}
              openCards={allCards}
              selectedProjectId={selectedProjectId}
              selectedTaskKey={selectedTaskKey}
              onGoHome={handleGoHome}
              onSelectProject={handleSelectProject}
              onSelectTask={handleSelectTask}
            />
          </Panel>

          <PanelResizeHandle
            aria-label="Resize projects sidebar"
            className="w-1 bg-[var(--border)] cursor-col-resize"
          />

          <Panel defaultSize={50} minSize={30} className="min-w-0">
            <main className="flex h-full flex-col overflow-hidden bg-[var(--bg)]">
              {heroHeader}
              {centerBody}
            </main>
          </Panel>

          <PanelResizeHandle
            aria-label="Resize thread console"
            className="w-1 bg-[var(--border)] cursor-col-resize"
          />

          <Panel defaultSize={28} minSize={18} maxSize={45} className="min-w-0">
            <ThreadConsole
              thread={selectedThread}
              task={selectedThreadTask}
              openCards={allCards}
              busyCardIds={busyCardIds}
              source={dataSource}
              zoomed={consoleZoomed}
              focusRequestKey={threadFocusRequestKey}
              onToggleZoom={() => setConsoleZoomed((prev) => !prev)}
              onClose={
                selectedThread
                  ? () => {
                      setConsoleZoomed(false);
                      setSelectedThreadId(null);
                      setSelectedThreadFallback(null);
                    }
                  : undefined
              }
              onOpenTask={handleSelectTask}
              onSendMessage={handleSendMessage}
              onDecideCard={handleDecideCard}
              onTogglePause={handleTogglePause}
              onSwapModel={handleSwapModel}
            />
          </Panel>
        </PanelGroup>
      ) : (
        <div className="flex h-full flex-col overflow-hidden">
          {mobileTab !== "projects" && !(mobileTab === "threads" && selectedThread) && heroHeader}

          <main className="flex-1 overflow-y-auto">
            {selectedTaskKey && (mobileTab === "today" || mobileTab === "work") ? (
              <div className="p-4">
                <TaskDashboard
                  taskKey={selectedTaskKey}
                  projects={projects}
                  allTasks={allTasks}
                  allThreads={allThreads}
                  selectedThreadId={selectedThreadId}
                  highlightedCardId={highlightedCardId}
                  busyCardIds={busyCardIds}
                  onGoHome={handleGoHome}
                  onSelectProject={(projectId) => handleSelectProject(projectId)}
                  onBack={() => setSelectedTaskKey(null)}
                  onSelectTask={handleSelectTask}
                  onOpenThread={handleOpenThread}
                  onDecideCard={handleDecideCard}
                  onTogglePause={handleTogglePause}
                />
              </div>
            ) : mobileTab === "today" ? (
              <div className="p-4">
                <TodayTab
                  cards={filteredCards}
                  delegateNotes={filteredNotes}
                  tasks={filteredTasks}
                  projects={projects}
                  busyCardIds={busyCardIds}
                  highlightedCardId={highlightedCardId}
                  onDecideCard={handleDecideCard}
                  onOpenThread={handleOpenThread}
                  onOpenTask={handleSelectTask}
                />
              </div>
            ) : mobileTab === "work" ? (
              <div className="p-4">
                <WorkTab
                  tasks={filteredTasks}
                  projects={projects}
                  filter={workFilter}
                  onFilterChange={setWorkFilter}
                  onSelectTask={handleSelectTask}
                />
              </div>
            ) : mobileTab === "threads" ? (
              selectedThread ? (
                <ThreadConsole
                  thread={selectedThread}
                  task={selectedThreadTask}
                  openCards={allCards}
                  busyCardIds={busyCardIds}
                  source={dataSource}
                  showBackButton
                  zoomed={consoleZoomed}
                  focusRequestKey={threadFocusRequestKey}
                  onToggleZoom={() => setConsoleZoomed((prev) => !prev)}
                  onClose={() => {
                    setConsoleZoomed(false);
                    setSelectedThreadId(null);
                    setSelectedThreadFallback(null);
                  }}
                  onOpenTask={handleSelectTask}
                  onSendMessage={handleSendMessage}
                  onDecideCard={handleDecideCard}
                  onTogglePause={handleTogglePause}
                  onSwapModel={handleSwapModel}
                />
              ) : (
                <div className="p-4">
                  <AgentsTab
                    threads={filteredThreads}
                    projects={projects}
                    selectedThreadId={selectedThreadId}
                    onSelectThread={handleOpenThread}
                    onOpenTask={handleSelectTask}
                  />
                </div>
              )
            ) : (
              <Sidebar
                projects={projects}
                tasks={allTasks}
                openCards={allCards}
                selectedProjectId={selectedProjectId}
                selectedTaskKey={selectedTaskKey}
                onGoHome={handleGoHome}
                onSelectProject={handleSelectProject}
                onSelectTask={handleSelectTask}
              />
            )}
          </main>

          <MobileNav
            activeTab={mobileTab}
            openCardCount={filteredCards.length}
            onChange={(tab) => {
              setMobileTab(tab);
              setSelectedTaskKey(null);
            }}
          />
        </div>
      )}

      <CommandPalette
        open={paletteOpen}
        onOpenChange={setPaletteOpen}
        projects={projects}
        tasks={allTasks}
        threads={allThreads}
        onSelectProject={handleSelectProject}
        onSelectTask={handleSelectTask}
        onSelectThread={handleOpenThread}
        onNewTask={() => setCreateDialogOpen(true)}
      />

      <CreateItemDialog
        open={createDialogOpen}
        source={dataSource}
        projects={projects}
        pipelines={pipelines}
        goals={goals}
        defaultProjectId={selectedProjectId}
        submitting={opMutation.isPending}
        onClose={() => setCreateDialogOpen(false)}
        onCreateTask={handleCreateTask}
        onCreateTicket={handleCreateTicket}
      />
    </div>
    </FactoryRealtimeProvider>
  );
}
