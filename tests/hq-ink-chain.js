// HQ ink view, end to end (issue #141): one scenario drives the page's whole flow the way Yitzy uses it, from
// arriving signed out to clearing the table, with faults injected along the way. No canvas, no real network, no
// real clock: a fake Supabase client keeps cards, agents and runs in memory and follows the real rules of
// hq_swipe and hq_revise (supabase/migrations/0004_revise.sql); a fake clock drives time and timers.
//   node tests/hq-ink-chain.js
"use strict";
// Set aside means 06:00 on the next calendar day, device time. Pin the device to Pacific time, where the evening
// clock below is already the next day in UTC, so a UTC slip cannot pass by accident.
process.env.TZ = "America/Los_Angeles";
const fs = require("fs"), path = require("path");
const repo = path.join(__dirname, "..");
const M = require("../hq/ink/map.js"), ST = require("../hq/ink/store.js"), FLOW = require("../hq/ink/flow.js"), AUTH = require("../hq/auth.js");
const sql = fs.readFileSync(path.join(repo, "supabase", "migrations", "0004_revise.sql"), "utf8");
let failed = 0;
const ok = (name, cond, extra) => { console.log((cond ? "pass " : "FAIL ") + name + (cond || extra === undefined ? "" : "  -> " + JSON.stringify(extra))); if (!cond) failed++; };
const J = JSON.stringify;

// ---------------- the clock and its timers: nothing moves unless the test says so ----------------
function FakeTime(startMs) {
  let now = startMs, seq = 0;
  const timers = new Map();
  const T = {
    clock: () => new Date(now),
    now: () => now,
    set(fn, ms, every) { const id = ++seq; timers.set(id, { at: now + ms, fn, every }); return id; },
    clear(id) { timers.delete(id); },
    pending: () => timers.size,
    // Move time forward, running each due timer in time order and letting its async work settle.
    async advance(ms) {
      const end = now + ms;
      for (;;) {
        let next = null;
        for (const [id, t] of timers) if (t.at <= end && (!next || t.at < next[1].at || (t.at === next[1].at && id < next[0]))) next = [id, t];
        if (!next) break;
        const [id, t] = next; now = t.at;
        if (t.every) t.at += t.every; else timers.delete(id);
        await t.fn(); await settle();
      }
      now = end; await settle();
    }
  };
  return T;
}
const settle = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };

// ---------------- the fake Supabase client ----------------
// today_deck: cards with status new, or snoozed with the snooze passed, in rank order (as the view does).
// hq_swipe: right sets approved when the card has an action type and done when it has none; up needs a future
// time; a card not in the deck raises P0003. hq_revise needs a non-empty note. Every call is logged with its result.
const MSG = {
  noNote: "hq_revise: a note is required", future: "hq_swipe: snooze needs a future time",
  already: (id, s) => "hq_swipe: card " + id + " is already " + s, notInDeck: id => "hq_revise: card " + id + " is not in the deck"
};
function FakeSupabase(T) {
  const db = { cards: [], agents: [], runs: [] };
  const log = [], handlers = [], faults = [];
  const S = { session: null, owner: false, network: true, channels: 0, oauth: [], signOuts: 0 };
  const inDeck = c => c.status === "new" || (c.status === "snoozed" && Date.parse(c.snoozed_until) <= T.now());
  const copy = o => JSON.parse(J(o));
  const DOWN = { message: "TypeError: Failed to fetch" };
  // A fault matches one call, then is used up. mode "error" returns { error } as supabase-js does; "throw" rejects.
  function fault(call) { const i = faults.findIndex(f => f.when(call)); if (i < 0) return null; const f = faults[i]; faults.splice(i, 1); return f; }
  function read(table, q) {
    const call = { from: table, select: q.cols, eq: q.eq };
    log.push(call);
    if (!S.network) return { data: null, error: DOWN };
    const f = fault(call); if (f) { if (f.mode === "throw") throw new TypeError(f.message); return { data: null, error: { message: f.message } }; }
    if (table === "today_deck") return { data: copy(db.cards.filter(inDeck)), error: null };
    if (table === "agent_status") return { data: copy(db.agents), error: null };
    if (table === "runs") {
      let rows = db.runs.filter(r => !q.eq || r[q.eq[0]] === q.eq[1]);
      if (q.order) rows = rows.slice().sort((a, b) => (a[q.order[0]] < b[q.order[0]] ? -1 : 1) * (q.order[1] && q.order[1].ascending === false ? -1 : 1));
      if (q.limit) rows = rows.slice(0, q.limit);
      return { data: copy(rows.map(r => { const o = {}; q.cols.split(",").forEach(k => { o[k] = r[k]; }); return o; })), error: null };
    }
    return { data: null, error: { message: "relation " + table + " does not exist" } };
  }
  function rpc(name, args) {
    const card = args && db.cards.find(c => c.id === args.p_card);
    if (name === "hq_is_owner") return { data: S.owner };
    if (name === "hq_swipe") {
      if (!card) return { error: { message: "hq_swipe: card " + args.p_card + " not found", code: "P0002" } };
      if (!inDeck(card)) return { error: { message: MSG.already(card.id, card.status), code: "P0003" } };
      let status;
      if (args.p_dir === "up") {
        if (!args.p_snooze_until || Date.parse(args.p_snooze_until) <= T.now()) return { error: { message: MSG.future, code: "P0001" } };
        status = "snoozed"; card.snoozed_until = args.p_snooze_until;
      } else if (args.p_dir === "left") status = "dismissed";
      else if (args.p_dir === "right") status = card.proposed_action && card.proposed_action.type ? "approved" : "done";
      else return { error: { message: "hq_swipe: unknown direction " + args.p_dir, code: "P0001" } };
      card.status = status; return { data: status };
    }
    if (name === "hq_revise") {
      const n = String(args.p_note == null ? "" : args.p_note).trim();
      if (!n) return { error: { message: MSG.noNote, code: "P0001" } };
      if (!card) return { error: { message: "hq_revise: card " + args.p_card + " not found", code: "P0002" } };
      if (!inDeck(card)) return { error: { message: MSG.notInDeck(card.id), code: "P0003" } };
      card.status = "revising"; card.note = n; return { data: "revising" };
    }
    return { error: { message: "function " + name + " does not exist", code: "42883" } };
  }
  const sb = {
    db, log, S, faults,
    from(table) {
      const q = { cols: null, eq: null, order: null, limit: null };
      const b = {
        select(c) { q.cols = c; return b; }, eq(k, v) { q.eq = [k, v]; return b; }, order(k, o) { q.order = [k, o]; return b; }, limit(n) { q.limit = n; return b; },
        then(res, rej) { return new Promise(r => r(read(table, q))).then(res, rej); }
      };
      return b;
    },
    async rpc(name, args) {
      const call = { rpc: name, args: args === undefined ? {} : args };
      log.push(call);
      if (!S.network) { call.out = "network down"; return { data: null, error: DOWN }; }
      const f = fault(call);
      if (f) { call.out = "fault: " + f.message; if (f.mode === "throw") throw new TypeError(f.message); return { data: null, error: { message: f.message } }; }
      const r = rpc(name, args);
      call.out = r.error ? r.error.code + ": " + r.error.message : r.data;
      return { data: r.error ? null : r.data, error: r.error || null };
    },
    auth: {
      getSession: async () => ({ data: { session: S.session }, error: null }),   // read on this device, no network
      signOut: async () => { S.session = null; S.signOuts++; return { error: null }; },
      signInWithOAuth: async a => { S.oauth.push(a); return { data: {}, error: null }; },   // the browser would now leave for Google
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } })
    },
    channel(name) {
      const ch = { name, on(evt, filter, cb) { handlers.push({ filter, cb }); return ch; }, subscribe() { S.channels++; return ch; } };
      return ch;
    },
    removeChannel() { S.channels--; },
    // What happens in the world, outside the page:
    push(table, rec) { handlers.filter(h => h.filter.table === table).forEach(h => h.cb({ schema: "public", table, eventType: "UPDATE", new: rec })); },
    elsewhere(id, status) { db.cards.find(c => c.id === id).status = status; },
    rpcs: () => log.filter(c => c.rpc),
    reads: () => log.filter(c => c.from)
  };
  return sb;
}

// ---------------- the page: hq/ink/flow.js itself, with the drawing replaced by a recorder ----------------
// The flow is the real file app.js uses. Only what app.js hands it is faked: the drawing hooks (here they record
// what the page would show), the timers and the clock. P below only reads the flow's state; it holds no logic.
function Page(sb, T) {
  const V = { line: "", notice: "", shown: [], closed: [], ready: [], stale: null, hooks: [] };
  const rec = name => function () { V.hooks.push(name); };
  const F = FLOW.Flow({
    now: T.now, paused: () => false, hidden: () => false,
    timer: { set: (fn, ms) => T.set(fn, ms), clear: id => T.clear(id), every: (fn, ms) => T.set(fn, ms, ms) },
    view: {
      line: t => { V.line = t; }, notice: t => { V.notice = t; }, stale: on => { V.stale = on; }, ready: mode => { V.ready.push(mode); },
      show: card => { V.shown.push(card.key); }, close: id => { V.closed.push(id); },
      cast: rec("cast"), field: rec("field"), person: rec("person"), table: rec("table"), layout: rec("layout"), busy: rec("busy"),
      refused: rec("refused"), leave: () => { V.hooks.push("leave"); V.leaving = F.waiting(); }, left: rec("left"), settle: rec("settle"), empty: rec("empty")
    }
  });
  const env = { redirect: null, signin: null, demoCalls: 0 };
  const demo = { deck: async () => { env.demoCalls++; return [{ id: 999, title: "sample", bucket: "inputs", kind: "fyi" }]; }, agents: async () => { env.demoCalls++; return []; } };
  const P = {
    F, V, env,
    // go is passed only to catch a page that tries to leave: nothing may call it (issue #172).
    boot: () => F.boot({ client: sb, local: false, search: "", demo, go: url => { env.redirect = url; }, signin: view => { env.signin = view; }, fail: () => { env.signin = null; } }),
    auth: event => F.auth(event),
    decide: (verb, note) => F.decide(verb, note), showCard: id => F.show(id), closeCard: () => F.close(),
    waiting: () => F.waiting(), allCards: () => F.allCards(),
    get openCard() { return F.s.open; }, get line() { return V.line; }, get notice() { return V.notice; }, get state() { return F.s.state; },
    get MODE() { return F.s.mode; }, get API() { return F.s.api; }, get AGENTS() { return F.s.agents; }, get DECKS() { return F.s.decks; }, get FIGS() { return F.s.figs; },
    get readyCount() { return V.ready.length; }, get demoCalls() { return env.demoCalls; }, get redirect() { return env.redirect; }, get signin() { return env.signin; },
    person: id => { const a = F.agentOf(id); if (!a) throw new Error("no agent " + id + " on the field"); return { agent: a, seal: M.needsYou(a, F.allCards(), F.s.agents), lines: M.lines(a.row, T.now()) }; },
    where: id => { const h = M.find(F.s.decks, id); return h ? h.d.id + "#" + h.i : null; },
    decks: () => F.s.decks.map(d => d.id + ":" + d.cards.map(c => c.id).join(",")).join(" | ")
  };
  return P;
}

// ---------------- the world at the start ----------------
const START = Date.parse("2026-11-30T05:40:00Z");        // 21:40 on Sunday 29 November, Pacific time
const iso = h => new Date(START + h * 3600e3).toISOString();
const AGENTS0 = [
  { name: "gmail", title: "Gmail triage", kind: "collector", state: "running", last_started_at: iso(-0.05), on_demand: false, next_due_at: iso(0.5), runs_24h: 20, cards_24h: 3 },
  { name: "warden", title: "Warden", kind: "auditor", state: "ok", last_finished_at: iso(-0.2), next_due_at: iso(0.3), runs_24h: 48, cards_24h: 1 },
  { name: "applier", title: "Resume applier", kind: "worker", state: "ok", last_finished_at: iso(-2), on_demand: true, runs_24h: 2, cards_24h: 1 },
  { name: "cmg", title: "CMG scout", kind: "collector", state: "late", next_due_at: iso(-3), runs_24h: 0, cards_24h: 0 },
  { name: "planner", title: "Planner", kind: "worker", state: "off", runs_24h: 0, cards_24h: 0 }
];
const CARDS0 = [
  { id: 1, bucket: "startup", kind: "do", source: "gmail", title: "Reply to the investor", proposed_action: { type: "email_reply", draft: { to: "a@b.c", subject: "Re: deck", text: "Thanks" } } },
  { id: 2, bucket: "startup", kind: "todo", source: "applier", title: "Finish the cover letter", raw: { todo_reason: "it needs your story" } },
  { id: 3, bucket: "hackathon", kind: "alert", source: "warden", title: "A collector is late" },
  { id: 4, bucket: "community", kind: "batch", source: "contacts", title: "12 birthdays to add", proposed_action: { type: "contacts_update", rows: [] } },
  { id: 5, bucket: "inputs", kind: "fyi", source: "haas-sync", title: "Class moved to room 220" },
  { id: 6, bucket: "other", kind: "plan", source: "command", title: "Plan the week", proposed_action: { type: "command", cmd: "plan" } }
].map((c, i) => Object.assign({ status: "new", created_at: iso(-24 * (i + 1)) }, c));
const LIVE_CARD = { id: 7, bucket: "hackathon", kind: "birthday", source: "beeper", title: "Wish Dana a happy birthday", status: "new", created_at: iso(0), proposed_action: { type: "beeper_message", draft: { text: "Happy birthday!" } } };
const AWAY = "2026-11-30T14:00:00.000Z";                 // 06:00 Monday 30 November, Pacific time

(async () => {
ok("harness: the device clock is Pacific time, so 06:00 on 30 November is 14:00 UTC", new Date(2026, 10, 30, 6).toISOString() === AWAY && new Date(START).getDate() === 29, new Date(2026, 10, 30, 6).toISOString());

const T = FakeTime(START), sb = FakeSupabase(T), P = Page(sb, T);
sb.db.agents.push(...JSON.parse(J(AGENTS0)));
sb.db.cards.push(...JSON.parse(J(CARDS0)));
sb.db.runs.push({ source: "applier", started_at: iso(-2.1), finished_at: iso(-2), error: null, cards_upserted: 1 });
let mark = 0;
const since = () => { const out = sb.log.slice(mark); mark = sb.log.length; return out; };
const rpcText = c => c.rpc + " " + J(c.args) + " -> " + c.out;
const reads = calls => calls.filter(c => c.from).map(c => c.from).sort().join(",");
const zoneOf = id => { const f = P.FIGS.find(x => x.id === id); if (!f) return null; return Object.keys(M.ZONE).find(k => M.ZONE[k].some(p => p[0] === f.x && p[1] === f.y)) || Object.keys(M.SPOT).find(k => M.SPOT[k][0] === f.x && M.SPOT[k][1] === f.y); };
// Each chain step runs guarded: if the flow throws, that step's named case fails and the chain goes on.
let c = [];
const guard = async (name, body) => { try { await body(); } catch (e) { ok(name + " (crashed)", false, String(e && e.message || e)); } };

// ---- chain 01: arriving on /hq/ signed out, then signed in but not the owner. Both show the sign-in line, read nothing
// and stay on the page; then Yitzy signs in right there (issue #172). ----
await guard("chain 01: signed out shows the sign-in line, nothing queried", async () => {
  sb.S.session = null;
  await P.boot(); await settle();
  c = since();
  ok("chain 01: signed out shows the sign-in line, nothing queried",
    P.signin === "signin" && P.redirect === null && c.length === 0 && P.readyCount === 0 && P.demoCalls === 0 && P.state === "" && T.pending() === 0, { signin: P.signin, redirect: P.redirect, calls: c, pending: T.pending() });
  P.env.signin = null; sb.S.session = { user: { id: "someone-else" } }; sb.S.owner = false;
  await P.boot(); await settle();
  c = since();
  ok("chain 01: signed in but not the owner shows the not-yours line and is signed out; only hq_is_owner is asked, nothing is read",
    P.signin === "denied" && P.redirect === null && sb.S.session === null && sb.S.signOuts === 1 && c.length === 1 && rpcText(c[0]) === "hq_is_owner {} -> false" && P.readyCount === 0 && P.demoCalls === 0 && T.pending() === 0, c.map(rpcText));
  // The gate's own sign-out raises SIGNED_OUT; a page that never loaded the field ignores it and keeps the line.
  ok("chain 01: the SIGNED_OUT that follows does not replace the not-yours line", P.auth("SIGNED_OUT") === false && P.signin === "denied" && T.pending() === 0);
  // The ink gate decides as hq/auth.js does. Run both on the same sessions: they must agree view for view.
  const gateCases = [["signed out", null, false, false], ["not the owner", { user: { id: "x" } }, false, false], ["the owner", { user: { id: "y" } }, true, false], ["owner check fails", { user: { id: "z" } }, true, true]];
  const agree = [];
  for (const [label, session, owner, down] of gateCases) {
    const g1 = FakeSupabase(T); g1.S.session = session; g1.S.owner = owner; g1.S.network = !down;
    const ink = await ST.gate(g1);
    const g2 = FakeSupabase(T); g2.S.session = session; g2.S.owner = owner; g2.S.network = !down;
    let view = null; await AUTH.boot(g2, { show: v => { view = v; }, onSignIn() {}, onSignOut() {} }, { origin: "https://bitzyspider.com" });
    const inkSays = ink.signin ? ink.signin : ink.ok ? "deck" : ink.error ? "error" : "?" + J(ink);
    agree.push(label + ": ink " + inkSays + ", auth.js " + view + (g1.S.signOuts === g2.S.signOuts ? "" : " (sign-outs differ)"));
  }
  ok("chain 01: the ink gate and hq/auth.js decide the same on every session state", agree.join() === "signed out: ink signin, auth.js signin,not the owner: ink denied, auth.js denied,the owner: ink deck, auth.js deck,owner check fails: ink error, auth.js error", agree);
  // Sign in with Google from the line: the return address is /hq/, fixed by hq/auth.js, never the address in the bar.
  await ST.signIn(sb, { origin: "https://bitzyspider.com", href: "https://bitzyspider.com/hq/?view=table" }); c = since();
  ok("chain 01: Sign in with Google starts Google's sign-in with the return address /hq/, and asks the database nothing",
    sb.S.oauth.length === 1 && sb.S.oauth[0].provider === "google" && sb.S.oauth[0].options.redirectTo === "https://bitzyspider.com/hq/" && c.length === 0, sb.S.oauth);
  // Google sends him back to /hq/ with a session: in a world of its own (so the chain's own log is untouched), a fresh
  // page loads the field on that first load, with no second click.
  const back = FakeSupabase(T); back.db.agents.push(...JSON.parse(J(AGENTS0))); back.db.cards.push(...JSON.parse(J(CARDS0)));
  back.S.session = { user: { id: "yitzy" } }; back.S.owner = true;
  const T2 = FakeTime(START), P2 = Page(back, T2); await P2.boot(); await settle();
  ok("chain 01: back from Google on /hq/, the field loads without a second click",
    P2.readyCount === 1 && P2.MODE === "live" && P2.waiting() === 6 && P2.signin === null && P2.redirect === null && back.S.oauth.length === 0, { ready: P2.readyCount, mode: P2.MODE, waiting: P2.waiting() });
});

// ---- chain 02: the chain restarts signed in with the network down. It says so, shows no sample data, and the next poll loads. ----
await guard("chain 02: first load fails loudly, no sample data", async () => {
  P.env.signin = null; sb.S.session = { user: { id: "yitzy" } }; sb.S.owner = true; sb.S.network = false;
  await P.boot(); await settle();
  c = since();
  const failedOnce = P.state;
  ok("chain 02: first load fails loudly, no sample data",
    failedOnce === "Could not load HQ: TypeError: Failed to fetch" && P.readyCount === 0 && P.demoCalls === 0 && P.waiting() === 0 && P.redirect === null && P.signin === null
    && c.map(rpcText).join() === "hq_is_owner {} -> network down" && T.pending() === 1, { state: failedOnce, calls: c.map(x => x.rpc || x.from), pending: T.pending() });
  // The network comes back, but the first deck read still drops: the page says so again and keeps waiting for the next poll.
  sb.S.network = true;
  sb.faults.push({ when: x => x.from === "today_deck", mode: "error", message: "TypeError: Load failed" });
  await T.advance(59999);
  const notYet = since().length;
  await T.advance(1); c = since();
  ok("chain 02: the next poll tries again; a dropped deck read is said, still no sample data",
    notYet === 0 && P.state === "Could not load HQ: TypeError: Load failed" && P.readyCount === 0 && P.demoCalls === 0 && P.waiting() === 0
    && c.filter(x => x.rpc).map(rpcText).join() === "hq_is_owner {} -> true" && reads(c) === "agent_status,today_deck" && T.pending() === 1, { state: P.state, calls: c.map(x => x.rpc || x.from) });
  await T.advance(60000); c = since();
  ok("chain 02: the poll after that loads the live deck",
    P.readyCount === 1 && P.MODE === "live" && P.state === "" && P.demoCalls === 0 && c.filter(x => x.rpc).map(rpcText).join() === "hq_is_owner {} -> true" && reads(c) === "agent_status,today_deck" && sb.S.channels === 1, { mode: P.MODE, state: P.state, calls: c.map(x => x.rpc || x.from) });
});

// ---- chain 03: 5 figures in the right states, 6 cards in the right decks ----
await guard("chain 03: load shows 5 figures in the right states and 6 cards in the right decks", async () => {
  const figs = P.AGENTS.map(a => a.id + "=" + a.state + "/" + a.motion + (a.asleep ? "/asleep" : "")).join(", ");
  const faces = P.allCards().map(x => x.id + ":" + x.title).join(", ");
  ok("chain 03: load shows 5 figures in the right states and 6 cards in the right decks",
    figs === "applier=idle/stretch, cmg=stuck/caller, gmail=work/lift, planner=idle/sleep/asleep, warden=watch/watchB"
    && ["applier", "cmg", "gmail", "planner", "warden"].map(zoneOf).join() === "idle,stuck,work,idle,watch"
    && P.decks() === "startup:1,2 | hackathon:3 | community:4 | inputs:5,6" && P.waiting() === 6 && P.openCard === null
    && faces === "1:Send a Letter, 2:Gather Stone, 3:Reinforce the Gate, 4:Secure Supplies, 5:Scout the Wilds, 6:Train the Militia"
    && P.allCards().find(x => x.id === 4).batch === true && c.filter(x => x.rpc).length === 1,
    { figs, zones: ["applier", "cmg", "gmail", "planner", "warden"].map(zoneOf), decks: P.decks(), faces });
});

// ---- chain 04: open the email card. Approve fails once on the network; the card stays; the retry goes through; the to-do opens. ----
await guard("chain 04: open the email card, approve fails once, card stays, retry succeeds, next card opens by itself", async () => {
  P.showCard(1);
  sb.faults.push({ when: x => x.rpc === "hq_swipe" && x.args.p_card === 1, mode: "throw", message: "Failed to fetch" });
  await P.decide("approve"); c = since();
  const after1 = { open: P.openCard, line: P.line, waiting: P.waiting(), status: sb.db.cards.find(x => x.id === 1).status, rpcs: c.filter(x => x.rpc).map(rpcText), reads: reads(c) };
  const hooksAt = P.V.hooks.length, shownAt = P.V.shown.length;
  await P.decide("approve"); c = since();
  const drawn = P.V.hooks.slice(hooksAt).filter(h => /^(busy|leave|left|settle|empty)$/.test(h)).join(","), shownNext = P.V.shown.slice(shownAt).join();
  ok("chain 04: the page is told to draw it in order: busy, the card leaves while still on the table, it is taken off, the table settles, the to-do is shown",
    drawn === "busy,leave,left,settle" && P.V.leaving === 6 && shownNext === "2" && P.V.shown.slice(0, shownAt).join() === "1", { drawn, leaving: P.V.leaving, shownNext, before: P.V.shown.slice(0, shownAt) });
  const swipes1 = sb.rpcs().filter(x => x.rpc === "hq_swipe" && x.args.p_card === 1);
  ok("chain 04: open the email card, approve fails once, card stays, retry succeeds, next card opens by itself",
    after1.open === "1" && after1.line === "Not saved: Failed to fetch. Try again." && after1.waiting === 6 && after1.status === "new" && after1.reads === ""
    && J(after1.rpcs) === J(['hq_swipe {"p_card":1,"p_dir":"right","p_snooze_until":null,"p_veto":[],"p_edit":null} -> fault: Failed to fetch'])
    && c.filter(x => x.rpc).map(rpcText).join() === 'hq_swipe {"p_card":1,"p_dir":"right","p_snooze_until":null,"p_veto":[],"p_edit":null} -> approved'
    && swipes1.filter(x => x.out === "approved").length === 1 && swipes1.length === 2
    && P.openCard === "2" && P.line === "" && P.waiting() === 5 && P.decks() === "startup:2 | hackathon:3 | community:4 | inputs:5,6" && reads(c) === "agent_status,today_deck",
    { after1, open: P.openCard, decks: P.decks(), rpcs: c.map(x => x.rpc ? rpcText(x) : x.from) });
});

// ---- chain 05: send back the to-do. An empty note is refused with no call; with a note it is sent. ----
await guard("chain 05: send back the to-do with an empty note is refused, then with a note it is sent", async () => {
  await P.decide("back", "   "); c = since();
  const empty = { line: P.line, open: P.openCard, calls: c.length };
  await P.decide("back", "  Make it shorter, lead with the Cornell story.  "); c = since();
  ok("chain 05: send back the to-do with an empty note is refused, then with a note it is sent",
    empty.line === "Write a note first" && empty.open === "2" && empty.calls === 0
    && c.filter(x => x.rpc).map(rpcText).join() === 'hq_revise {"p_card":2,"p_note":"Make it shorter, lead with the Cornell story."} -> revising'
    && sb.db.cards.find(x => x.id === 2).status === "revising" && P.openCard === "3" && P.waiting() === 4 && P.decks() === "startup: | hackathon:3 | community:4 | inputs:5,6",
    { empty, rpcs: c.map(x => x.rpc ? rpcText(x) : x.from), open: P.openCard, decks: P.decks() });
});

// ---- chain 06: an agent files a card while the alert is open. Realtime says a run changed; one refresh follows. ----
await guard("chain 06: a realtime card arrives while the alert is open, count rises, open card unmoved", async () => {
  sb.db.cards.splice(2, 0, JSON.parse(J(LIVE_CARD)));      // ranks ahead of the open alert in its own deck
  sb.push("runs", { source: "beeper", cards_upserted: 1 }); await T.advance(700);
  sb.push("runs", { source: "beeper", finished_at: iso(0) });
  const beforeDebounce = { calls: since().length, waiting: P.waiting() };
  await T.advance(1500); c = since();
  ok("chain 06: a realtime card arrives while the alert is open, count rises, open card unmoved",
    beforeDebounce.calls === 0 && beforeDebounce.waiting === 4 && reads(c) === "agent_status,today_deck" && c.filter(x => x.rpc).length === 0
    && P.waiting() === 5 && P.openCard === "3" && P.where(3) === "hackathon#0" && P.where(7) === "hackathon#1" && P.notice === "",
    { beforeDebounce, reads: reads(c), waiting: P.waiting(), open: P.openCard, decks: P.decks() });
});

// ---- chain 07: the alert was handled on the phone before Approve here. P0003, the handled line, the next card opens. ----
await guard("chain 07: the alert was handled elsewhere, P0003, handled line, next card opens", async () => {
  sb.elsewhere(3, "done");               // an alert has no action, so the phone marked it done
  await P.decide("approve"); c = since();
  const right3 = 'hq_swipe {"p_card":3,"p_dir":"right","p_snooze_until":null,"p_veto":[],"p_edit":null} -> P0003: hq_swipe: card 3 is already done';
  const mid7 = { open: P.openCard, notice: P.notice, line: P.line };
  await T.advance(500);
  ok("chain 07: the alert was handled elsewhere, P0003, handled line, next card opens",
    c.filter(x => x.rpc).map(rpcText).join() === right3 && reads(c) === "agent_status,today_deck"
    && mid7.open === null && mid7.notice === "That card was already handled" && mid7.line === ""
    && P.openCard === "7" && P.waiting() === 4 && P.decks() === "startup: | hackathon:7 | community:4 | inputs:5,6",
    { rpcs: c.map(x => x.rpc ? rpcText(x) : x.from), mid7, open: P.openCard, decks: P.decks() });
});

// ---- chain 08: put the birthday down, open the batch. It has no approve; set aside sends 06:00 tomorrow, device time. ----
await guard("chain 08: the batch card has no approve, set aside sends the right time", async () => {
  P.V.notice = ""; P.closeCard(); P.showCard(4);
  await P.decide("approve"); c = since();
  const noApprove = { line: P.line, open: P.openCard, calls: c.length };
  await P.decide("aside"); c = since();
  ok("chain 08: the batch card has no approve, set aside sends the right time",
    noApprove.line === "Choose rows on the deck" && noApprove.open === "4" && noApprove.calls === 0
    && c.filter(x => x.rpc).map(rpcText).join() === 'hq_swipe {"p_card":4,"p_dir":"up","p_snooze_until":"' + AWAY + '","p_veto":[],"p_edit":null} -> snoozed'
    && sb.db.cards.find(x => x.id === 4).snoozed_until === AWAY && P.openCard === "5" && P.waiting() === 3 && P.decks() === "startup: | hackathon:7 | community: | inputs:5,6",
    { noApprove, rpcs: c.map(x => x.rpc ? rpcText(x) : x.from), open: P.openCard, decks: P.decks() });
});

// ---- chain 09: approve the note with no action. The database marks it done, not approved. ----
await guard("chain 09: approve the fyi with no action, status done", async () => {
  await P.decide("approve"); c = since();
  ok("chain 09: approve the fyi with no action, status done",
    c.filter(x => x.rpc).map(rpcText).join() === 'hq_swipe {"p_card":5,"p_dir":"right","p_snooze_until":null,"p_veto":[],"p_edit":null} -> done'
    && sb.db.cards.find(x => x.id === 5).status === "done" && sb.db.cards.find(x => x.id === 1).status === "approved"
    && P.openCard === "6" && P.waiting() === 2 && P.decks() === "startup: | hackathon:7 | community: | inputs:6",
    { rpcs: c.map(x => x.rpc ? rpcText(x) : x.from), open: P.openCard, decks: P.decks() });
});

// ---- chain 10: the applier's next run fails. The minute poll picks it up: the figure falls and its album page shows the seal. ----
await guard("chain 10: an agent turns failed on refresh, figure falls, seal shows on its page", async () => {
  const before10 = P.person("applier");
  const applier = sb.db.agents.find(a => a.name === "applier");
  Object.assign(applier, { state: "failed", last_started_at: iso(2 / 60), last_finished_at: iso(2.2 / 60), last_error: "12twenty login expired" });
  sb.db.runs.push({ source: "applier", started_at: iso(2 / 60), finished_at: iso(2.2 / 60), error: "12twenty login expired", cards_upserted: 0 });
  await T.advance(57800); c = since();                     // ready + 60 s: the page's regular poll
  const after10 = P.person("applier"), runs10 = await P.API.runs("applier"); since();
  ok("chain 10: an agent turns failed on refresh, figure falls, seal shows on its page",
    before10.agent.state === "idle" && before10.seal.on === false && reads(c) === "agent_status,today_deck" && c.filter(x => x.rpc).length === 0
    && after10.agent.state === "fallen" && after10.agent.motion === "fallen" && zoneOf("applier") === "fallen" && after10.seal.on === true && after10.seal.card === null
    && after10.lines.now === "Failed 49 sec ago: 12twenty login expired" && M.dots(runs10).join() === "ok,fail"
    && P.openCard === "6" && P.waiting() === 2 && sb.db.cards.find(x => x.id === 4).status === "snoozed" && P.where(4) === null,
    { before: [before10.agent.state, before10.seal.on], after: [after10.agent.state, after10.agent.motion, zoneOf("applier"), after10.seal.on, after10.lines.now], dots: M.dots(runs10) });
});

// ---- chain 11: decide what is left. The table reports clear and the field's sealed card is gone. ----
await guard("chain 11: decide the remaining cards, table reports clear, sealed card gone", async () => {
  await P.decide("approve"); c = since();
  const mid11 = { open: P.openCard, rpcs: c.filter(x => x.rpc).map(rpcText).join() };
  await P.decide("approve"); c = since();
  const tableNames = P.DECKS.map(d => d.name + " " + (d.cards.length ? d.cards.length + " waiting" : "clear")).join(", ");
  const sealed = P.AGENTS.map(a => M.needsYou(a, P.allCards(), P.AGENTS)).filter(n => n.card).length;
  ok("chain 11: decide the remaining cards, table reports clear, sealed card gone",
    mid11.open === "7" && mid11.rpcs === 'hq_swipe {"p_card":6,"p_dir":"right","p_snooze_until":null,"p_veto":[],"p_edit":null} -> approved'
    && c.filter(x => x.rpc).map(rpcText).join() === 'hq_swipe {"p_card":7,"p_dir":"right","p_snooze_until":null,"p_veto":[],"p_edit":null} -> approved'
    && P.openCard === null && P.waiting() === 0 && tableNames === "Startup clear, Hackathon clear, Community clear, Inputs clear" && sealed === 0
    && M.tableStack(0).faceUp === 0 && M.fieldStack(P.waiting()).layers === 0 && P.line === "" && P.notice === "",
    { mid11, open: P.openCard, waiting: P.waiting(), tableNames, sealed });
});

// ---- chain 12: every write the whole chain made, in order, with its arguments and what the database said ----
await guard("chain 12: the full ordered list of rpc calls matches exactly", async () => {
  const R = (id, dir, until) => 'hq_swipe {"p_card":' + id + ',"p_dir":"' + dir + '","p_snooze_until":' + (until ? '"' + until + '"' : "null") + ',"p_veto":[],"p_edit":null} -> ';
  const EXPECT = [
    "hq_is_owner {} -> false",
    "hq_is_owner {} -> network down",
    "hq_is_owner {} -> true",
    "hq_is_owner {} -> true",
    R(1, "right") + "fault: Failed to fetch",
    R(1, "right") + "approved",
    'hq_revise {"p_card":2,"p_note":"Make it shorter, lead with the Cornell story."} -> revising',
    R(3, "right") + "P0003: hq_swipe: card 3 is already done",
    R(4, "up", AWAY) + "snoozed",
    R(5, "right") + "done",
    R(6, "right") + "approved",
    R(7, "right") + "approved"
  ];
  const all = sb.rpcs().map(rpcText);
  ok("chain 12: the full ordered list of rpc calls matches exactly", J(all) === J(EXPECT), all);
  ok("chain 12: the database ends with every card decided and only the batch waiting for morning",
    sb.db.cards.map(x => x.id + ":" + x.status).join() === "1:approved,2:revising,7:approved,3:done,4:snoozed,5:done,6:approved" && sb.S.channels === 1,
    sb.db.cards.map(x => x.id + ":" + x.status));
});

// ---- chain 12 (end): Yitzy signs out. The page goes back to the sign-in line, stops listening and polling, keeps
// nothing, and leaves nothing running; signing in again (in another tab) brings the field back. ----
await guard("chain 12: signing out returns to the sign-in line, not a blank page", async () => {
  since();
  sb.S.session = null; const handled = P.auth("SIGNED_OUT");
  const after = { signin: P.signin, mode: P.MODE, api: !!P.API, waiting: P.waiting(), agents: P.AGENTS.length, figs: P.FIGS.length, channels: sb.S.channels, pending: T.pending(), open: P.openCard };
  await T.advance(180000); c = since();
  ok("chain 12: signing out returns to the sign-in line, not a blank page",
    handled === true && after.signin === "signin" && after.mode === "" && !after.api && after.waiting === 0 && after.agents === 0 && after.figs === 0 && after.channels === 0 && after.pending === 0 && after.open === null
    && c.length === 0 && P.redirect === null && P.V.stale === false, { after, calls: c.map(x => x.rpc || x.from) });
  ok("chain 12: a second SIGNED_OUT changes nothing", P.auth("SIGNED_OUT") === false && P.signin === "signin" && T.pending() === 0);
  sb.S.session = { user: { id: "yitzy" } };
  const again = P.auth("SIGNED_IN"); await T.advance(0); c = since();
  ok("chain 12: signed in again elsewhere, the field comes back from the line by itself",
    again === true && P.MODE === "live" && P.readyCount === 2 && c.filter(x => x.rpc).map(rpcText).join() === "hq_is_owner {} -> true" && reads(c) === "agent_status,today_deck" && sb.S.channels === 1 && P.redirect === null,
    { mode: P.MODE, ready: P.readyCount, calls: c.map(x => x.rpc || x.from) });
  // A refresh already on its way when he signs out keeps nothing when it lands (independent review of #172).
  sb.db.cards.push({ id: 8, bucket: "inputs", kind: "fyi", source: "haas-sync", title: "Room change", status: "new", created_at: iso(1) });
  const flying = P.F.refresh(); sb.S.session = null; P.auth("SIGNED_OUT"); await flying; await settle();
  ok("chain 12: a refresh still on its way at sign-out puts nothing back on the table",
    P.signin === "signin" && P.waiting() === 0 && P.AGENTS.length === 0 && P.MODE === "" && P.V.stale === false && T.pending() === 0, { waiting: P.waiting(), agents: P.AGENTS.length });
  // Two SIGNED_IN events before the deferred boot runs (supabase-js can send two) boot the page once.
  sb.S.session = { user: { id: "yitzy" } }; since();
  const first = P.auth("SIGNED_IN"), second = P.auth("SIGNED_IN"); await T.advance(0); c = since();
  ok("chain 12: two SIGNED_IN events in a row boot the page once: one owner check, one channel, one set of polls",
    first === true && second === false && P.readyCount === 3 && c.filter(x => x.rpc).length === 1 && sb.S.channels === 1 && T.pending() === 2, { first, second, ready: P.readyCount, rpcs: c.filter(x => x.rpc).length, channels: sb.S.channels, pending: T.pending() });
  // A decision on its way at sign-out: the database still records it, but the page draws nothing after.
  P.showCard(8); const hooksAt = P.V.hooks.length;
  const deciding = P.decide("approve"); sb.S.session = null; P.auth("SIGNED_OUT"); await deciding; await settle();
  const drawnAfter = P.V.hooks.slice(hooksAt).filter(h => /^(leave|left|settle|empty)$/.test(h));
  ok("chain 12: a decision on its way at sign-out draws nothing afterwards and opens no next card",
    drawnAfter.length === 0 && P.openCard === null && P.signin === "signin" && sb.db.cards.find(x => x.id === 8).status === "done" && T.pending() === 0, { drawnAfter, open: P.openCard });
});

// ---------------- the fake keeps the real rules (else the chain proves nothing) ----------------
const F = FakeSupabase(T); F.db.cards.push({ id: 1, status: "new" }, { id: 2, status: "new", proposed_action: { type: "x" } }, { id: 3, status: "snoozed", snoozed_until: iso(-1) });
const out = [];
for (const [n, a] of [["hq_swipe", { p_card: 1, p_dir: "up", p_snooze_until: iso(-1) }], ["hq_swipe", { p_card: 1, p_dir: "up", p_snooze_until: null }], ["hq_revise", { p_card: 1, p_note: "  " }],
  ["hq_swipe", { p_card: 1, p_dir: "right" }], ["hq_swipe", { p_card: 1, p_dir: "right" }], ["hq_revise", { p_card: 1, p_note: "x" }], ["hq_swipe", { p_card: 2, p_dir: "right" }], ["hq_swipe", { p_card: 3, p_dir: "right" }]]) {
  const r = await F.rpc(n, a); out.push(r.error ? r.error.code : r.data);
}
ok("fake: follows hq_swipe and hq_revise: past or missing snooze refused, empty note refused, decided card P0003, action type approves, a passed snooze is back in the deck",
  out.join() === "P0001,P0001,P0001,done,P0003,P0003,approved,done", out);
ok("fake: its messages are the database's own words", sql.includes("'hq_swipe: snooze needs a future time'") && sql.includes("'hq_revise: a note is required'") && sql.includes("'hq_swipe: card % is already %', p_card, c.status using errcode = 'P0003'") && sql.includes("'hq_revise: card % is not in the deck', p_card using errcode = 'P0003'"));

console.log(failed ? failed + " failed" : "all pass");
process.exit(failed ? 1 : 0);
})().catch(e => { console.log("FAIL crashed: " + (e && e.stack || e)); process.exit(1); });
