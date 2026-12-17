import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import vm from "node:vm";
import { QueryClient } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PWA_ICON_SPECS, renderPwaIconPng } from "../scripts/pwaIcons";
import {
  adaptWsFrame,
  buildWsNotificationPayload,
  disableNotifications,
  enableNotifications,
  FactoryClient,
  factoryQueryKeys,
  getNotificationStatus,
  isIosNonStandalone,
  maybeNotifyWsEvent,
  parseNotificationNavigation,
  sendTestNotification,
  urlBase64ToUint8Array,
  type BootstrapResponse,
  type CardItem,
  type WsEventFrame,
} from "../src/api";
import { App } from "../src/App";

const originalNotification = globalThis.Notification;
const originalServiceWorker = Object.getOwnPropertyDescriptor(navigator, "serviceWorker");
const originalPushManager = Object.getOwnPropertyDescriptor(window, "PushManager");
const originalUserAgent = Object.getOwnPropertyDescriptor(navigator, "userAgent");
const originalPlatform = Object.getOwnPropertyDescriptor(navigator, "platform");
const originalMaxTouchPoints = Object.getOwnPropertyDescriptor(navigator, "maxTouchPoints");
const originalStandalone = Object.getOwnPropertyDescriptor(navigator, "standalone");

function restoreGlobals() {
  if (originalNotification === undefined) {
    // @ts-expect-error test cleanup
    delete globalThis.Notification;
  } else {
    Object.defineProperty(globalThis, "Notification", {
      configurable: true,
      writable: true,
      value: originalNotification,
    });
  }

  if (originalServiceWorker) {
    Object.defineProperty(navigator, "serviceWorker", originalServiceWorker);
  } else {
    // @ts-expect-error test cleanup
    delete navigator.serviceWorker;
  }

  if (originalPushManager) {
    Object.defineProperty(window, "PushManager", originalPushManager);
  } else {
    // @ts-expect-error test cleanup
    delete window.PushManager;
  }

  if (originalUserAgent) Object.defineProperty(navigator, "userAgent", originalUserAgent);
  if (originalPlatform) Object.defineProperty(navigator, "platform", originalPlatform);
  if (originalMaxTouchPoints) {
    Object.defineProperty(navigator, "maxTouchPoints", originalMaxTouchPoints);
  }
  if (originalStandalone) {
    Object.defineProperty(navigator, "standalone", originalStandalone);
  } else {
    // @ts-expect-error test cleanup
    delete navigator.standalone;
  }

  window.localStorage.clear();
  window.history.replaceState({}, "", "/");
}

function mockNotificationApi(
  permission: NotificationPermission = "default",
  requestResult: NotificationPermission = "granted",
) {
  const instances: Array<{
    title: string;
    options?: NotificationOptions;
    close: ReturnType<typeof vi.fn>;
  }> = [];
  class MockNotification {
    static permission: NotificationPermission = permission;
    static requestPermission = vi.fn(async () => {
      MockNotification.permission = requestResult;
      return requestResult;
    });
    onclick: (() => void) | null = null;
    close = vi.fn();

    constructor(title: string, options?: NotificationOptions) {
      instances.push({ title, options, close: this.close });
    }
  }

  Object.defineProperty(globalThis, "Notification", {
    configurable: true,
    writable: true,
    value: MockNotification,
  });

  return { MockNotification, instances };
}

function mockServiceWorker(
  registration: Partial<ServiceWorkerRegistration> | null,
  readyRegistration?: Partial<ServiceWorkerRegistration> | null,
) {
  const effectiveReg =
    registration && !("active" in registration)
      ? { active: {} as ServiceWorker, ...registration }
      : registration;
  const effectiveReady =
    readyRegistration !== undefined
      ? readyRegistration
      : effectiveReg;

  const listeners = new Map<string, Set<EventListener>>();
  const swContainer = {
    register: vi.fn(async () => effectiveReg as ServiceWorkerRegistration),
    getRegistration: vi.fn(async () => effectiveReg as ServiceWorkerRegistration | undefined),
    ready: Promise.resolve(effectiveReady as ServiceWorkerRegistration),
    addEventListener: vi.fn((type: string, listener: EventListener) => {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(listener);
    }),
    removeEventListener: vi.fn((type: string, listener: EventListener) => {
      listeners.get(type)?.delete(listener);
    }),
    dispatchMessage(data: unknown) {
      const event = { data } as MessageEvent;
      for (const listener of listeners.get("message") ?? []) {
        listener(event);
      }
    },
  };

  Object.defineProperty(navigator, "serviceWorker", {
    configurable: true,
    value: swContainer,
  });

  return swContainer;
}

function isRelativeAssetUrl(value: string | null): boolean {
  if (!value) return true;
  return !/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(value.trim());
}

afterEach(() => {
  vi.restoreAllMocks();
  restoreGlobals();
});

describe("PWA assets, manifest, and Service Worker", () => {
  it("generates valid PNG icons and uses only local URLs in parsed HTML and manifest", () => {
    const pngSig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
    expect(PWA_ICON_SPECS.map((s) => [s.path, s.size])).toEqual([
      ["/icons/apple-touch-icon.png", 180],
      ["/icons/icon-192.png", 192],
      ["/icons/icon-512.png", 512],
    ]);

    for (const spec of PWA_ICON_SPECS) {
      const buf = renderPwaIconPng(spec.size);
      expect(buf.subarray(0, 8).equals(pngSig), `${spec.fileName} has valid PNG signature`).toBe(
        true,
      );
      expect(buf.readUInt32BE(16)).toBe(spec.size);
      expect(buf.readUInt32BE(20)).toBe(spec.size);
    }

    const html = readFileSync(resolve(process.cwd(), "index.html"), "utf8");
    const doc = new DOMParser().parseFromString(html, "text/html");

    expect(doc.querySelector('meta[name="apple-mobile-web-app-capable"]')?.getAttribute("content")).toBe(
      "yes",
    );
    expect(
      doc.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]')?.getAttribute("content"),
    ).toBe("black-translucent");
    const appleTouchIcon = doc.querySelector('link[rel="apple-touch-icon"]');
    expect(appleTouchIcon?.getAttribute("sizes")).toBe("180x180");
    expect(appleTouchIcon?.getAttribute("href")).toBe("/icons/apple-touch-icon.png");
    expect(doc.querySelector('link[rel="manifest"]')?.getAttribute("href")).toBe(
      "/manifest.webmanifest",
    );

    for (const el of doc.querySelectorAll("[href], [src]")) {
      expect(isRelativeAssetUrl(el.getAttribute("href"))).toBe(true);
      expect(isRelativeAssetUrl(el.getAttribute("src"))).toBe(true);
    }

    const manifest = JSON.parse(
      readFileSync(resolve(process.cwd(), "public/manifest.webmanifest"), "utf8"),
    ) as {
      display: string;
      start_url: string;
      icons: Array<{ src: string; sizes: string; type: string }>;
    };
    expect(manifest.display).toBe("standalone");
    expect(manifest.start_url).toBe("/");
    expect(isRelativeAssetUrl(manifest.start_url)).toBe(true);
    for (const icon of manifest.icons) {
      expect(isRelativeAssetUrl(icon.src)).toBe(true);
    }
    expect(manifest.icons).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }),
        expect.objectContaining({ src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" }),
      ]),
    );
  });

  it("handles push and cold/warm notificationclick events in public/sw.js including daemon /tasks/<KEY> URLs", async () => {
    const swSource = readFileSync(resolve(process.cwd(), "public/sw.js"), "utf8");

    const listeners: Record<string, (event: unknown) => void> = {};
    const showNotification = vi.fn(async () => undefined);
    const openWindow = vi.fn(async () => undefined);
    const matchAll = vi.fn<
      () => Promise<
        Array<{ url: string; focus: () => Promise<void>; postMessage: (msg: unknown) => void }>
      >
    >();

    const sandboxSelf = {
      location: { origin: "https://factory.local" },
      skipWaiting: vi.fn(),
      registration: { showNotification },
      clients: {
        claim: vi.fn(async () => undefined),
        matchAll,
        openWindow,
      },
      addEventListener: (type: string, handler: (event: unknown) => void) => {
        listeners[type] = handler;
      },
    };

    vm.runInNewContext(swSource, {
      self: sandboxSelf,
      URL,
      URLSearchParams,
    });

    // 1. Daemon push payload with /tasks/<KEY> URL preserves both taskKey and cardId
    let pushPromise: Promise<unknown> | undefined;
    listeners.push!({
      data: {
        json: () => ({
          title: "ACME-12 needs you",
          body: "Choose retry retention window",
          tag: "card:card-retry-cap",
          taskKey: "ACME-12",
          cardId: "card-retry-cap",
          url: "/tasks/ACME-12",
          kind: "card_opened",
        }),
      },
      waitUntil: (p: Promise<unknown>) => {
        pushPromise = p;
      },
    });
    await pushPromise;

    expect(showNotification).toHaveBeenCalledWith(
      "ACME-12 needs you",
      expect.objectContaining({
        body: "Choose retry retention window",
        tag: "card:card-retry-cap",
        data: {
          taskKey: "ACME-12",
          cardId: "card-retry-cap",
          url: "/?task=ACME-12&card=card-retry-cap",
          kind: "card_opened",
        },
      }),
    );

    // 2. Warm click focuses existing window and posts factory:navigate
    const focus = vi.fn(async () => undefined);
    const postMessage = vi.fn();
    matchAll.mockResolvedValueOnce([{ url: "https://factory.local/", focus, postMessage }]);
    const closeNotification = vi.fn();
    let clickPromise: Promise<unknown> | undefined;
    listeners.notificationclick!({
      notification: {
        close: closeNotification,
        data: {
          taskKey: "ACME-12",
          cardId: "card-retry-cap",
          url: "/tasks/ACME-12",
          kind: "card_opened",
        },
      },
      waitUntil: (p: Promise<unknown>) => {
        clickPromise = p;
      },
    });
    await clickPromise;

    expect(closeNotification).toHaveBeenCalled();
    expect(focus).toHaveBeenCalled();
    expect(postMessage).toHaveBeenCalledWith({
      type: "factory:navigate",
      taskKey: "ACME-12",
      cardId: "card-retry-cap",
      url: "/?task=ACME-12&card=card-retry-cap",
    });
    expect(openWindow).not.toHaveBeenCalled();

    // 3. Cold click (no app window open) with daemon /tasks/<KEY> URL preserves task and cardId
    matchAll.mockResolvedValueOnce([]);
    let coldPromise: Promise<unknown> | undefined;
    listeners.notificationclick!({
      notification: {
        close: vi.fn(),
        data: {
          taskKey: "ACME-12",
          cardId: "card-retry-cap",
          url: "/tasks/ACME-12",
          kind: "card_opened",
        },
      },
      waitUntil: (p: Promise<unknown>) => {
        coldPromise = p;
      },
    });
    await coldPromise;
    expect(openWindow).toHaveBeenCalledWith(
      "https://factory.local/?task=ACME-12&card=card-retry-cap",
    );
  });
});

describe("VAPID PushManager and localhost WS notification client", () => {
  it("converts base64url VAPID keys and parses /tasks/<KEY> navigation URLs", () => {
    const bytes = urlBase64ToUint8Array("BPv_EA");
    expect(bytes).toBeInstanceOf(Uint8Array);
    expect(Array.from(bytes)).toEqual([0x04, 0xfb, 0xff, 0x10]);

    expect(
      parseNotificationNavigation({ url: "https://factory.local/tasks/ACME-12?card=card-retry-cap" }),
    ).toEqual({
      taskKey: "ACME-12",
      cardId: "card-retry-cap",
    });
  });

  it("subscribes, verifies server test push delivery counts, and preserves endpoint on failed disable", async () => {
    mockNotificationApi("default", "granted");
    Object.defineProperty(window, "PushManager", { configurable: true, value: class {} });

    const unsubscribe = vi.fn(async () => true);
    let activeSubscription: PushSubscription | null = null;
    const mockSub = {
      endpoint: "https://push.example.test/sub/123",
      toJSON: () => ({
        endpoint: "https://push.example.test/sub/123",
        keys: { p256dh: "p256dh-key-val", auth: "auth-key-val" },
      }),
      unsubscribe: vi.fn(async () => {
        activeSubscription = null;
        return unsubscribe();
      }),
    } as unknown as PushSubscription;

    const subscribe = vi.fn(async () => {
      activeSubscription = mockSub;
      return mockSub;
    });
    const getSubscription = vi.fn(async () => activeSubscription);
    const sw = mockServiceWorker({
      pushManager: { subscribe, getSubscription } as unknown as PushManager,
      showNotification: vi.fn(async () => undefined),
    });

    let testResponse = { ok: true, sent: 1, failed: 0 };
    let failDeleteOnce = true;

    const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      if (url === "/api/push/vapid-key") {
        return new Response(
          JSON.stringify({ publicKey: "BPv_EA", subject: "mailto:ops@example.com" }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url === "/api/push/test") {
        return new Response(JSON.stringify(testResponse), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url === "/api/push/subscribe" && method === "DELETE" && failDeleteOnce) {
        failDeleteOnce = false;
        return new Response(JSON.stringify({ error: "daemon busy" }), {
          status: 503,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }) as unknown as typeof fetch;

    const enabled = await enableNotifications({
      fetchImpl,
      location: { protocol: "https:", hostname: "factory.example" },
    });
    expect(sw.register).toHaveBeenCalledWith("/sw.js");
    expect(enabled.mode).toBe("web-push");
    expect(enabled.endpoint).toBe("https://push.example.test/sub/123");

    // Delivery count sent > 0 succeeds
    await expect(sendTestNotification(enabled, { fetchImpl })).resolves.toBeUndefined();

    // Delivery count sent === 0 rejects even on HTTP 200
    testResponse = { ok: true, sent: 0, failed: 1 };
    await expect(sendTestNotification(enabled, { fetchImpl })).rejects.toThrow(
      /0 sent, 1 failed/,
    );

    // Failed DELETE preserves browser subscription and endpoint for retry
    await expect(disableNotifications({ fetchImpl })).rejects.toThrow(/daemon busy/);
    expect(unsubscribe).not.toHaveBeenCalled();
    expect((await getNotificationStatus()).mode).toBe("web-push");

    // Retry succeeds and removes browser subscription
    const disabled = await disableNotifications({ fetchImpl });
    expect(unsubscribe).toHaveBeenCalledTimes(1);
    expect(disabled.mode).toBe("off");
  });

  it("rolls back incomplete browser subscriptions and reports Web Push errors on HTTPS instead of falling back to local mode", async () => {
    mockNotificationApi("granted", "granted");
    Object.defineProperty(window, "PushManager", { configurable: true, value: class {} });

    let activeSubscription: PushSubscription | null = null;
    const unsubscribe = vi.fn(async () => {
      activeSubscription = null;
      return true;
    });
    const mockSub = {
      endpoint: "https://push.example.test/sub/rollback",
      toJSON: () => ({
        endpoint: "https://push.example.test/sub/rollback",
        keys: { p256dh: "p256dh-val", auth: "auth-val" },
      }),
      unsubscribe,
    } as unknown as PushSubscription;

    mockServiceWorker({
      pushManager: {
        getSubscription: vi.fn(async () => activeSubscription),
        subscribe: vi.fn(async () => {
          activeSubscription = mockSub;
          return mockSub;
        }),
      } as unknown as PushManager,
      showNotification: vi.fn(async () => undefined),
    });

    const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input) === "/api/push/vapid-key") {
        return new Response(JSON.stringify({ publicKey: "BPv_EA" }), { status: 200 });
      }
      return new Response(JSON.stringify({ error: "storage failed" }), { status: 500 });
    }) as unknown as typeof fetch;

    // On HTTPS: rejects, rolls back browser subscription, does NOT switch to local
    await expect(
      enableNotifications({
        fetchImpl,
        location: { protocol: "https:", hostname: "factory.example" },
      }),
    ).rejects.toThrow(/storage failed/);
    expect(unsubscribe).toHaveBeenCalledTimes(1);
    expect((await getNotificationStatus()).mode).toBe("off");

    // On http://127.0.0.1: rolls back incomplete subscription and falls back cleanly to local
    const localStatus = await enableNotifications({
      fetchImpl,
      location: { protocol: "http:", hostname: "127.0.0.1" },
    });
    expect(unsubscribe).toHaveBeenCalledTimes(2);
    expect(localStatus.mode).toBe("local");
    // Reload check stays local, NOT web-push
    expect((await getNotificationStatus()).mode).toBe("local");
  });

  it("resolves raw daemon WS card frames, waits for active SW, and falls back to Notification API on delivery errors", async () => {
    const { instances } = mockNotificationApi("granted", "granted");

    const showNotification = vi.fn(async () => undefined);
    const readyReg = { active: {} as ServiceWorker, showNotification };
    // Register returns installing worker (active: null), ready resolves to active worker
    mockServiceWorker(
      { active: null, showNotification: vi.fn(async () => { throw new Error("not active"); }) },
      readyReg,
    );

    const status = await enableNotifications({
      location: { protocol: "http:", hostname: "127.0.0.1" },
    });
    expect(status.mode).toBe("local");

    // Raw daemon WS frame without holder or cardId
    const rawFrame = adaptWsFrame({
      type: "event",
      event: {
        id: "ev-raw-card",
        kind: "card",
        task_key: "ACME-12",
        body: "Choose webhook retry retention window",
      },
    }) as WsEventFrame;

    // Pure payload builder does NOT guess human when holder is absent
    expect(buildWsNotificationPayload(rawFrame)).toBeNull();

    // Without resolveCard, suppressed
    expect(
      await maybeNotifyWsEvent(rawFrame, status, { visibilityState: "hidden" }),
    ).toBe(false);

    // When resolveCard returns an agent-held card, suppressed
    const agentCard: CardItem = {
      id: "card-agent-held",
      taskKey: "ACME-12",
      projectId: "proj-acme",
      title: "Internal check",
      summary: "Agent only",
      question: "Confirm?",
      kind: "review",
      holder: "agent",
      options: [],
      createdAt: "2026-01-01T00:00:00.000Z",
    };
    expect(
      await maybeNotifyWsEvent(rawFrame, status, {
        visibilityState: "hidden",
        resolveCard: async () => agentCard,
      }),
    ).toBe(false);

    // When resolveCard returns a human-held card, notifies via ready active SW with cardId link
    const humanCard: CardItem = {
      id: "card-retry-cap",
      taskKey: "ACME-12",
      projectId: "proj-acme",
      title: "Choose webhook retry retention window",
      summary: "Select retry window",
      question: "How long?",
      kind: "decision",
      holder: "person",
      options: [],
      createdAt: "2026-01-01T00:00:00.000Z",
    };
    expect(
      await maybeNotifyWsEvent(rawFrame, status, {
        visibilityState: "visible",
        resolveCard: async () => humanCard,
      }),
    ).toBe(false);
    expect(showNotification).not.toHaveBeenCalled();

    expect(
      await maybeNotifyWsEvent(rawFrame, status, {
        visibilityState: "hidden",
        resolveCard: async () => humanCard,
      }),
    ).toBe(true);
    expect(showNotification).toHaveBeenCalledWith(
      "Choose webhook retry retention window",
      expect.objectContaining({
        tag: "card:card-retry-cap",
        data: expect.objectContaining({
          taskKey: "ACME-12",
          cardId: "card-retry-cap",
          url: "/?task=ACME-12&card=card-retry-cap",
        }),
      }),
    );

    // If SW showNotification rejects, falls back cleanly to window Notification API without throwing
    showNotification.mockRejectedValueOnce(new Error("SW showNotification failed"));
    const mergedFrame: WsEventFrame = {
      type: "event",
      event: {
        id: "ev-merged",
        kind: "merged",
        summary: "Merged ACME-12",
        taskKey: "ACME-12",
        createdAt: "2026-01-01T00:00:00.000Z",
      },
    };
    expect(
      await maybeNotifyWsEvent(mergedFrame, status, { visibilityState: "hidden" }),
    ).toBe(true);
    expect(instances).toHaveLength(1);
    expect(instances[0]!.title).toBe("ACME-12: Merged");
  });

  it("detects iOS Safari outside standalone mode", () => {
    expect(
      isIosNonStandalone(
        {
          userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15",
          platform: "iPhone",
          maxTouchPoints: 5,
          standalone: false,
        },
        { matchMedia: () => ({ matches: false }) as MediaQueryList },
      ),
    ).toBe(true);

    expect(
      isIosNonStandalone(
        {
          userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15",
          platform: "iPhone",
          maxTouchPoints: 5,
          standalone: true,
        },
        { matchMedia: () => ({ matches: true }) as MediaQueryList },
      ),
    ).toBe(false);
  });
});

describe("Workspace Notifications UI and click routing", () => {
  function renderWorkspace() {
    const client = new FactoryClient({ demo: true });
    const queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false, refetchOnWindowFocus: false },
      },
    });
    return {
      client,
      queryClient,
      ...render(<App client={client} queryClient={queryClient} />),
    };
  }

  it("shows iOS non-standalone hint and supports Enable, Send test, and Disable in the header popover", async () => {
    mockNotificationApi("default", "granted");
    const showNotification = vi.fn(async () => undefined);
    mockServiceWorker({ showNotification });

    Object.defineProperty(navigator, "userAgent", {
      configurable: true,
      value: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15",
    });
    Object.defineProperty(navigator, "standalone", {
      configurable: true,
      value: false,
    });

    renderWorkspace();
    await screen.findByRole("heading", { name: "2 cards need you" });

    fireEvent.click(screen.getByRole("button", { name: "Notifications" }));

    expect(await screen.findByText("Off")).toBeInTheDocument();
    expect(
      screen.getByText("Add to Home Screen to enable iOS push notifications"),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Enable" }));
    expect(await screen.findByText("Local notifications active")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Send test" }));
    await waitFor(() => {
      expect(showNotification).toHaveBeenCalledWith(
        "pi-factory test notification",
        expect.objectContaining({ tag: "pi-factory-test" }),
      );
    });

    fireEvent.click(screen.getByRole("button", { name: "Disable" }));
    expect(await screen.findByText("Off")).toBeInTheDocument();
  });

  it("opens Task Dashboard from /tasks/<KEY>?card=<ID>, switches from Checks to Overview once and scrolls after mount, and exits full-screen console zoom", async () => {
    mockNotificationApi("granted", "granted");
    const sw = mockServiceWorker({ showNotification: vi.fn(async () => undefined) });
    const scrollSpy = vi.fn();
    Element.prototype.scrollIntoView = scrollSpy;

    window.history.replaceState({}, "", "/tasks/ACME-12?card=card-retry-cap");
    const { queryClient } = renderWorkspace();

    const dashboard = await screen.findByRole("article", { name: "Task ACME-12" });
    expect(dashboard).toBeInTheDocument();
    await waitFor(() => {
      expect(
        dashboard.querySelector('[data-card-id="card-retry-cap"][data-highlighted="true"]'),
      ).not.toBeNull();
    });

    // Switch to Checks tab so the card is unmounted
    fireEvent.click(screen.getByRole("tab", { name: /Checks/ }));
    expect(screen.getByRole("tab", { name: /Checks/ })).toHaveAttribute("aria-selected", "true");

    // Zoom the desktop thread console to full screen
    const zoomBtn = screen.getByRole("button", { name: /Expand thread console|Maximize|Zoom/i });
    fireEvent.click(zoomBtn);

    scrollSpy.mockClear();

    // New notification for the same card exits full-screen zoom, switches back to Overview, and scrolls after mount
    act(() => {
      sw.dispatchMessage({
        type: "factory:navigate",
        taskKey: "ACME-12",
        cardId: "card-retry-cap",
        url: "/?task=ACME-12&card=card-retry-cap",
      });
    });

    await waitFor(() => {
      expect(screen.getByRole("tab", { name: /Overview/ })).toHaveAttribute("aria-selected", "true");
    });
    await waitFor(() => {
      expect(scrollSpy).toHaveBeenCalledTimes(1);
    });
    // Console is no longer zoomed
    expect(
      screen.getByRole("button", { name: /Expand thread console|Maximize|Zoom/i }),
    ).toBeInTheDocument();

    // Switching back to Checks and refreshing task detail does NOT bounce back to Overview
    fireEvent.click(screen.getByRole("tab", { name: /Checks/ }));
    expect(screen.getByRole("tab", { name: /Checks/ })).toHaveAttribute("aria-selected", "true");

    act(() => {
      const existing = queryClient.getQueryData(factoryQueryKeys.taskDetail("demo", "ACME-12"));
      if (existing && typeof existing === "object") {
        queryClient.setQueryData(factoryQueryKeys.taskDetail("demo", "ACME-12"), { ...existing });
      }
    });
    expect(screen.getByRole("tab", { name: /Checks/ })).toHaveAttribute("aria-selected", "true");
  });

  it("routes a pending card-only click to the card's task even when another task is already open", async () => {
    mockNotificationApi("granted", "granted");
    const sw = mockServiceWorker({ showNotification: vi.fn(async () => undefined) });

    window.history.replaceState({}, "", "/?task=ACME-12");
    const { queryClient } = renderWorkspace();

    expect(await screen.findByRole("article", { name: "Task ACME-12" })).toBeInTheDocument();

    // Card-only click for a card not yet in bootstrap cache
    act(() => {
      sw.dispatchMessage({
        type: "factory:navigate",
        cardId: "card-deferred-nstar",
      });
    });

    // Next bootstrap refresh delivers the card on NSTAR-2
    act(() => {
      const prev = queryClient.getQueryData<BootstrapResponse>(factoryQueryKeys.bootstrap("demo"));
      if (prev) {
        queryClient.setQueryData<BootstrapResponse>(factoryQueryKeys.bootstrap("demo"), {
          ...prev,
          openCards: [
            ...prev.openCards,
            {
              id: "card-deferred-nstar",
              taskKey: "NSTAR-2",
              projectId: "proj-northstar",
              title: "Deferred approval",
              summary: "Arrived after click",
              question: "Approve?",
              kind: "approval",
              holder: "person",
              options: [],
              createdAt: "2026-12-17T18:30:00.000Z",
            },
          ],
        });
      }
    });

    expect(await screen.findByRole("article", { name: "Task NSTAR-2" })).toBeInTheDocument();
  });
});
