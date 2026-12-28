// HQ push: subscribe control and service worker handlers, no browser: node tests/hq-push.js
"use strict";
const fs = require("fs"), path = require("path"), vm = require("vm");
const P = require("../hq/classic/push.js");
let failed = 0;
const ok = (name, cond, extra) => { console.log((cond ? "pass " : "FAIL ") + name + (cond || extra === undefined ? "" : "  -> " + JSON.stringify(extra))); if (!cond) failed++; };
const KEY = "BMGcGVuGWBwBBsNedYyhEkE3_yPFqVMaOLaMwLWJA9pAlj_A6WQOHnn1toxTYT-GlnR1Mx3T_iALgAti8IEd71A";

function env(o) {
  o = o || {};
  const rows = [], asked = { n: 0 }, subscribed = [];
  const sub = { toJSON: () => ({ endpoint: "https://push.test/abc", keys: { p256dh: "pk", auth: "au" } }) };
  const reg = { pushManager: {
    getSubscription: async () => o.existing ? sub : null,
    subscribe: async (opts) => { subscribed.push(opts); if (o.subscribeFails) throw new Error("AbortError"); return sub; } } };
  const N = { permission: o.permission || "default", requestPermission: async () => { asked.n++; N.permission = o.answer || "granted"; return N.permission; } };
  const sb = { from: (t) => ({ insert: async (r) => { rows.push({ t, r }); return o.dup ? { error: { code: "23505", message: "dup" } } : (o.dbFails ? { error: { code: "42501", message: "denied" } } : { error: null }); } }) };
  const win = o.unsupported ? {} : { Notification: N, PushManager: function () {}, navigator: { serviceWorker: { ready: Promise.resolve(reg) } } };
  return { push: P.make({ win, sb, vapidKey: KEY }), rows, asked, subscribed, N };
}

(async function () {
  // ----- permission_denied_message -----
  let e = env({ permission: "denied" });
  ok("blocked before asking: the label says so", (await e.push.state()) === "blocked" && P.LABELS.blocked === "Notifications blocked in Settings");
  ok("blocked: tapping never asks again and never subscribes (no loop)", (await e.push.enable()) === "blocked" && (await e.push.enable()) === "blocked" && e.asked.n === 0 && e.subscribed.length === 0 && e.rows.length === 0);
  e = env({ answer: "denied" });
  ok("denied at the prompt: blocked, asked once, nothing stored", (await e.push.enable()) === "blocked" && e.asked.n === 1 && e.rows.length === 0);
  e = env({ answer: "default" });
  ok("prompt dismissed: back to off, nothing stored", (await e.push.enable()) === "off" && e.rows.length === 0);
  ok("no push support (not on the Home Screen): says how to get it", (await env({ unsupported: true }).push.state()) === "unsupported" && /Home Screen/.test(P.LABELS.unsupported));

  // ----- subscribe_stores_row -----
  e = env();
  ok("off until tapped", (await e.push.state()) === "off" && P.LABELS.off === "Turn on notifications");
  const st = await e.push.enable();
  ok("tap: asks, subscribes visibly with the VAPID key, stores exactly the row", st === "on" && e.asked.n === 1 && e.subscribed.length === 1 && e.subscribed[0].userVisibleOnly === true
     && e.subscribed[0].applicationServerKey instanceof Uint8Array && e.subscribed[0].applicationServerKey.length === 65 && e.subscribed[0].applicationServerKey[0] === 4
     && JSON.stringify(e.rows) === JSON.stringify([{ t: "push_subscriptions", r: { endpoint: "https://push.test/abc", p256dh: "pk", auth: "au" } }]), e.rows);
  e = env({ dup: true, permission: "granted" });
  ok("already stored (unique endpoint): still on", (await e.push.enable()) === "on");
  ok("granted and subscribed: shows on", (await env({ permission: "granted", existing: true }).push.state()) === "on");
  ok("a database refusal shows as failed, not on", (await env({ dbFails: true }).push.enable()) === "failed");
  ok("a subscribe error shows as failed", (await env({ subscribeFails: true }).push.enable()) === "failed");

  // ----- service worker: push and notificationclick -----
  const src = fs.readFileSync(path.join(__dirname, "..", "hq", "sw.js"), "utf8");
  const handlers = {}, shown = [], opened = [], focused = [];
  const clients = [{ url: "https://bitzyspider.com/hq/", focus: async function () { focused.push(this.url); return this; } }];
  const self = { addEventListener: (n, f) => { handlers[n] = f; }, location: { origin: "https://bitzyspider.com" },
    registration: { showNotification: async (t, o) => { shown.push({ t, o }); } },
    clients: { matchAll: async () => clients, openWindow: async (u) => { opened.push(u); } } };
  vm.runInNewContext(src, { self, caches: {}, fetch: () => {}, URL, Response, console });
  const fire = async (name, ev) => { let p; ev.waitUntil = (x) => { p = x; }; handlers[name](ev); await p; };
  await fire("push", { data: { json: () => ({ title: "HQ", body: "HQ: warden red", url: "/hq/" }) } });
  await fire("push", { data: { json: () => ({ title: "HQ", body: "<script>evil card text", url: "https://evil.test/" }) } });
  await fire("push", { data: null });
  ok("push shows only one of the two fixed messages, anything else becomes the generic one", shown.length === 3 && shown[0].o.body === "HQ: warden red" && shown[1].o.body === "HQ: something needs a look" && shown[2].o.body === "HQ: something needs a look" && shown.every(s => s.t === "HQ" && s.o.data.url === "/hq/"), shown);
  let closed = 0;
  await fire("notificationclick", { notification: { close: () => closed++, data: { url: "/hq/" } } });
  ok("click focuses the open HQ window instead of opening another", closed === 1 && focused.length === 1 && opened.length === 0);
  clients.length = 0;
  await fire("notificationclick", { notification: { close: () => closed++, data: { url: "https://evil.test/" } } });
  ok("click with no window open opens /hq/ (never another URL)", opened.length === 1 && opened[0] === "/hq/", opened);

  // ----- page wiring: turning push on or off stays on the old page, /hq/classic/, for now (issue #172) -----
  const hqDir = path.join(__dirname, "..", "hq");
  const html = fs.readFileSync(path.join(hqDir, "classic", "index.html"), "utf8");
  const foot = html.slice(html.indexOf('<footer class="ag-foot">'), html.indexOf("</footer>", html.indexOf('<footer class="ag-foot">')));
  ok("one notifications control, in the Agents view foot", (html.match(/id="push-toggle"/g) || []).length === 1 && foot.includes('id="push-toggle"'));
  ok("push.js loads, and only the public VAPID key is in the config", /<script src="push.js"><\/script>/.test(html) && /vapidPublicKey: "B[A-Za-z0-9_-]{86}"/.test(fs.readFileSync(path.join(hqDir, "config.js"), "utf8")));
  ok("both pages register the one worker with scope /hq/, so a subscription keeps its worker",
    /navigator\.serviceWorker\.register\("\.\.\/sw\.js", \{ scope: "\/hq\/" \}\)/.test(html)
    && /navigator\.serviceWorker\.register\('sw\.js',\{scope:'\/hq\/'\}\)/.test(fs.readFileSync(path.join(hqDir, "ink", "app.js"), "utf8")));

  // ----- worker_shell_lists_only_existing_files -----
  const shell = JSON.parse(src.match(/var SHELL = (\[[\s\S]*?\]);/)[1]);
  const inkHtml = fs.readFileSync(path.join(hqDir, "index.html"), "utf8"), inkApp = fs.readFileSync(path.join(hqDir, "ink", "app.js"), "utf8");
  const pageScripts = [...inkHtml.matchAll(/<script src="([^"]+)"/g)].map(m => m[1]);
  const pagePictures = [...new Set([...inkHtml.matchAll(/(ink\/assets\/[\w-]+\.webp)/g)].map(m => m[1]))];
  ok("worker_shell_lists_only_existing_files: every shell entry is a file in hq/ (or the page itself)",
    shell.length > 0 && shell.every(f => f === "./" || (fs.existsSync(path.join(hqDir, f)) && fs.statSync(path.join(hqDir, f)).isFile())), shell.filter(f => f !== "./" && !fs.existsSync(path.join(hqDir, f))));
  ok("worker_shell_lists_only_existing_files: the shell is the ink page: its scripts and the pictures its markup names, nothing of the old deck",
    shell.includes("./") && pageScripts.every(f => shell.includes(f)) && pagePictures.length === 10 && pagePictures.every(f => shell.includes(f))
    && !shell.some(f => /^(deck|deck-ui|agents-ui|md|push|offline|demo)\.js$|classic\/|field\//.test(f)) && shell.length === new Set(shell).size,
    { missing: pageScripts.concat(pagePictures).filter(f => !shell.includes(f)), pictures: pagePictures.length });

  // ----- new_cache_name_drops_old_shell: install fills the new cache, activate deletes the old one -----
  const store = new Map([["hq-shell-v3", new Map([["/hq/", "old deck page"]])], ["other-app", new Map()]]);
  const cacheApi = {
    open: async n => { if (!store.has(n)) store.set(n, new Map()); const m = store.get(n);
      return { addAll: async list => { list.forEach(u => m.set(new URL(u, "https://bitzyspider.com/hq/sw.js").pathname, "body of " + u)); }, put: async (k, v) => { m.set(k, v); } }; },
    keys: async () => [...store.keys()],
    delete: async n => store.delete(n),
    match: async k => { for (const n of ["hq-shell-v5"]) if (store.has(n) && store.get(n).has(k)) return store.get(n).get(k); return undefined; }
  };
  const h2 = {}, self2 = { addEventListener: (n, f) => { h2[n] = f; }, location: { origin: "https://bitzyspider.com" }, skipWaiting: async () => {},
    clients: { claim: async () => {} }, registration: {} };
  vm.runInNewContext(src, { self: self2, caches: cacheApi, fetch: () => Promise.reject(new TypeError("Failed to fetch")), URL, Response: { error: () => "browser error page" }, console });
  const fire2 = async (name, ev) => { let p; ev.waitUntil = x => { p = x; }; h2[name](ev); await p; };
  await fire2("install", {}); await fire2("activate", {});
  const cacheName = (src.match(/var CACHE = "([^"]+)"/) || [])[1];
  ok("new_cache_name_drops_old_shell: a new cache name; activate deletes the old shell and leaves other caches alone",
    cacheName === "hq-shell-v5" && [...store.keys()].sort().join() === "hq-shell-v5,other-app" && store.get("hq-shell-v5").has("/hq/") && store.get("hq-shell-v5").has("/hq/ink/app.js"), [...store.keys()]);

  // ----- offline: /hq/ with no network gets the ink page from the shell, never a browser error page -----
  const offlineNav = async (pathname, mode) => { let r; h2.fetch({ request: { method: "GET", url: "https://bitzyspider.com" + pathname, mode }, respondWith: p => { r = p; } }); return r; };
  ok("offline: /hq/ with no network gets the ink page; a page not in the shell falls back to it too",
    (await offlineNav("/hq/", "navigate")) === "body of ./" && (await offlineNav("/hq/?view=table", "navigate")) === "body of ./" && (await offlineNav("/hq/classic/", "navigate")) === "body of ./"
    && (await offlineNav("/hq/ink/app.js", "no-cors")) === "body of ink/app.js");

  console.log(failed ? failed + " failed" : "all pass");
  process.exit(failed ? 1 : 0);
})().catch(e => { console.log("FAIL crashed: " + e.stack); process.exit(1); });
