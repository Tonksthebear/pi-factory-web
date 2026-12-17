/* pi-factory Service Worker: Web Push and notification click navigation */

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

function extractNavTarget(data) {
  let taskKey =
    data && typeof data.taskKey === "string" && data.taskKey.trim().length > 0
      ? data.taskKey.trim()
      : undefined;
  let cardId =
    data && typeof data.cardId === "string" && data.cardId.trim().length > 0
      ? data.cardId.trim()
      : undefined;

  const rawUrl =
    data && typeof data.url === "string" && data.url.trim().length > 0
      ? data.url.trim()
      : undefined;

  if (rawUrl) {
    try {
      const parsed = new URL(rawUrl, self.location.origin);
      if (!taskKey) {
        const queryTask = parsed.searchParams.get("task");
        if (queryTask && queryTask.trim()) {
          taskKey = queryTask.trim();
        } else {
          const match = parsed.pathname.match(/^\/tasks\/([^/?#]+)/);
          if (match && match[1]) {
            taskKey = decodeURIComponent(match[1]).trim() || undefined;
          }
        }
      }
      if (!cardId) {
        const queryCard = parsed.searchParams.get("card");
        if (queryCard && queryCard.trim()) {
          cardId = queryCard.trim();
        }
      }
    } catch {
      // Ignore malformed URLs and rely on explicit taskKey/cardId fields.
    }
  }

  const params = new URLSearchParams();
  if (taskKey) {
    params.set("task", taskKey);
  }
  if (cardId) {
    params.set("card", cardId);
  }
  const query = params.toString();
  const url = query ? `/?${query}` : rawUrl || "/";

  return { taskKey, cardId, url };
}

function parsePushPayload(pushEvent) {
  if (!pushEvent.data) {
    return {
      title: "pi-factory",
      body: "New factory update",
      url: "/",
      kind: "event",
    };
  }
  try {
    const parsed = pushEvent.data.json();
    if (parsed && typeof parsed === "object") {
      const target = extractNavTarget(parsed);
      return {
        title: typeof parsed.title === "string" && parsed.title ? parsed.title : "pi-factory",
        body: typeof parsed.body === "string" ? parsed.body : "",
        tag: typeof parsed.tag === "string" ? parsed.tag : undefined,
        taskKey: target.taskKey,
        cardId: target.cardId,
        url: target.url,
        kind: typeof parsed.kind === "string" ? parsed.kind : "event",
      };
    }
  } catch {
    // Fall back to plain text payload when push data is not JSON.
  }

  const text = typeof pushEvent.data.text === "function" ? pushEvent.data.text() : "";
  return {
    title: "pi-factory",
    body: text || "New factory update",
    url: "/",
    kind: "event",
  };
}

self.addEventListener("push", (event) => {
  const payload = parsePushPayload(event);
  const options = {
    body: payload.body,
    icon: "/icons/icon-192.png",
    badge: "/icons/icon-192.png",
    data: {
      taskKey: payload.taskKey,
      cardId: payload.cardId,
      url: payload.url,
      kind: payload.kind,
    },
  };
  if (payload.tag) {
    options.tag = payload.tag;
  }
  event.waitUntil(self.registration.showNotification(payload.title, options));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const data = (event.notification && event.notification.data) || {};
  const target = extractNavTarget(data);
  const resolvedUrl = new URL(target.url, self.location.origin).href;

  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(async (windowClients) => {
      const sameOriginClient =
        windowClients.find((client) => {
          try {
            return new URL(client.url).origin === self.location.origin;
          } catch {
            return false;
          }
        }) || windowClients[0];

      if (sameOriginClient) {
        if (typeof sameOriginClient.focus === "function") {
          await sameOriginClient.focus();
        }
        sameOriginClient.postMessage({
          type: "factory:navigate",
          taskKey: target.taskKey,
          cardId: target.cardId,
          url: target.url,
        });
        return;
      }

      if (typeof self.clients.openWindow === "function") {
        await self.clients.openWindow(resolvedUrl);
      }
    }),
  );
});
