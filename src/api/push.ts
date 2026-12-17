import { FactoryApiError, requestFactoryJson } from "./client";
import { isPersonHeldCard, type CardItem, type WsEventFrame } from "./types";

export const LOCAL_NOTIFICATIONS_STORAGE_KEY = "pi-factory-notifications-enabled";
export const CONFIRMED_PUSH_ENDPOINT_KEY = "pi-factory-push-confirmed-endpoint";
export const UNCONFIRMED_PUSH_ENDPOINT_KEY = "pi-factory-push-unconfirmed-endpoint";
export const PENDING_UNSUBSCRIBE_ENDPOINTS_KEY = "pi-factory-push-pending-unsubscribes";
export const BROWSER_CLEANUP_NEEDED_KEY = "pi-factory-push-browser-cleanup-needed";
export const FACTORY_NAVIGATE_EVENT = "factory:navigate";
const SERVICE_WORKER_PATH = "/sw.js";
const PUSH_LIFECYCLE_LOCK_NAME = "pi-factory-push-lifecycle";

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

export interface PushTestResponse {
  ok?: boolean;
  sent?: number;
  failed?: number;
  error?: string;
  message?: string;
}

export type NotificationMode = "off" | "web-push" | "local" | "blocked" | "cleanup-needed";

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
  fetchImpl?: typeof fetch;
  label?: string;
  registration?: ServiceWorkerRegistration | null;
  visibilityState?: DocumentVisibilityState;
  getVisibilityState?: () => DocumentVisibilityState;
  getStatus?: () => NotificationStatus;
  shouldDisplay?: () => boolean;
  location?: Pick<Location, "protocol" | "hostname">;
  resolveCard?: (event: WsEventFrame["event"]) => Promise<CardItem | null>;
}

let localLifecycleQueue: Promise<void> = Promise.resolve();

/**
 * Serializes push Enable and Disable operations across tabs via Web Locks
 * (with an in-process promise queue fallback when navigator.locks is absent)
 * so concurrent POST and DELETE calls for the same endpoint cannot interleave.
 */
async function withPushLifecycleLock<T>(fn: () => Promise<T>): Promise<T> {
  const locks =
    typeof navigator !== "undefined"
      ? (navigator as Navigator & {
          locks?: {
            request: <R>(name: string, callback: () => Promise<R>) => Promise<R>;
          };
        }).locks
      : undefined;

  if (locks && typeof locks.request === "function") {
    return locks.request(PUSH_LIFECYCLE_LOCK_NAME, fn);
  }

  const prev = localLifecycleQueue;
  let release!: () => void;
  localLifecycleQueue = new Promise<void>((resolve) => {
    release = resolve;
  });
  await prev;
  try {
    return await fn();
  } finally {
    release();
  }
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

export function isLoopbackHttpOrigin(
  loc: Pick<Location, "protocol" | "hostname"> | undefined =
    typeof window !== "undefined" ? window.location : undefined,
): boolean {
  if (!loc) return false;
  return (
    loc.protocol === "http:" &&
    (loc.hostname === "127.0.0.1" || loc.hostname === "localhost" || loc.hostname === "[::1]")
  );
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
        if (!taskKey) {
          const match = parsed.pathname.match(/^\/tasks\/([^/?#]+)/);
          if (match?.[1]) {
            taskKey = decodeURIComponent(match[1]).trim() || undefined;
          }
        }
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
    if (event.holder === undefined || !isPersonHeldCard({ holder: event.holder })) {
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

function readStorage(key: string): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string | null): void {
  if (typeof window === "undefined") return;
  try {
    if (value === null) {
      window.localStorage.removeItem(key);
    } else {
      window.localStorage.setItem(key, value);
    }
  } catch {
    // Ignore storage failures in restricted browsing contexts
  }
}

function normalizeEndpoints(items: unknown): string[] {
  if (!Array.isArray(items)) return [];
  return Array.from(
    new Set(items.filter((item): item is string => typeof item === "string" && item.length > 0)),
  );
}

function readPendingUnsubscribeEndpoints(): string[] {
  const raw = readStorage(PENDING_UNSUBSCRIBE_ENDPOINTS_KEY);
  if (!raw) return [];
  try {
    return normalizeEndpoints(JSON.parse(raw));
  } catch {
    return [];
  }
}

function writePendingUnsubscribeEndpoints(endpoints: string[]): void {
  const normalized = normalizeEndpoints(endpoints);
  writeStorage(
    PENDING_UNSUBSCRIBE_ENDPOINTS_KEY,
    normalized.length > 0 ? JSON.stringify(normalized) : null,
  );
}

function addPendingUnsubscribeEndpoint(endpoint: string): void {
  if (!endpoint) return;
  writePendingUnsubscribeEndpoints([...readPendingUnsubscribeEndpoints(), endpoint]);
}

function removePendingUnsubscribeEndpoint(endpoint: string): void {
  if (!endpoint) return;
  writePendingUnsubscribeEndpoints(
    readPendingUnsubscribeEndpoints().filter((item) => item !== endpoint),
  );
}

function readLocalPreference(): boolean {
  return readStorage(LOCAL_NOTIFICATIONS_STORAGE_KEY) === "true";
}

function writeLocalPreference(enabled: boolean): void {
  writeStorage(LOCAL_NOTIFICATIONS_STORAGE_KEY, enabled ? "true" : "false");
}

function readVisibilityState(options: PushApiOptions): DocumentVisibilityState {
  if (options.getVisibilityState) {
    return options.getVisibilityState();
  }
  if (options.visibilityState !== undefined) {
    return options.visibilityState;
  }
  return typeof document !== "undefined" ? document.visibilityState : "visible";
}

export async function fetchVapidPublicKey(
  options: PushApiOptions = {},
): Promise<VapidKeyResponse> {
  return requestFactoryJson<VapidKeyResponse>(
    "/api/push/vapid-key",
    { method: "GET" },
    options.fetchImpl,
  );
}

export async function subscribePushOnServer(
  payload: PushSubscriptionPayload,
  options: PushApiOptions = {},
): Promise<{ ok?: boolean }> {
  return requestFactoryJson<{ ok?: boolean }>(
    "/api/push/subscribe",
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
    options.fetchImpl,
  );
}

export async function unsubscribePushOnServer(
  endpoint: string,
  options: PushApiOptions = {},
): Promise<{ ok?: boolean }> {
  return requestFactoryJson<{ ok?: boolean }>(
    "/api/push/subscribe",
    {
      method: "DELETE",
      body: JSON.stringify({ endpoint }),
    },
    options.fetchImpl,
  );
}

export async function sendServerTestPush(
  endpoint?: string,
  options: PushApiOptions = {},
): Promise<PushTestResponse> {
  return requestFactoryJson<PushTestResponse>(
    "/api/push/test",
    {
      method: "POST",
      body: JSON.stringify(endpoint ? { endpoint } : {}),
    },
    options.fetchImpl,
  );
}

async function flushPendingUnsubscribeEndpoints(
  options: PushApiOptions,
  excludeEndpoint?: string,
): Promise<unknown> {
  const pending = readPendingUnsubscribeEndpoints().filter((ep) => ep !== excludeEndpoint);
  let firstError: unknown = null;
  for (const endpoint of pending) {
    try {
      await unsubscribePushOnServer(endpoint, options);
      removePendingUnsubscribeEndpoint(endpoint);
    } catch (err) {
      if (firstError === null) {
        firstError = err;
      }
    }
  }
  return firstError;
}

export async function registerServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) {
    return null;
  }
  try {
    return await navigator.serviceWorker.register(SERVICE_WORKER_PATH);
  } catch {
    return null;
  }
}

async function lookupServiceWorkerRegistrationStrict(): Promise<ServiceWorkerRegistration | null> {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) {
    return null;
  }
  const existing = await navigator.serviceWorker.getRegistration(SERVICE_WORKER_PATH);
  return existing ?? (await navigator.serviceWorker.getRegistration()) ?? null;
}

export async function getExistingServiceWorkerRegistration(): Promise<ServiceWorkerRegistration | null> {
  try {
    return await lookupServiceWorkerRegistrationStrict();
  } catch {
    return null;
  }
}

export async function waitForRegistrationActive(
  registration: ServiceWorkerRegistration | null,
): Promise<ServiceWorkerRegistration | null> {
  if (!registration) {
    return null;
  }
  if (registration.active) {
    return registration;
  }

  const pendingWorker = registration.installing ?? registration.waiting;
  if (!pendingWorker) {
    return null;
  }
  if (pendingWorker.state === "activated") {
    return registration;
  }
  if (pendingWorker.state === "redundant") {
    return null;
  }

  if (typeof pendingWorker.addEventListener !== "function") {
    return null;
  }

  return new Promise<ServiceWorkerRegistration | null>((resolve) => {
    const onStateChange = () => {
      if (registration.active || pendingWorker.state === "activated") {
        pendingWorker.removeEventListener?.("statechange", onStateChange);
        resolve(registration);
      } else if (pendingWorker.state === "redundant") {
        pendingWorker.removeEventListener?.("statechange", onStateChange);
        resolve(null);
      }
    };
    pendingWorker.addEventListener("statechange", onStateChange);
  });
}

export async function getReadyServiceWorkerRegistration(
  existing?: ServiceWorkerRegistration | null,
): Promise<ServiceWorkerRegistration | null> {
  if (existing !== undefined) {
    return waitForRegistrationActive(existing);
  }

  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) {
    return null;
  }

  const reg = (await getExistingServiceWorkerRegistration()) ?? (await registerServiceWorker());
  if (!reg) {
    return null;
  }
  return waitForRegistrationActive(reg);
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
        ? await getExistingServiceWorkerRegistration()
        : null;
  const pushSupported = Boolean(
    !iosNonStandalone &&
      hasSw &&
      ((typeof window !== "undefined" && "PushManager" in window) || registration?.pushManager),
  );

  const browserCleanupNeeded = readStorage(BROWSER_CLEANUP_NEEDED_KEY) === "true";
  const pendingEndpoints = readPendingUnsubscribeEndpoints();

  // Keep daemon/browser cleanup actionable even if browser permission was revoked.
  if (browserCleanupNeeded || (permission === "denied" && pendingEndpoints.length > 0)) {
    return {
      mode: "cleanup-needed",
      permission,
      isIosNonStandalone: iosNonStandalone,
      pushSupported,
      localSupported,
      endpoint: pendingEndpoints[0],
    };
  }

  if (permission === "denied") {
    return {
      mode: "blocked",
      permission,
      isIosNonStandalone: iosNonStandalone,
      pushSupported,
      localSupported,
    };
  }

  const unconfirmedEndpoint = readStorage(UNCONFIRMED_PUSH_ENDPOINT_KEY);

  if (permission === "granted" && registration?.pushManager) {
    try {
      const subscription = await registration.pushManager.getSubscription();
      if (subscription && subscription.endpoint !== unconfirmedEndpoint) {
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
      // Ignore getSubscription failures unless browser cleanup was flagged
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

  if (pendingEndpoints.length > 0) {
    return {
      mode: "cleanup-needed",
      permission,
      isIosNonStandalone: iosNonStandalone,
      pushSupported,
      localSupported,
      endpoint: pendingEndpoints[0],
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

function isCertainClientRejection(err: unknown): boolean {
  return err instanceof FactoryApiError && err.status >= 400 && err.status < 500;
}

export async function enableNotifications(
  options: PushApiOptions = {},
): Promise<NotificationStatus> {
  if (typeof Notification === "undefined") {
    throw new Error("Notifications are not supported in this browser");
  }

  // Request permission before acquiring the cross-tab lock so a user prompt
  // does not stall another tab indefinitely; re-check permission inside the lock.
  if (Notification.permission === "default") {
    await Notification.requestPermission();
  }

  return withPushLifecycleLock(async () => {
    const iosNonStandalone = isIosNonStandalone();
    const canFallbackLocal = isLoopbackHttpOrigin(options.location);
    const permission = Notification.permission;

    if (permission === "denied") {
      writeLocalPreference(false);
      return getNotificationStatus(options);
    }

    if (permission !== "granted") {
      writeLocalPreference(false);
      return getNotificationStatus(options);
    }

    const registration =
      options.registration !== undefined ? options.registration : await registerServiceWorker();
    const activeRegistration = await waitForRegistrationActive(registration);

    let webPushError: unknown = null;

    if (!iosNonStandalone && activeRegistration?.pushManager) {
      let createdSubscription: PushSubscription | null = null;
      let postedToServer = false;
      try {
        const vapid = await fetchVapidPublicKey(options);
        if (!vapid.publicKey) {
          throw new Error("Server did not return a VAPID public key");
        }
        let subscription = await activeRegistration.pushManager.getSubscription();
        if (!subscription) {
          subscription = await activeRegistration.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: urlBase64ToUint8Array(vapid.publicKey),
          });
          createdSubscription = subscription;
        }
        const payload = serializePushSubscription(subscription, options.label);
        postedToServer = true;
        await subscribePushOnServer(payload, options);
        writeStorage(CONFIRMED_PUSH_ENDPOINT_KEY, subscription.endpoint);
        writeStorage(UNCONFIRMED_PUSH_ENDPOINT_KEY, null);
        writeStorage(BROWSER_CLEANUP_NEEDED_KEY, null);
        removePendingUnsubscribeEndpoint(subscription.endpoint);
        // Best-effort cleanup of any previously unresolved endpoints; failures stay queued.
        await flushPendingUnsubscribeEndpoints(options, subscription.endpoint);
        writeLocalPreference(false);
        return {
          mode: "web-push",
          permission,
          isIosNonStandalone: iosNonStandalone,
          pushSupported: true,
          localSupported: true,
          endpoint: subscription.endpoint,
        };
      } catch (err) {
        webPushError = err;
        if (createdSubscription) {
          if (postedToServer && !isCertainClientRejection(err)) {
            try {
              await unsubscribePushOnServer(createdSubscription.endpoint, options);
              removePendingUnsubscribeEndpoint(createdSubscription.endpoint);
            } catch {
              addPendingUnsubscribeEndpoint(createdSubscription.endpoint);
            }
          }
          try {
            const rolledBack = await createdSubscription.unsubscribe();
            writeStorage(
              UNCONFIRMED_PUSH_ENDPOINT_KEY,
              rolledBack ? null : createdSubscription.endpoint,
            );
          } catch {
            writeStorage(UNCONFIRMED_PUSH_ENDPOINT_KEY, createdSubscription.endpoint);
          }
        }
      }
    } else {
      webPushError = new Error(
        iosNonStandalone
          ? "Add to Home Screen to enable iOS push notifications"
          : registration && !activeRegistration
            ? "Service Worker failed to activate"
            : "Web Push is not supported in this browser",
      );
    }

    if (!canFallbackLocal) {
      writeLocalPreference(false);
      throw webPushError instanceof Error
        ? webPushError
        : new Error("Failed to enable Web Push notifications");
    }

    writeLocalPreference(true);
    return {
      mode: "local",
      permission,
      isIosNonStandalone: iosNonStandalone,
      pushSupported: Boolean(!iosNonStandalone && activeRegistration?.pushManager),
      localSupported: true,
    };
  });
}

export async function disableNotifications(
  options: PushApiOptions = {},
): Promise<NotificationStatus> {
  return withPushLifecycleLock(async () => {
    writeLocalPreference(false);

    let registration: ServiceWorkerRegistration | null = null;
    let lookupError: unknown = null;
    if (options.registration !== undefined) {
      registration = options.registration;
    } else {
      try {
        registration = await lookupServiceWorkerRegistrationStrict();
      } catch (err) {
        lookupError = err;
      }
    }

    let subscription: PushSubscription | null = null;
    if (!lookupError && registration?.pushManager) {
      try {
        subscription = await registration.pushManager.getSubscription();
      } catch (err) {
        lookupError = err;
      }
    }

    // Queue every known endpoint (live, previously confirmed, and any still-pending endpoints).
    if (subscription?.endpoint) {
      addPendingUnsubscribeEndpoint(subscription.endpoint);
    }
    const confirmedEndpoint = readStorage(CONFIRMED_PUSH_ENDPOINT_KEY);
    if (confirmedEndpoint) {
      addPendingUnsubscribeEndpoint(confirmedEndpoint);
    }

    const serverError = await flushPendingUnsubscribeEndpoints(options);
    if (serverError) {
      throw new Error(
        serverError instanceof Error
          ? `Failed to remove push subscription from server: ${serverError.message}`
          : "Failed to remove push subscription from server",
      );
    }

    // All server endpoints are confirmed removed; now verify and clear browser state.
    writeStorage(CONFIRMED_PUSH_ENDPOINT_KEY, null);

    if (lookupError) {
      writeStorage(BROWSER_CLEANUP_NEEDED_KEY, "true");
      throw new Error(
        lookupError instanceof Error
          ? `Failed to verify browser push subscription state: ${lookupError.message}`
          : "Failed to verify browser push subscription state",
      );
    }

    if (subscription) {
      let removed = false;
      try {
        removed = await subscription.unsubscribe();
      } catch (err) {
        writeStorage(BROWSER_CLEANUP_NEEDED_KEY, "true");
        throw new Error(
          err instanceof Error
            ? `Failed to unsubscribe push notifications in browser: ${err.message}`
            : "Failed to unsubscribe push notifications in browser",
        );
      }
      if (!removed) {
        writeStorage(BROWSER_CLEANUP_NEEDED_KEY, "true");
        throw new Error("Browser failed to unsubscribe push notifications");
      }
      writeStorage(UNCONFIRMED_PUSH_ENDPOINT_KEY, null);
    }

    writeStorage(BROWSER_CLEANUP_NEEDED_KEY, null);
    return getNotificationStatus({ ...options, registration });
  });
}

export async function showLocalNotification(
  payload: NotificationPayload,
  options: PushApiOptions = {},
): Promise<boolean> {
  if (typeof Notification === "undefined" || Notification.permission !== "granted") {
    return false;
  }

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

  const readyReg = await getReadyServiceWorkerRegistration(options.registration);
  if (options.shouldDisplay && !options.shouldDisplay()) {
    return false;
  }

  if (readyReg && typeof readyReg.showNotification === "function") {
    try {
      await readyReg.showNotification(payload.title, notificationOptions);
      return true;
    } catch {
      // Fall back to Window Notification API if SW showNotification rejects.
    }
  }

  if (options.shouldDisplay && !options.shouldDisplay()) {
    return false;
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
  return true;
}

export async function sendTestNotification(
  status: NotificationStatus,
  options: PushApiOptions = {},
): Promise<void> {
  if (status.mode === "web-push") {
    const res = await sendServerTestPush(status.endpoint, options);
    if (res.ok === false) {
      throw new Error(res.error ?? res.message ?? "Test push notification failed");
    }
    if (typeof res.sent === "number" && res.sent <= 0) {
      if (typeof res.failed === "number" && res.failed > 0) {
        throw new Error(`Test push failed to deliver (0 sent, ${res.failed} failed)`);
      }
      throw new Error("No push subscriptions received the test notification");
    }
    return;
  }

  if (status.mode === "local") {
    if (typeof Notification === "undefined") {
      throw new Error("Notifications are not supported in this browser");
    }
    if (Notification.permission === "denied") {
      throw new Error("Notifications are blocked in your browser");
    }
    if (Notification.permission !== "granted") {
      throw new Error("Notification permission is not granted");
    }

    const shown = await showLocalNotification(
      {
        title: "pi-factory test notification",
        body: "Local background notifications are active.",
        tag: "pi-factory-test",
        url: "/",
        kind: "test",
      },
      options,
    );
    if (!shown) {
      throw new Error("Failed to display local test notification");
    }
    return;
  }

  throw new Error("Enable notifications before sending a test.");
}

export async function maybeNotifyWsEvent(
  frame: WsEventFrame,
  status: NotificationStatus,
  options: PushApiOptions = {},
): Promise<boolean> {
  const isLocalActive = () => (options.getStatus ? options.getStatus() : status).mode === "local";
  const isHidden = () => readVisibilityState(options) === "hidden";
  const canStillDisplay = () =>
    isLocalActive() && isHidden() && (options.shouldDisplay ? options.shouldDisplay() : true);

  if (!canStillDisplay()) {
    return false;
  }

  let effectiveFrame = frame;
  const { event } = frame;
  if (event.kind === "card_opened" || event.kind === "card") {
    if (event.holder !== undefined && !isPersonHeldCard({ holder: event.holder })) {
      return false;
    }
    if (event.holder === undefined || !event.cardId) {
      if (!options.resolveCard) {
        return false;
      }
      let resolvedCard: CardItem | null = null;
      try {
        resolvedCard = await options.resolveCard(event);
      } catch {
        return false;
      }
      if (!canStillDisplay()) {
        return false;
      }
      if (!resolvedCard || !isPersonHeldCard(resolvedCard)) {
        return false;
      }
      effectiveFrame = {
        type: "event",
        event: {
          ...event,
          holder: resolvedCard.holder,
          cardId: resolvedCard.id,
          taskKey: resolvedCard.taskKey ?? event.taskKey,
          title: event.title ?? resolvedCard.title,
          body: event.body ?? (event.summary || resolvedCard.summary),
        },
      };
    }
  }

  const payload = buildWsNotificationPayload(effectiveFrame);
  if (!payload) {
    return false;
  }

  if (!canStillDisplay()) {
    return false;
  }

  try {
    return await showLocalNotification(payload, {
      ...options,
      shouldDisplay: canStillDisplay,
    });
  } catch {
    return false;
  }
}
