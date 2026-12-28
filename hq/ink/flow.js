// HQ ink view: what the page does with the data, with no DOM, canvas or network (issue #141, D-080).
// It holds what is on screen (the decks, the agents, the open card), decides one card at a time, refreshes and
// merges around the open card, opens the next card, and boots with a retry when the first load fails.
// The page passes in its drawing as hooks (view), its timers and its clock, so the chain test drives this same
// file with fakes. Database calls stay in store.js; turning rows into the painting stays in map.js.
(function (root) {
  "use strict";
  var node = typeof module !== "undefined" && module.exports;
  var M = node ? require("./map.js") : root.HQInkMap, ST = node ? require("./store.js") : root.HQInkStore;
  var HANDLED = "That card was already handled";

  // o.view: drawing hooks, each optional (see the list in app.js). o.timer: set(fn, ms), clear(id), every(fn, ms).
  // o.now(): milliseconds. o.paused(): true while the page is moving between places. o.hidden(): true when the tab is hidden.
  function Flow(o) {
    var v = o.view || {}, timer = o.timer, now = o.now || function () { return Date.now(); };
    var paused = o.paused || function () { return false; }, hidden = o.hidden || function () { return false; };
    var s = { decks: M.group([]), agents: [], figs: [], open: null, api: null, dec: null, mode: "", settling: false, pending: false,
      stale: false, line: "", notice: "", state: "", sig: "", gate: "" };
    var stops = [], bootEnv = null, booting = false, gen = 0;   // gen: bumped at sign-out, so work begun before it is dropped
    function hook(name) { var f = v[name]; return f ? f.apply(null, Array.prototype.slice.call(arguments, 1)) : undefined; }

    function waiting() { return M.count(s.decks); }
    function allCards() { return s.decks.reduce(function (a, d) { return a.concat(d.cards); }, []); }
    function agentOf(id) { return s.agents.filter(function (a) { return a.id === id; })[0]; }
    function setLine(t) { s.line = t || ""; hook("line", s.line); }
    function notice(t) { s.notice = t; hook("notice", t); }

    // Open a card: only one of the three face up in its deck, and only if the page could draw it.
    function show(id) {
      var hit = M.find(s.decks, id);
      if (!hit || hit.i > 2) return false;
      if (hook("show", hit.card) === false) return false;
      s.open = hit.card.key; setLine("");
      return true;
    }
    function close() {
      if (s.open == null) return;
      var id = s.open; s.open = null;
      hook("close", id); setLine("");
    }

    // Fresh rows onto the screen. The open card stays exactly where it lies; if it is gone, say so and open the next.
    function apply(deckRows, agentRows) {
      s.agents = M.cast(agentRows);
      var sig = s.agents.map(function (a) { return a.id + ":" + a.motion + ":" + a.asleep; }).join("|");
      if (sig !== s.sig) { s.sig = sig; s.figs = M.place(s.agents); hook("cast"); }
      var was = s.open != null ? M.find(s.decks, s.open) : null;
      var res = M.merge(s.decks, M.cards(deckRows, now()), s.open);
      s.decks = res.decks; hook("field"); hook("person");
      if (res.vanished) { close(); notice(HANDLED); }
      hook("table");
      if (res.vanished && was) { var next = M.nextCard(s.decks, was.di, was.i); if (next != null) timer.set(function () { show(next); }, 600); }
    }
    // A refresh never runs while a decision is on its way or settling; it runs right after.
    // A failed refresh keeps the last good picture on screen and says so.
    async function refresh() {
      if (!s.api) return;
      if (s.settling || paused()) { s.pending = true; return; }
      var mine = gen;
      try {
        var r = await Promise.all([s.api.deck(), s.api.agents()]);
        if (mine !== gen) return;                  // signed out while it was on its way: keep nothing
        if (s.settling) { s.pending = true; return; }
        apply(r[0], r[1]); s.stale = false; hook("stale", false);
      } catch (e) { if (mine === gen) { s.stale = true; hook("stale", true); } }
    }
    function flush() { if (s.pending && !s.settling) { s.pending = false; return refresh(); } }

    // Nothing is optimistic: the card leaves only after the database says yes (D-078).
    async function decide(verb, note) {
      var hit = M.find(s.decks, s.open);
      if (!hit || !s.dec || s.dec.busy() || s.settling) return;
      var card = hit.card;
      setLine(""); hook("busy", true); s.settling = true;
      var mine = gen, res = await s.dec.decide(card, verb, note);
      if (mine !== gen) return;                    // signed out while it was on its way: open nothing next
      if (!res.ok) {
        s.settling = false; hook("busy", false);
        if (res.handled) { await handledElsewhere(res.line); return; }
        setLine(res.line); hook("refused", verb);
        await flush(); return;
      }
      var at = M.find(s.decks, card.key) || hit, d = at.d, i = at.i, di = s.decks.indexOf(d);
      await hook("leave", card, verb);
      if (mine !== gen) return;
      d.cards.splice(i, 1); s.open = null; hook("left", card);
      var next = M.nextCard(s.decks, di, i);
      await hook("settle", next);
      if (mine !== gen) return;
      if (next != null) show(next); else hook("empty");
      s.settling = false; s.pending = true; await flush();
    }
    // Another device decided this card first: put it down, say so, read again, and open the next one.
    async function handledElsewhere(line) {
      var was = M.find(s.decks, s.open); close(); notice(line || HANDLED);
      if (was) was.d.cards.splice(was.i, 1);
      await refresh();
      hook("layout");
      var next = was ? M.nextCard(s.decks, was.di, was.i) : null;
      if (next != null) timer.set(function () { show(next); }, 500);
    }

    // The first good load: start the decider, Realtime (debounced), the minute poll and the pending-refresh check.
    function ready(api, mode, first) {
      s.api = api; s.mode = mode; s.dec = ST.Decider(api); s.state = "";
      hook("ready", mode);
      apply(first.deck, first.agents);
      if (api.live) { var t = 0, off = api.live(function () { timer.clear(t); t = timer.set(refresh, 1500); }); stops.push(function () { timer.clear(t); if (off) off(); }); }
      var poll = timer.every(function () { if (!hidden()) refresh(); }, 60000);
      var check = timer.every(function () { if (paused()) return; flush(); }, 1500);
      stops.push(function () { timer.clear(poll); timer.clear(check); });
    }
    // Signed out while the field is up (issue #172): stop listening and polling, keep nothing of the deck or the
    // agents, and show the sign-in line. Only a live page can sign out; sample data has no session.
    function signedOut() {
      if (s.mode !== "live") return false;
      gen++;
      stops.forEach(function (f) { f(); }); stops = [];
      if (s.open != null) close();
      s.api = null; s.dec = null; s.mode = ""; s.decks = M.group([]); s.agents = []; s.figs = []; s.sig = "";
      s.stale = false; s.pending = false; s.settling = false; s.state = ""; s.gate = "signin";
      hook("busy", false); hook("stale", false); hook("cast"); hook("field"); hook("table");
      if (bootEnv) bootEnv.signin("signin");
      return true;
    }
    // Signed in on another tab while this one shows the sign-in line: boot again, out of the auth callback.
    function signedIn() {
      if (!s.gate || booting || !bootEnv) return false;
      booting = true;                              // a second SIGNED_IN before the timer runs starts nothing more
      timer.set(function () { booting = false; return boot(bootEnv); }, 0);
      return true;
    }
    function auth(event) { return event === "SIGNED_OUT" ? signedOut() : event === "SIGNED_IN" ? signedIn() : false; }
    // env: client, local, search, demo, signin(view), fail(message), onReady(api, mode), started(). A failed load says so
    // and tries again on the next poll; it never falls back to sample data (F-034). Signed out or not the owner, the
    // page shows the sign-in line (view "signin" or "denied") and reads nothing; nothing here ever leaves the page.
    function boot(env) {
      bootEnv = env; booting = true;
      function done() { booting = false; }
      return ST.boot({ client: env.client, local: env.local, search: env.search, demo: env.demo,
        clock: function () { return new Date(now()); },
        signin: function (view) { done(); s.state = ""; s.gate = view; env.signin(view); },
        fail: function (msg) { done(); s.gate = ""; s.state = "Could not load HQ: " + msg; env.fail(msg); },
        retry: function (again) { timer.set(again, 60000); },
        ready: function (api, mode, first) { done(); s.gate = ""; if (env.onReady) env.onReady(api, mode); ready(api, mode, first); if (env.started) env.started(); } });
    }

    return { s: s, waiting: waiting, allCards: allCards, agentOf: agentOf, show: show, close: close, setLine: setLine, notice: notice,
      apply: apply, refresh: refresh, flush: flush, decide: decide, handledElsewhere: handledElsewhere, ready: ready, boot: boot,
      auth: auth, signedOut: signedOut, signedIn: signedIn };
  }

  var api = { Flow: Flow, HANDLED: HANDLED };
  if (node) module.exports = api;
  else root.HQInkFlow = api;
})(typeof window !== "undefined" ? window : globalThis);
