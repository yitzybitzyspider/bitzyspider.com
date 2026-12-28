// HQ service worker. Scope: /hq/. Job: let the app open with no network.
// Network first for everything it handles, so an online phone always runs the newest code;
// the cache is only the fallback. It never touches cross-origin requests, so nothing from
// Supabase (cards, tokens) is ever stored here. The last deck is kept by the page itself.
// It also shows the two phone notifications (D-018, D-064); a push carries no card content.
"use strict";
// The shell is the ink page, which is /hq/ (issue #172): its scripts and the pictures its markup and its living scenes name. Card faces
// and portraits are cached the first time they are drawn. A new cache name drops the old deck's shell on activate.
var CACHE = "hq-shell-v5";
var SHELL = ["./", "config.js", "auth.js", "agents.js", "vendor/supabase-2.45.4.js",
             "ink/map.js", "ink/store.js", "ink/flow.js", "ink/demo.js", "ink/pages.js", "ink/living.js", "ink/app.js",
             "ink/assets/field.webp", "ink/assets/paper.webp", "ink/assets/deckback.webp", "ink/assets/seal.webp", "ink/assets/plate.webp",
             "ink/assets/stroke1.webp", "ink/assets/stroke2.webp", "ink/assets/stroke3.webp", "ink/assets/tower.webp",
             "ink/assets/calendar.webp", "ink/assets/fonts/YujiBoku-latin.woff2", "ink/assets/living/birds.webp", "ink/assets/living/deer.webp",
             "ink/assets/living/heron.webp", "ink/assets/living/fox.webp", "ink/assets/living/ripple.webp",
             "ink/assets/living/foot.webp", "ink/assets/living/moon.webp", "ink/assets/living/heart.webp",
             "manifest.webmanifest", "icons/icon-192.png", "icons/icon-512.png", "icons/maskable-512.png", "icons/apple-touch-180.png"];

self.addEventListener("install", function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(SHELL); }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener("activate", function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k.indexOf("hq-shell-") === 0 && k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
self.addEventListener("fetch", function (e) {
  var req = e.request, url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== self.location.origin || url.pathname.indexOf("/hq/") !== 0) return;
  e.respondWith(
    fetch(req).then(function (res) {
      if (res && res.ok && res.type === "basic") { var copy = res.clone(); caches.open(CACHE).then(function (c) { c.put(url.pathname, copy); }); }
      return res;
    }).catch(function () {
      // Offline: same file regardless of query string; a navigation falls back to the page itself.
      return caches.match(url.pathname).then(function (hit) { return hit || (req.mode === "navigate" ? caches.match("/hq/") : Response.error()); });
    })
  );
});

// Only the two fixed messages are ever shown; anything else becomes a generic line, and a tap only ever opens /hq/.
var PUSH_TEXT = ["HQ: today's plan is ready", "HQ: warden red"];
self.addEventListener("push", function (e) {
  var body = "HQ: something needs a look";
  try { var d = e.data && e.data.json(); if (d && PUSH_TEXT.indexOf(d.body) >= 0) body = d.body; } catch (err) {}
  e.waitUntil(self.registration.showNotification("HQ", { body: body, icon: "icons/icon-192.png", tag: "hq", data: { url: "/hq/" } }));
});
self.addEventListener("notificationclick", function (e) {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(function (list) {
    for (var i = 0; i < list.length; i++) {
      if (new URL(list[i].url).pathname.indexOf("/hq/") === 0 && list[i].focus) return list[i].focus();
    }
    return self.clients.openWindow("/hq/");
  }));
});
