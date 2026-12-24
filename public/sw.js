// Needed to install the app on a phone. It keeps only the app's own files, never a paper or an answer.
const NAME = "qra-4", FILES = ["/", "/style.css", "/app.js", "/live.js", "/classic.js", "/mic.js", "/icon-192.png"];
self.addEventListener("install", (e) => e.waitUntil(caches.open(NAME).then((c) => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener("activate", (e) => e.waitUntil(caches.keys().then((all) => Promise.all(all.filter((n) => n !== NAME).map((n) => caches.delete(n)))).then(() => self.clients.claim())));
self.addEventListener("fetch", (e) => {
  const path = new URL(e.request.url).pathname;
  if (e.request.method === "GET" && new URL(e.request.url).origin === location.origin && FILES.includes(path))
    e.respondWith(fetch(e.request).then((r) => { const copy = r.clone(); caches.open(NAME).then((c) => c.put(e.request, copy)); return r; }).catch(() => caches.match(e.request)));
});
