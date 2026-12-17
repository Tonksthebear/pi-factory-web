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

const STOP_CARD_OPENED_RE = /^stop\s+card\s+([^\s:]+)\s+opened\b/i;
const ASKED_THE_PERSON_CARD_RE =
  /^asked\s+the\s+(person|human|user)\s*\(\s*card\s+([^)\s]+)\s*\)\s*:\s*([\s\S]+)$/i;
const ASKED_HOLDER_RE = /^asked\s*\(([^)]+)\)\s*:\s*([\s\S]+)$/i;

function parseDaemonCardText(rawText: string): {
  extractedCardId?: string;
  extractedHolder?: string;
  extractedQuestion?: string;
  hasExplicitQuestion: boolean;
} {
  const trimmed = rawText.trim();
  if (!trimmed) return { hasExplicitQuestion: false };

  const stopMatch = trimmed.match(STOP_CARD_OPENED_RE);
  if (stopMatch?.[1]) {
    return { extractedCardId: stopMatch[1].trim(), hasExplicitQuestion: false };
  }

  const askedPersonCardMatch = trimmed.match(ASKED_THE_PERSON_CARD_RE);
  if (askedPersonCardMatch?.[1] && askedPersonCardMatch[2] && askedPersonCardMatch[3]) {
    return {
      extractedHolder: askedPersonCardMatch[1].trim(),
      extractedCardId: askedPersonCardMatch[2].trim(),
      extractedQuestion: askedPersonCardMatch[3].trim(),
      hasExplicitQuestion: true,
    };
  }

  const askedMatch = trimmed.match(ASKED_HOLDER_RE);
  if (askedMatch?.[1] && askedMatch[2]) {
    return {
      extractedHolder: askedMatch[1].trim(),
      extractedQuestion: askedMatch[2].trim(),
      hasExplicitQuestion: true,
    };
  }

  return { hasExplicitQuestion: false };
}

function normalizeWhitespace(value: string): string {
  return value.trim().replace(/\s+/g, " ").toLowerCase();
}

/**
 * Resolves a WebSocket card event against ALL open cards (human and agent alike)
 * before any holder check. Supports live daemon formats:
 * - "Stop card <ID> opened ..."
 * - "Asked the person (card <ID>): <question>" (including multiline questions)
 * - "Asked (<holder>): <question>" (including multiline questions)
 * - Gate question events (e.g. "Gate question ... waiting for person")
 */
export function matchCardFromList(
  cards: CardItem[],
  event: WsEventFrame["event"],
): CardItem | null {
  const rawHint = (event.body ?? event.summary ?? "").trim();
  const parsed = parseDaemonCardText(rawHint);

  const explicitId = event.cardId?.trim() || parsed.extractedCardId;
  if (explicitId) {
    return cards.find((card) => card.id === explicitId) ?? null;
  }

  let scoped = event.taskKey
    ? cards.filter((card) => card.taskKey === event.taskKey)
    : cards;
  if (scoped.length === 0) {
    return null;
  }

  const holderHint = event.holder?.trim() || parsed.extractedHolder;
  if (holderHint) {
    const holderIsPerson = isPersonHeldCard({ holder: holderHint });
    const normalizedHolder = holderHint.toLowerCase();
    const holderMatches = scoped.filter((card) => {
      const cardHolder = card.holder.trim().toLowerCase();
      return (
        cardHolder === normalizedHolder ||
        (holderIsPerson && isPersonHeldCard(card))
      );
    });
    if (holderMatches.length === 0) {
      return null;
    }
    scoped = holderMatches;
  }

  const compareText = normalizeWhitespace(parsed.extractedQuestion ?? rawHint);
  if (compareText) {
    const matches = scoped.filter((card) => {
      const title = normalizeWhitespace(card.title);
      const question = normalizeWhitespace(card.question);
      const summary = normalizeWhitespace(card.summary);
      return (
        question === compareText ||
        title === compareText ||
        summary === compareText ||
        (question.length > 0 && compareText.includes(question)) ||
        (title.length > 0 && compareText.includes(title))
      );
    });
    if (matches.length === 1) {
      return matches[0]!;
    }
    if (matches.length > 1) {
      return null;
    }
    // An explicit Asked (<holder>): <question> with non-matching text must never
    // fall back to an unrelated open card.
    if (parsed.hasExplicitQuestion) {
      return null;
    }
  }

  // Generic / gate-question card event with no explicit ID or Asked question:
  // unambiguously resolve when exactly one card is open on the task.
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
      void maybeNotifyWsEvent(frame, statusRef.current, {
        resolveCard,
        getStatus: () => statusRef.current,
      }).catch(() => undefined);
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
