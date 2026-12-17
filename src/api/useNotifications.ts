import { useCallback, useEffect, useRef, useState } from "react";
import { useFactoryClient } from "./hooks";
import {
  disableNotifications,
  enableNotifications,
  FACTORY_NAVIGATE_EVENT,
  getNotificationStatus,
  isIosNonStandalone,
  maybeNotifyWsEvent,
  sendTestNotification,
  type FactoryNavigateMessage,
  type NotificationStatus,
} from "./push";
import { isPersonHeldCard, type CardItem, type WsEventFrame } from "./types";

function matchCardFromList(cards: CardItem[], event: WsEventFrame["event"]): CardItem | null {
  if (event.cardId) {
    return cards.find((card) => card.id === event.cardId) ?? null;
  }

  const candidates = cards.filter(
    (card) => isPersonHeldCard(card) && (!event.taskKey || card.taskKey === event.taskKey),
  );
  if (candidates.length === 0) {
    return null;
  }

  const hint = (event.body ?? event.summary ?? "").trim().toLowerCase();
  if (hint) {
    const exactMatch = candidates.find(
      (card) =>
        card.title.trim().toLowerCase() === hint ||
        card.question.trim().toLowerCase() === hint ||
        card.summary.trim().toLowerCase() === hint ||
        hint.includes(card.title.trim().toLowerCase()),
    );
    if (exactMatch) {
      return exactMatch;
    }
  }

  return [...candidates].sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0] ?? null;
}

export interface UseNotificationsOptions {
  onNavigate: (input: { taskKey?: string; cardId?: string; url?: string }) => void;
}

export interface UseNotificationsResult {
  status: NotificationStatus;
  enable: () => Promise<NotificationStatus>;
  disable: () => Promise<NotificationStatus>;
  sendTest: () => Promise<void>;
  notifyWsEvent: (frame: WsEventFrame) => void;
}

export function useNotifications({
  onNavigate,
}: UseNotificationsOptions): UseNotificationsResult {
  const client = useFactoryClient();
  const onNavigateRef = useRef(onNavigate);
  onNavigateRef.current = onNavigate;

  const [status, setStatus] = useState<NotificationStatus>(() => ({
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
  const statusRef = useRef<NotificationStatus>(status);
  statusRef.current = status;

  useEffect(() => {
    let active = true;
    void getNotificationStatus().then((next) => {
      if (active) {
        statusRef.current = next;
        setStatus(next);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const onSwMessage = (event: MessageEvent) => {
      const data = event.data as Partial<FactoryNavigateMessage> | null;
      if (!data || data.type !== FACTORY_NAVIGATE_EVENT) return;
      onNavigateRef.current(data);
    };

    const onCustomNavigate = (event: Event) => {
      const custom = event as CustomEvent<Partial<FactoryNavigateMessage>>;
      if (!custom.detail || custom.detail.type !== FACTORY_NAVIGATE_EVENT) return;
      onNavigateRef.current(custom.detail);
    };

    const sw = typeof navigator !== "undefined" ? navigator.serviceWorker : undefined;
    sw?.addEventListener?.("message", onSwMessage);
    window.addEventListener(FACTORY_NAVIGATE_EVENT, onCustomNavigate);
    return () => {
      sw?.removeEventListener?.("message", onSwMessage);
      window.removeEventListener(FACTORY_NAVIGATE_EVENT, onCustomNavigate);
    };
  }, []);

  const enable = useCallback(async () => {
    const next = await enableNotifications();
    statusRef.current = next;
    setStatus(next);
    return next;
  }, []);

  const disable = useCallback(async () => {
    const next = await disableNotifications();
    statusRef.current = next;
    setStatus(next);
    return next;
  }, []);

  const sendTest = useCallback(async () => {
    await sendTestNotification(statusRef.current);
  }, []);

  const resolveCard = useCallback(
    async (event: WsEventFrame["event"]): Promise<CardItem | null> => {
      const source = client.getDataSource();
      if (event.taskKey) {
        try {
          const detail = await client.getTaskDetailForSource(source, event.taskKey);
          const matched = matchCardFromList(detail.openCards, event);
          if (matched) return matched;
        } catch {
          // Fall back to bootstrap lookup
        }
      }
      try {
        const bootstrap = await client.getBootstrapForSource(source);
        return matchCardFromList(bootstrap.openCards, event);
      } catch {
        return null;
      }
    },
    [client],
  );

  const notifyWsEvent = useCallback(
    (frame: WsEventFrame) => {
      void maybeNotifyWsEvent(frame, statusRef.current, { resolveCard }).catch(() => undefined);
    },
    [resolveCard],
  );

  return {
    status,
    enable,
    disable,
    sendTest,
    notifyWsEvent,
  };
}
