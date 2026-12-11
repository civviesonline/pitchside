/* Build replaces these tokens with a content hash and the complete public app shell.
   Never cache Supabase requests, sessions, tokens, RPC responses or other API data. */
const VERSION = __PITCHSIDE_VERSION__;
const PREFIX = "pitchside-shell-";
const CACHE = PREFIX + VERSION;
const ASSETS = __PITCHSIDE_ASSETS__;
const URLS = new Set(ASSETS);
self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) =>
        cache.addAll(
          ASSETS.map(
            (url) =>
              new Request(url, { cache: "reload", credentials: "same-origin" }),
          ),
        ),
      ),
  );
  // A replacement waits until the user chooses Update after pending scores sync.
});
self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const names = (await caches.keys()).filter((name) =>
        name.startsWith(PREFIX),
      );
      const previous = names.filter((name) => name !== CACHE).slice(-1);
      await Promise.all(
        names
          .filter((name) => name !== CACHE && !previous.includes(name))
          .map((name) => caches.delete(name)),
      );
      await self.clients.claim();
    })(),
  );
});
self.addEventListener("message", (event) => {
  if (event.data?.type === "SKIP_WAITING") self.skipWaiting();
  if (event.data?.type === "STATUS" && event.ports[0])
    event.waitUntil(
      (async () => {
        const cache = await caches.open(CACHE);
        event.ports[0].postMessage({
          version: VERSION,
          ready: Boolean(await cache.match("/index.html")),
        });
      })(),
    );
});
self.addEventListener("fetch", (event) => {
  const request = event.request,
    url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  // Navigation always uses this version's shell. Fetching a new index while old
  // scores wait to sync would otherwise bypass the explicit update guard.
  if (
    request.mode === "navigate" &&
    /^\/(?:$|(?:table|awards|teams|settings|fixture|registrations|sunday|sunday-league|tournament)\/?$|(?:match|report|lineup|team|player|follow)\/[^/]+\/?$|auth\/callback\/?$)/.test(
      url.pathname,
    )
  ) {
    event.respondWith(
      (async () => {
        const cached = await (await caches.open(CACHE)).match("/index.html");
        return cached || fetch(request);
      })(),
    );
    return;
  }
  if (
    !URLS.has(url.pathname) &&
    !/^\/(?:_expo\/static\/|assets\/)/.test(url.pathname)
  )
    return;
  event.respondWith(
    (async () => {
      const current = await caches.open(CACHE),
        cached = await current.match(url.pathname);
      if (cached) return cached;
      // The preceding version remains available to tabs with older lazy chunks.
      for (const name of (await caches.keys()).filter((name) =>
        name.startsWith(PREFIX),
      )) {
        const old = await (await caches.open(name)).match(url.pathname);
        if (old) return old;
      }
      return fetch(request);
    })(),
  );
});
