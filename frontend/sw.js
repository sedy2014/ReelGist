/* ── ReelGist Service Worker ── */
const CACHE_NAME = "reelgist-v8"; // bump whenever frontend files change
const SHELL = ["/", "/index.html", "/app.js", "/style.css", "/manifest.json"];

self.addEventListener("install", event => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache => cache.addAll(SHELL))
  );
  self.skipWaiting();
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", event => {
  // Always hit network directly for API calls
  if (event.request.url.includes("/api/")) {
    event.respondWith(fetch(event.request));
    return;
  }
  // Network-first for shell assets so updates appear immediately, with cache fallback offline
  event.respondWith(
    fetch(event.request)
      .then(res => {
        if (res && res.ok && event.request.method === "GET") {
          const copy = res.clone();
          caches.open(CACHE_NAME).then(cache => cache.put(event.request, copy));
        }
        return res;
      })
      .catch(() => caches.match(event.request))
  );
});

