// HQ notifications: the one-tap control in the Agents view foot (D-018, D-064).
// Logic only, everything it touches comes in through make({win, sb, vapidKey}) so tests/hq-push.js
// can drive it with fakes. iOS gives web push only to a site added to the Home Screen.
(function (root) {
  "use strict";
  var LABELS = {
    off: "Turn on notifications",
    on: "Notifications on",
    blocked: "Notifications blocked in Settings",
    unsupported: "Add HQ to the Home Screen for notifications",
    failed: "Could not turn on notifications, tap to retry",
    working: "Turning on..."
  };
  function keyBytes(b64) {
    var s = b64.replace(/-/g, "+").replace(/_/g, "/"); while (s.length % 4) s += "=";
    var raw = atob(s), out = new Uint8Array(raw.length);
    for (var i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
    return out;
  }
  function make(o) {
    var win = o.win, sb = o.sb;
    function supported() { return !!(win.Notification && win.PushManager && win.navigator && win.navigator.serviceWorker); }
    async function state() {
      if (!supported()) return "unsupported";
      if (win.Notification.permission === "denied") return "blocked";
      if (win.Notification.permission !== "granted") return "off";
      var reg = await win.navigator.serviceWorker.ready;
      return (await reg.pushManager.getSubscription()) ? "on" : "off";
    }
    async function enable() {
      if (!supported()) return "unsupported";
      if (win.Notification.permission === "denied") return "blocked";   // never re-ask: the browser would ignore it anyway
      try {
        var perm = win.Notification.permission === "granted" ? "granted" : await win.Notification.requestPermission();
        if (perm === "denied") return "blocked";
        if (perm !== "granted") return "off";
        var reg = await win.navigator.serviceWorker.ready;
        var sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(o.vapidKey) });
        var j = sub.toJSON();
        var r = await sb.from("push_subscriptions").insert({ endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth });
        if (r.error && r.error.code !== "23505") return "failed";          // 23505: this phone is already stored
        return "on";
      } catch (e) { return "failed"; }
    }
    return { state: state, enable: enable };
  }
  // Wires the button. Each tap runs once; a blocked or on state does nothing more.
  function mount(btn, push) {
    var busy = false;
    function show(s) { btn.textContent = LABELS[s]; btn.dataset.state = s; btn.disabled = s === "unsupported"; }
    push.state().then(show, function () { show("off"); });
    btn.addEventListener("click", function () {
      var s = btn.dataset.state;
      if (busy || s === "on" || s === "blocked" || s === "unsupported") return;
      busy = true; show("working");
      push.enable().then(show, function () { show("failed"); }).then(function () { busy = false; });
    });
  }
  var api = { make: make, mount: mount, LABELS: LABELS };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.HQPush = api;
})(typeof self !== "undefined" ? self : this);
