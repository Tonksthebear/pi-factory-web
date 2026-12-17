import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import vm from "node:vm";
import { QueryClient } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildWsNotificationPayload,
  disableNotifications,
  enableNotifications,
  FactoryClient,
  getNotificationStatus,
  isIosNonStandalone,
  maybeNotifyWsEvent,
  sendTestNotification,
  urlBase64ToUint8Array,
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
  const instances: Array<{ title: string; options?: NotificationOptions; close: ReturnType<typeof vi.fn> }> = [];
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

function mockServiceWorker(registration: Partial<ServiceWorkerRegistration> | null) {
  const listeners = new Map<string, Set<EventListener>>();
  const swContainer = {
    register: vi.fn(async () => registration as ServiceWorkerRegistration),
    getRegistration: vi.fn(async () => registration as ServiceWorkerRegistration | undefined),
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

afterEach(() => {
  vi.restoreAllMocks();
  restoreGlobals();
});

describe("PWA assets, manifest, and Service Worker", () => {
  it("ships valid local PNG icons with exact dimensions and zero external CDN URLs", () => {
    const iconSpecs: Array<[string, number, number]> = [
      ["public/icons/apple-touch-icon.png", 180, 180],
      ["public/icons/icon-192.png", 192, 192],
      ["public/icons/icon-512.png", 512, 512],
    ];
    const pngSig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

    for (const [relPath, expectedW, expectedH] of iconSpecs) {
      const buf = readFileSync(resolve(process.cwd(), relPath));
      expect(buf.subarray(0, 8).equals(pngSig), `${relPath} has valid PNG signature`).toBe(true);
      expect(buf.readUInt32BE(16)).toBe(expectedW);
      expect(buf.readUInt32BE(20)).toBe(expectedH);
    }

    const html = readFileSync(resolve(process.cwd(), "index.html"), "utf8");
    expect(html).toContain('name="apple-mobile-web-app-capable" content="yes"');
    expect(html).toContain('name="apple-mobile-web-app-status-bar-style" content="black-translucent"');
    expect(html).toContain('rel="apple-touch-icon" sizes="180x180" href="/icons/apple-touch-icon.png"');
    expect(html).toContain('rel="manifest" href="/manifest.webmanifest"');
    expect(html).not.toMatch(/https?:\/\//i);

    const manifestRaw = readFileSync(resolve(process.cwd(), "public/manifest.webmanifest"), "utf8");
    expect(manifestRaw).not.toMatch(/https?:\/\//i);
    const manifest = JSON.parse(manifestRaw) as {
      display: string;
      start_url: string;
      icons: Array<{ src: string; sizes: string; type: string }>;
    };
    expect(manifest.display).toBe("standalone");
    expect(manifest.start_url).toBe("/");
    expect(manifest.icons).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }),
        expect.objectContaining({ src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" }),
      ]),
    );
  });

  it("handles push and notificationclick events in public/sw.js", async () => {
    const swSource = readFileSync(resolve(process.cwd(), "public/sw.js"), "utf8");
    expect(swSource).not.toMatch(/https?:\/\//i);

    const listeners: Record<string, (event: unknown) => void> = {};
    const showNotification = vi.fn(async () => undefined);
    const openWindow = vi.fn(async () => undefined);
    const matchAll = vi.fn<() => Promise<Array<{ url: string; focus: () => Promise<void>; postMessage: (msg: unknown) => void }>>>();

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

    // 1. push event displays notification with title, body, tag, and data
    let pushPromise: Promise<unknown> | undefined;
    listeners.push!({
      data: {
        json: () => ({
          title: "ACME-12 needs you",
          body: "Choose retry retention window",
          tag: "card:card-1",
          taskKey: "ACME-12",
          cardId: "card-1",
          url: "/?task=ACME-12&card=card-1",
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
        tag: "card:card-1",
        data: {
          taskKey: "ACME-12",
          cardId: "card-1",
          url: "/?task=ACME-12&card=card-1",
          kind: "card_opened",
        },
      }),
    );

    // 2. notificationclick focuses existing window and posts factory:navigate
    const focus = vi.fn(async () => undefined);
    const postMessage = vi.fn();
    matchAll.mockResolvedValueOnce([
      { url: "https://factory.local/", focus, postMessage },
    ]);
    const closeNotification = vi.fn();
    let clickPromise: Promise<unknown> | undefined;
    listeners.notificationclick!({
      notification: {
        close: closeNotification,
        data: {
          taskKey: "ACME-12",
          cardId: "card-1",
          url: "/?task=ACME-12&card=card-1",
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
      cardId: "card-1",
      url: "/?task=ACME-12&card=card-1",
    });
    expect(openWindow).not.toHaveBeenCalled();

    // 3. notificationclick opens a new window when no client is open
    matchAll.mockResolvedValueOnce([]);
    let openPromise: Promise<unknown> | undefined;
    listeners.notificationclick!({
      notification: {
        close: vi.fn(),
        data: {
          taskKey: "ACME-14",
          url: "/?task=ACME-14",
        },
      },
      waitUntil: (p: Promise<unknown>) => {
        openPromise = p;
      },
    });
    await openPromise;
    expect(openWindow).toHaveBeenCalledWith("https://factory.local/?task=ACME-14");
  });
});

describe("VAPID PushManager and localhost WS notification client", () => {
  it("converts base64url VAPID public keys to Uint8Array", () => {
    // base64url for bytes [0x04, 0xfb, 0xff, 0x10] -> "BPv_EA"
    const bytes = urlBase64ToUint8Array("BPv_EA");
    expect(bytes).toBeInstanceOf(Uint8Array);
    expect(Array.from(bytes)).toEqual([0x04, 0xfb, 0xff, 0x10]);
  });

  it("subscribes, sends server test push, and unsubscribes via PushManager + VAPID", async () => {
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

    const fetchCalls: Array<{ url: string; method: string; body?: string }> = [];
    const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      fetchCalls.push({ url, method, body: typeof init?.body === "string" ? init.body : undefined });
      if (url === "/api/push/vapid-key") {
        return new Response(JSON.stringify({ publicKey: "BPv_EA", subject: "mailto:ops@example.com" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }) as unknown as typeof fetch;

    const enabled = await enableNotifications({ fetchImpl });
    expect(sw.register).toHaveBeenCalledWith("/sw.js");
    expect(subscribe).toHaveBeenCalledWith({
      userVisibleOnly: true,
      applicationServerKey: expect.any(Uint8Array),
    });
    expect(enabled.mode).toBe("web-push");
    expect(enabled.endpoint).toBe("https://push.example.test/sub/123");

    expect(fetchCalls).toEqual([
      { url: "/api/push/vapid-key", method: "GET", body: undefined },
      {
        url: "/api/push/subscribe",
        method: "POST",
        body: JSON.stringify({
          endpoint: "https://push.example.test/sub/123",
          keys: { p256dh: "p256dh-key-val", auth: "auth-key-val" },
        }),
      },
    ]);

    await sendTestNotification(enabled, { fetchImpl });
    expect(fetchCalls[2]).toEqual({
      url: "/api/push/test",
      method: "POST",
      body: JSON.stringify({ endpoint: "https://push.example.test/sub/123" }),
    });

    const disabled = await disableNotifications({ fetchImpl });
    expect(unsubscribe).toHaveBeenCalled();
    expect(disabled.mode).toBe("off");
    expect(fetchCalls[3]).toEqual({
      url: "/api/push/subscribe",
      method: "DELETE",
      body: JSON.stringify({ endpoint: "https://push.example.test/sub/123" }),
    });
  });

  it("falls back cleanly to localhost WS notifications when PushManager is unavailable or rejected", async () => {
    mockNotificationApi("granted", "granted");
    const showNotification = vi.fn(async () => undefined);
    mockServiceWorker({
      pushManager: {
        getSubscription: vi.fn(async () => null),
        subscribe: vi.fn(async () => {
          throw new DOMException("Push unavailable on plain HTTP", "NotAllowedError");
        }),
      } as unknown as PushManager,
      showNotification,
    });

    const fetchImpl = vi.fn(async () => {
      return new Response(JSON.stringify({ publicKey: "BPv_EA" }), { status: 200 });
    }) as unknown as typeof fetch;

    const status = await enableNotifications({ fetchImpl });
    expect(status.mode).toBe("local");

    // Re-checking status preserves local mode from localStorage
    const restored = await getNotificationStatus();
    expect(restored.mode).toBe("local");

    const humanCardEvent: WsEventFrame = {
      type: "event",
      event: {
        id: "ev-1",
        kind: "card_opened",
        holder: "person",
        title: "Choose retry window",
        summary: "Select retention window for ACME-12",
        taskKey: "ACME-12",
        cardId: "card-1",
        createdAt: "2026-01-01T00:00:00.000Z",
      },
    };

    // Visible tab -> suppressed
    expect(
      await maybeNotifyWsEvent(humanCardEvent, status, { visibilityState: "visible" }),
    ).toBe(false);
    expect(showNotification).not.toHaveBeenCalled();

    // Hidden tab -> fires via Service Worker showNotification
    expect(
      await maybeNotifyWsEvent(humanCardEvent, status, { visibilityState: "hidden" }),
    ).toBe(true);
    expect(showNotification).toHaveBeenCalledWith(
      "Choose retry window",
      expect.objectContaining({
        body: "Select retention window for ACME-12",
        tag: "card:card-1",
        data: expect.objectContaining({
          taskKey: "ACME-12",
          cardId: "card-1",
          url: "/?task=ACME-12&card=card-1",
        }),
      }),
    );

    // Agent-held card_opened -> ignored
    const agentCardEvent: WsEventFrame = {
      type: "event",
      event: {
        id: "ev-2",
        kind: "card_opened",
        holder: "delegate",
        title: "Internal check",
        summary: "Delegate only",
        taskKey: "ACME-12",
        cardId: "card-internal",
        createdAt: "2026-01-01T00:00:00.000Z",
      },
    };
    expect(buildWsNotificationPayload(agentCardEvent)).toBeNull();
    expect(
      await maybeNotifyWsEvent(agentCardEvent, status, { visibilityState: "hidden" }),
    ).toBe(false);

    // gate_failed and merged events fire when hidden
    const gateFailed: WsEventFrame = {
      type: "event",
      event: {
        id: "ev-3",
        kind: "gate_failed",
        summary: "Unit tests failed on ACME-14",
        taskKey: "ACME-14",
        createdAt: "2026-01-01T00:00:00.000Z",
      },
    };
    expect(
      await maybeNotifyWsEvent(gateFailed, status, { visibilityState: "hidden" }),
    ).toBe(true);
    expect(showNotification).toHaveBeenLastCalledWith(
      "ACME-14: Gate failed",
      expect.objectContaining({ body: "Unit tests failed on ACME-14" }),
    );

    const merged: WsEventFrame = {
      type: "event",
      event: {
        id: "ev-4",
        kind: "merged",
        summary: "Merged ACME-12 to main",
        taskKey: "ACME-12",
        createdAt: "2026-01-01T00:00:00.000Z",
      },
    };
    expect(await maybeNotifyWsEvent(merged, status, { visibilityState: "hidden" })).toBe(true);
    expect(showNotification).toHaveBeenLastCalledWith(
      "ACME-12: Merged",
      expect.objectContaining({ body: "Merged ACME-12 to main" }),
    );

    // Explicit test notification fires even when tab is visible
    showNotification.mockClear();
    await sendTestNotification(status);
    expect(showNotification).toHaveBeenCalledWith(
      "pi-factory test notification",
      expect.objectContaining({ tag: "pi-factory-test" }),
    );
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
    return render(<App client={client} queryClient={queryClient} />);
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

  it("opens Task Dashboard and highlights the target card from query params and factory:navigate SW messages", async () => {
    mockNotificationApi("granted", "granted");
    const sw = mockServiceWorker({ showNotification: vi.fn(async () => undefined) });

    window.history.replaceState({}, "", "/?task=ACME-12&card=card-retry-cap");
    renderWorkspace();

    const dashboard = await screen.findByRole("article", { name: "Task ACME-12" });
    expect(dashboard).toBeInTheDocument();
    await waitFor(() => {
      const highlighted = dashboard.querySelector(
        '[data-card-id="card-retry-cap"][data-highlighted="true"]',
      );
      expect(highlighted).not.toBeNull();
    });

    // Clicking a Service Worker notification navigates to another task/card live
    act(() => {
      sw.dispatchMessage({
        type: "factory:navigate",
        taskKey: "NSTAR-2",
        cardId: "card-print-layout",
        url: "/?task=NSTAR-2&card=card-print-layout",
      });
    });

    const nextDashboard = await screen.findByRole("article", { name: "Task NSTAR-2" });
    expect(nextDashboard).toBeInTheDocument();
    await waitFor(() => {
      const highlighted = nextDashboard.querySelector(
        '[data-card-id="card-print-layout"][data-highlighted="true"]',
      );
      expect(highlighted).not.toBeNull();
    });
  });
});
