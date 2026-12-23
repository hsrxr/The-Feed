const CACHE = "the-feed-app-v2";
const STATIC = [
  "/",
  "/manifest.webmanifest",
  "/icon-192.png",
  "/icon-512.png",
  "/live-client.js",
  "/live-bootstrap.js",
];
self.addEventListener("install", event =>
  event.waitUntil(caches.open(CACHE).then(c => c.addAll(STATIC)))
);
self.addEventListener("activate", event =>
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys())
        if (key.startsWith("the-feed-app-") && key !== CACHE)
          await caches.delete(key);
      await self.clients.claim();
    })()
  )
);
self.addEventListener("fetch", event => {
  const u = new URL(event.request.url);
  if (
    event.request.method !== "GET" ||
    u.origin !== location.origin ||
    (!STATIC.includes(u.pathname) &&
      u.pathname !== "/api/feed" &&
      !event.request.mode.includes("navigate"))
  )
    return;
  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE);
      try {
        const response = await fetch(event.request);
        if (response.headers.has("X-Feed-Private") || response.status === 401 || response.redirected) {
          await cache.delete(event.request);
        } else if (response.ok && (STATIC.includes(u.pathname) || u.pathname === "/api/feed")) {
          await cache.put(event.request, response.clone());
        }
        return response;
      } catch {
        const saved =
          (await cache.match(event.request)) ??
          (event.request.mode === "navigate" ? await cache.match("/") : null);
        if (!saved) return Response.error();
        if (u.pathname !== "/api/feed") return saved;
        const headers = new Headers(saved.headers);
        headers.set("X-Feed-Offline", "1");
        return new Response(saved.body, { status: saved.status, headers });
      }
    })()
  );
});
