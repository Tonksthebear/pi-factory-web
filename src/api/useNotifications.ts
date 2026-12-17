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
import type { CardItem, WsEventFrame } from "./types";

/**
 * Resolves a WebSocket card event against ALL open cards (human and agent alike)
 * before any holder check. Returns null when no card matches or when multiple
 * cards are equally plausible so an agent card can never be misattributed to an
 * existing human-held card.
 */
export function matchCardFromList(
  cards: CardItem[],
  event: WsEventFrame["event"],
): CardItem | null {
  if (event.cardId) {
    return cards.find((card) => card.id === event.cardId) ?? null;
  }

  const scoped = event.taskKey
    ? cards.filter((card) => card.taskKey === event.taskKey)
    : cards;
  if (scoped.length === 0) {
    return null;
  }

  const hint = (event.body ?? event.summary ?? "").trim().toLowerCase();
  if (hint) {
    const matches = scoped.filter((card) => {
      const title = card.title.trim().toLowerCase();
      const question = card.question.trim().toLowerCase();
      const summary = card.summary.trim().toLowerCase();
      return (
        title === hint ||
        question === hint ||
        summary === hint ||
        (title.length > 0 && hint.includes(title))
      );
    });
    if (matches.length === 1) {
      return matches[0]!;
    }
    if (matches.length > 1) {
      return null;
    }
  }

  return scoped.length === 1 ? scoped[0]! : null;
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

  const refreshStatus = useCallback(async () => {
    const next = await getNotificationStatus();
    statusRef.current = next;
    setStatus(next);
    return next;
  }, []);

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
    try {
      const next = await enableNotifications();
      statusRef.current = next;
      setStatus(next);
      return next;
    } catch (err) {
      await refreshStatus().catch(() => undefined);
      throw err;
    }
  }, [refreshStatus]);

  const disable = useCallback(async () => {
    try {
      const next = await disableNotifications();
      statusRef.current = next;
      setStatus(next);
      return next;
    } catch (err) {
      await refreshStatus().catch(() => undefined);
      throw err;
    }
  }, [refreshStatus]);

  const sendTest = useCallback(async () => {
    try {
      await sendTestNotification(statusRef.current);
    } catch (err) {
      await refreshStatus().catch(() => undefined);
      throw err;
    }
  }, [refreshStatus]);

  const resolveCard = useCallback(
    async (event: WsEventFrame["event"]): Promise<CardItem | null> => {
      const source = client.getDataSource();
      if (event.taskKey) {
        try {
          const detail = await client.getTaskDetailForSource(source, event.taskKey);
          return matchCardFromList(detail.openCards, event);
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
