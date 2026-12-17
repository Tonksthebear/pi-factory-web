import { FactoryApiError } from "./client";
import { isPersonHeldCard, type WsEventFrame } from "./types";

export const LOCAL_NOTIFICATIONS_STORAGE_KEY = "pi-factory-notifications-enabled";
export const FACTORY_NAVIGATE_EVENT = "factory:navigate";

export interface VapidKeyResponse {
  publicKey: string;
  subject?: string;
}

export interface PushSubscriptionPayload {
  endpoint: string;
  keys: {
    p256dh: string;
    auth: string;
  };
  label?: string;
}

export type NotificationMode = "off" | "web-push" | "local" | "blocked";

export interface NotificationStatus {
  mode: NotificationMode;
  permission: NotificationPermission | "unsupported";
  isIosNonStandalone: boolean;
  pushSupported: boolean;
  localSupported: boolean;
  endpoint?: string;
}

export interface NotificationPayload {
  title: string;
  body: string;
  tag?: string;
  taskKey?: string;
  cardId?: string;
  url: string;
  kind: string;
}

export interface FactoryNavigateMessage {
  type: "factory:navigate";
  taskKey?: string;
  cardId?: string;
  url?: string;
}

export interface PushApiOptions {
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  swUrl?: string;
  label?: string;
  registration?: ServiceWorkerRegistration | null;
  visibilityState?: DocumentVisibilityState;
}

export function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const trimmed = base64String.trim();
  const padding = "=".repeat((4 - (trimmed.length % 4)) % 4);
  const base64 = (trimmed + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export function arrayBufferToBase64Url(buffer: ArrayBuffer | null): string {
  if (!buffer) return "";
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

export function serializePushSubscription(
  subscription: PushSubscription,
  label?: string,
): PushSubscriptionPayload {
  const json = typeof subscription.toJSON === "function" ? subscription.toJSON() : undefined;
  const p256dh =
    json?.keys?.p256dh ||
    (typeof subscription.getKey === "function"
      ? arrayBufferToBase64Url(subscription.getKey("p256dh"))
      : "");
  const auth =
    json?.keys?.auth ||
    (typeof subscription.getKey === "function"
      ? arrayBufferToBase64Url(subscription.getKey("auth"))
      : "");

  if (!subscription.endpoint || !p256dh || !auth) {
    throw new Error("Push subscription is missing endpoint or encryption keys");
  }

  return {
    endpoint: subscription.endpoint,
    keys: { p256dh, auth },
    ...(label ? { label } : {}),
  };
}

export function isIosNonStandalone(
  nav:
    | (Pick<Navigator, "userAgent" | "platform" | "maxTouchPoints"> & { standalone?: boolean })
    | undefined = typeof navigator !== "undefined"
    ? (navigator as Navigator & { standalone?: boolean })
    : undefined,
  win: Pick<Window, "matchMedia"> | undefined = typeof window !== "undefined" ? window : undefined,
): boolean {
  if (!nav) return false;
  const ua = nav.userAgent ?? "";
  const isIosDevice =
    /iPad|iPhone|iPod/i.test(ua) ||
    (nav.platform === "MacIntel" && (nav.maxTouchPoints ?? 0) > 1);
  if (!isIosDevice) return false;

  const isStandalone =
    nav.standalone === true ||
    Boolean(win?.matchMedia?.("(display-mode: standalone)")?.matches);
  return !isStandalone;
}

export function buildNotificationUrl(taskKey?: string, cardId?: string): string {
  const params = new URLSearchParams();
  if (taskKey?.trim()) {
    params.set("task", taskKey.trim());
  }
  if (cardId?.trim()) {
    params.set("card", cardId.trim());
  }
  const query = params.toString();
  return query ? `/?${query}` : "/";
}

export function parseNotificationNavigation(input: {
  taskKey?: string;
  cardId?: string;
  url?: string;
}): { taskKey?: string; cardId?: string } {
  let taskKey = input.taskKey?.trim() || undefined;
  let cardId = input.cardId?.trim() || undefined;

  if (input.url && (!taskKey || !cardId)) {
    try {
      const origin = typeof window !== "undefined" ? window.location.origin : "http://127.0.0.1";
      const parsed = new URL(input.url, origin);
      if (!taskKey) {
        taskKey = parsed.searchParams.get("task")?.trim() || undefined;
      }
      if (!cardId) {
        cardId = parsed.searchParams.get("card")?.trim() || undefined;
      }
    } catch {
      // Ignore invalid URL strings
    }
  }

  return { taskKey, cardId };
}

export function buildWsNotificationPayload(frame: WsEventFrame): NotificationPayload | null {
  const { event } = frame;
  const kind = event.kind;
  const body = event.body ?? event.summary ?? "";
  const url = buildNotificationUrl(event.taskKey, event.cardId);

  if (kind === "card_opened" || kind === "card") {
    if (event.holder !== undefined && !isPersonHeldCard({ holder: event.holder })) {
      return null;
    }
    return {
      title:
        event.title ??
        (event.taskKey ? `${event.taskKey}: Card needs you` : "Card needs you"),
      body: body || "A decision card requires your input.",
      tag: `card:${event.cardId ?? event.id}`,
      taskKey: event.taskKey,
      cardId: event.cardId,
      url,
      kind,
    };
  }

  if (kind === "gate_failed") {
    return {
      title: event.title ?? (event.taskKey ? `${event.taskKey}: Gate failed` : "Gate failed"),
      body: body || "A verification gate failed.",
      tag: `gate-failed:${event.taskKey ?? event.id}`,
      taskKey: event.taskKey,
      cardId: event.cardId,
      url,
      kind,
    };
  }

  if (kind === "merged" || kind === "task_merged") {
    return {
      title: event.title ?? (event.taskKey ? `${event.taskKey}: Merged` : "Task merged"),
      body: body || "Task merged to the default branch.",
      tag: `merged:${event.taskKey ?? event.id}`,
      taskKey: event.taskKey,
      cardId: event.cardId,
      url,
      kind,
    };
  }

  return null;
}

function readLocalPreference(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(LOCAL_NOTIFICATIONS_STORAGE_KEY) === "true";
  } catch {
    return false;
  }
}

function writeLocalPreference(enabled: boolean): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(LOCAL_NOTIFICATIONS_STORAGE_KEY, enabled ? "true" : "false");
  } catch {
    // Ignore storage failures in restricted browsing contexts
  }
}

async function requestPushJson<T>(
  path: string,
  init: RequestInit | undefined,
  options: PushApiOptions = {},
): Promise<T> {
  const baseUrl = (options.baseUrl ?? "").replace(/\/$/, "");
  const fetchImpl = options.fetchImpl ?? ((...args) => fetch(...args));
  const response = await fetchImpl(`${baseUrl}${path}`, {
    ...init,
    headers: {
      Accept: "application/json",
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...(init?.headers ?? {}),
    },
  });

  if (!response.ok) {
    let detail = response.statusText;
    try {
      const errBody = (await response.json()) as {
        error?: string;
        message?: string;
        text?: string;
      };
      detail = errBody.error ?? errBody.message ?? errBody.text ?? detail;
    } catch {
      // Ignore parse failures on non-JSON error bodies
    }
    throw new FactoryApiError(`Request failed (${response.status}): ${detail}`, response.status);
  }

  const text = typeof response.text === "function" ? await response.text() : "";
  if (!text) return {} as T;
  return JSON.parse(text) as T;
}

export async function fetchVapidPublicKey(
  options: PushApiOptions = {},
): Promise<VapidKeyResponse> {
  return requestPushJson<VapidKeyResponse>("/api/push/vapid-key", { method: "GET" }, options);
}

export async function subscribePushOnServer(
  payload: PushSubscriptionPayload,
  options: PushApiOptions = {},
): Promise<{ ok?: boolean }> {
  return requestPushJson<{ ok?: boolean }>(
    "/api/push/subscribe",
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
    options,
  );
}

export async function unsubscribePushOnServer(
  endpoint: string,
  options: PushApiOptions = {},
): Promise<{ ok?: boolean }> {
  return requestPushJson<{ ok?: boolean }>(
    "/api/push/subscribe",
    {
      method: "DELETE",
      body: JSON.stringify({ endpoint }),
    },
    options,
  );
}

export async function sendServerTestPush(
  endpoint?: string,
  options: PushApiOptions = {},
): Promise<{ ok?: boolean }> {
  return requestPushJson<{ ok?: boolean }>(
    "/api/push/test",
    {
      method: "POST",
      body: JSON.stringify(endpoint ? { endpoint } : {}),
    },
    options,
  );
}

export async function registerServiceWorker(
  swUrl = "/sw.js",
): Promise<ServiceWorkerRegistration | null> {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) {
    return null;
  }
  try {
    return await navigator.serviceWorker.register(swUrl);
  } catch {
    return null;
  }
}

export async function getExistingServiceWorkerRegistration(
  swUrl = "/sw.js",
): Promise<ServiceWorkerRegistration | null> {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) {
    return null;
  }
  try {
    const existing = await navigator.serviceWorker.getRegistration(swUrl);
    return existing ?? (await navigator.serviceWorker.getRegistration()) ?? null;
  } catch {
    return null;
  }
}

function getNotificationPermission(): NotificationPermission | "unsupported" {
  if (typeof Notification === "undefined") {
    return "unsupported";
  }
  return Notification.permission;
}

export async function getNotificationStatus(
  options: PushApiOptions = {},
): Promise<NotificationStatus> {
  const permission = getNotificationPermission();
  const iosNonStandalone = isIosNonStandalone();
  const localSupported = typeof Notification !== "undefined";
  const hasSw = typeof navigator !== "undefined" && "serviceWorker" in navigator;
  const registration =
    options.registration !== undefined
      ? options.registration
      : hasSw
        ? await getExistingServiceWorkerRegistration(options.swUrl)
        : null;
  const pushSupported = Boolean(
    !iosNonStandalone &&
      hasSw &&
      (typeof window !== "undefined" && "PushManager" in window || registration?.pushManager),
  );

  if (permission === "denied") {
    return {
      mode: "blocked",
      permission,
      isIosNonStandalone: iosNonStandalone,
      pushSupported,
      localSupported,
    };
  }

  if (permission === "granted" && registration?.pushManager) {
    try {
      const subscription = await registration.pushManager.getSubscription();
      if (subscription) {
        return {
          mode: "web-push",
          permission,
          isIosNonStandalone: iosNonStandalone,
          pushSupported: true,
          localSupported,
          endpoint: subscription.endpoint,
        };
      }
    } catch {
      // Ignore getSubscription failures on unsupported origins
    }
  }

  if (permission === "granted" && readLocalPreference()) {
    return {
      mode: "local",
      permission,
      isIosNonStandalone: iosNonStandalone,
      pushSupported,
      localSupported,
    };
  }

  return {
    mode: "off",
    permission,
    isIosNonStandalone: iosNonStandalone,
    pushSupported,
    localSupported,
  };
}

export async function enableNotifications(
  options: PushApiOptions = {},
): Promise<NotificationStatus> {
  const iosNonStandalone = isIosNonStandalone();
  if (typeof Notification === "undefined") {
    throw new Error("Notifications are not supported in this browser");
  }

  let permission = Notification.permission;
  if (permission === "default") {
    permission = await Notification.requestPermission();
  }

  if (permission === "denied") {
    writeLocalPreference(false);
    return {
      mode: "blocked",
      permission,
      isIosNonStandalone: iosNonStandalone,
      pushSupported: false,
      localSupported: true,
    };
  }

  if (permission !== "granted") {
    writeLocalPreference(false);
    return {
      mode: "off",
      permission,
      isIosNonStandalone: iosNonStandalone,
      pushSupported: false,
      localSupported: true,
    };
  }

  const registration =
    options.registration !== undefined
      ? options.registration
      : await registerServiceWorker(options.swUrl);

  if (!iosNonStandalone && registration?.pushManager) {
    try {
      const vapid = await fetchVapidPublicKey(options);
      if (vapid.publicKey) {
        let subscription = await registration.pushManager.getSubscription();
        if (!subscription) {
          subscription = await registration.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: urlBase64ToUint8Array(vapid.publicKey),
          });
        }
        const payload = serializePushSubscription(subscription, options.label);
        await subscribePushOnServer(payload, options);
        writeLocalPreference(false);
        return {
          mode: "web-push",
          permission,
          isIosNonStandalone: iosNonStandalone,
          pushSupported: true,
          localSupported: true,
          endpoint: subscription.endpoint,
        };
      }
    } catch {
      // Fall back cleanly to local notifications when PushManager or VAPID is unavailable
      // (for example on plain HTTP http://127.0.0.1).
    }
  }

  writeLocalPreference(true);
  return {
    mode: "local",
    permission,
    isIosNonStandalone: iosNonStandalone,
    pushSupported: Boolean(!iosNonStandalone && registration?.pushManager),
    localSupported: true,
  };
}

export async function disableNotifications(
  options: PushApiOptions = {},
): Promise<NotificationStatus> {
  writeLocalPreference(false);

  const registration =
    options.registration !== undefined
      ? options.registration
      : await getExistingServiceWorkerRegistration(options.swUrl);

  if (registration?.pushManager) {
    try {
      const subscription = await registration.pushManager.getSubscription();
      if (subscription) {
        const endpoint = subscription.endpoint;
        try {
          await unsubscribePushOnServer(endpoint, options);
        } catch {
          // Always unsubscribe locally even if the daemon is temporarily unreachable
        }
        await subscription.unsubscribe();
      }
    } catch {
      // Ignore unsubscribe errors when PushManager is unavailable
    }
  }

  return getNotificationStatus({ ...options, registration });
}

export async function showLocalNotification(
  payload: NotificationPayload,
  options: PushApiOptions = {},
): Promise<void> {
  if (typeof Notification === "undefined" || Notification.permission !== "granted") {
    return;
  }

  const registration =
    options.registration !== undefined
      ? options.registration
      : await getExistingServiceWorkerRegistration(options.swUrl);

  const notificationOptions: NotificationOptions = {
    body: payload.body,
    icon: "/icons/icon-192.png",
    badge: "/icons/icon-192.png",
    tag: payload.tag,
    data: {
      taskKey: payload.taskKey,
      cardId: payload.cardId,
      url: payload.url,
      kind: payload.kind,
    },
  };

  if (registration && typeof registration.showNotification === "function") {
    await registration.showNotification(payload.title, notificationOptions);
    return;
  }

  const notification = new Notification(payload.title, notificationOptions);
  notification.onclick = () => {
    if (typeof window !== "undefined") {
      window.focus();
      window.dispatchEvent(
        new CustomEvent<FactoryNavigateMessage>(FACTORY_NAVIGATE_EVENT, {
          detail: {
            type: "factory:navigate",
            taskKey: payload.taskKey,
            cardId: payload.cardId,
            url: payload.url,
          },
        }),
      );
    }
    notification.close();
  };
}

export async function sendTestNotification(
  status: NotificationStatus,
  options: PushApiOptions = {},
): Promise<void> {
  if (status.mode === "web-push") {
    await sendServerTestPush(status.endpoint, options);
    return;
  }

  if (status.mode === "local") {
    await showLocalNotification(
      {
        title: "pi-factory test notification",
        body: "Local background notifications are active.",
        tag: "pi-factory-test",
        url: "/",
        kind: "test",
      },
      options,
    );
    return;
  }

  throw new Error("Enable notifications before sending a test.");
}

export async function maybeNotifyWsEvent(
  frame: WsEventFrame,
  status: NotificationStatus,
  options: PushApiOptions = {},
): Promise<boolean> {
  if (status.mode !== "local") {
    return false;
  }

  const visibility =
    options.visibilityState ??
    (typeof document !== "undefined" ? document.visibilityState : "visible");
  if (visibility !== "hidden") {
    return false;
  }

  const payload = buildWsNotificationPayload(frame);
  if (!payload) {
    return false;
  }

  await showLocalNotification(payload, options);
  return true;
}
