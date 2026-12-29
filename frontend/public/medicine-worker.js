// Only the generic offline page is cached. Never store reports, account pages or API responses.
const cacheName = "pulsequire-offline-v2";
self.addEventListener("install", event => {
  event.waitUntil(caches.open(cacheName).then(cache => cache.add("/offline.html")).then(() => self.skipWaiting()));
});
self.addEventListener("activate", event => event.waitUntil(Promise.all([caches.delete("medibridge-offline-v1"), self.clients.claim()])));
self.addEventListener("fetch", event => {
  if (event.request.mode === "navigate" && new URL(event.request.url).origin === self.location.origin) {
    event.respondWith(fetch(event.request).catch(() => caches.match("/offline.html")));
  }
});
self.addEventListener("push", event => {
  const kind = event.data?.text();
  const test = kind === "test";
  const refill = kind === "refill" || kind === "both";
  const body = kind === "both" ? "Open PulseQuire to review your schedule and supplies."
    : refill ? "Open PulseQuire to review your supplies."
    : test ? "Test notification received. Tap to open PulseQuire."
    : "Open PulseQuire to review your schedule.";
  event.waitUntil(self.registration.showNotification(test ? "PulseQuire test" : "PulseQuire check-in", {
    body,
    icon: "/bridge-192.png", tag: test ? "pulsequire-test" : refill ? "pulsequire-supply" : "medibridge-check-in"
  }).catch(async () => {
    await fetch("/api/monitoring", {
      method: "POST",
      body: "push_display",
      credentials: "omit",
      referrerPolicy: "no-referrer",
    }).catch(() => {});
  }));
});
self.addEventListener("notificationclick", event => {
  event.notification.close();
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({type:"window", includeUncontrolled:true});
    const app = windows.find(client => new URL(client.url).pathname === "/");
    if (app) {
      await app.focus();
      app.postMessage("open-medicines");
      return;
    }
    return self.clients.openWindow("/?view=medicines");
  })());
});
