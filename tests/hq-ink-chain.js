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
const M = require("../hq/ink/map.js"), ST = require("../hq/ink/store.js"), AUTH = require("../hq/auth.js");
const app = fs.readFileSync(path.join(repo, "hq", "ink", "app.js"), "utf8");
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
  const S = { session: null, owner: false, network: true, channels: 0 };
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
      signOut: async () => { S.session = null; return { error: null }; },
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

// ---------------- the page, as app.js runs it, without the DOM ----------------
// Each function below follows the same-named function in hq/ink/app.js call for call, minus drawing and animation.
// The check "chain: the page model follows app.js" pins that correspondence so the two cannot drift apart quietly.
function Page(sb, T) {
  const P = { DECKS: M.group([]), AGENTS: [], API: null, DEC: null, MODE: "", openCard: null, settling: false, pending: false,
    line: "", notice: "", stale: false, state: "Walking out to the field.", redirect: null, readyCount: 0, demoCalls: 0, polls: [] };
  const demo = { deck: async () => { P.demoCalls++; return [{ id: 999, title: "sample", bucket: "inputs", kind: "fyi" }]; }, agents: async () => { P.demoCalls++; return []; } };
  P.waiting = () => P.DECKS.reduce((n, d) => n + d.cards.length, 0);
  P.allCards = () => P.DECKS.reduce((a, d) => a.concat(d.cards), []);
  P.showCard = id => { P.openCard = id; P.line = ""; };
  P.closeCard = () => { if (P.openCard == null) return; P.openCard = null; P.line = ""; };
  P.apply = (deckRows, agentRows) => {
    P.AGENTS = M.cast(agentRows); P.FIGS = M.place(P.AGENTS);
    const was = P.openCard != null ? M.find(P.DECKS, P.openCard) : null;
    const res = M.merge(P.DECKS, M.cards(deckRows, T.now()), P.openCard);
    P.DECKS = res.decks;
    if (res.vanished) { P.closeCard(); P.notice = "That card was already handled"; }
    if (res.vanished && was) { const next = M.nextCard(P.DECKS, was.di, was.i); if (next != null) T.set(() => P.showCard(next), 600); }
  };
  P.refresh = async () => {
    if (!P.API) return;
    if (P.settling) { P.pending = true; return; }
    try { const r = await Promise.all([P.API.deck(), P.API.agents()]); if (P.settling) { P.pending = true; return; } P.apply(r[0], r[1]); P.stale = false; }
    catch (e) { P.stale = true; }
  };
  P.flush = () => { if (P.pending && !P.settling) { P.pending = false; return P.refresh(); } };
  P.decide = async (verb, note) => {
    const hit = M.find(P.DECKS, P.openCard); if (!hit || !P.DEC || P.DEC.busy() || P.settling) return;
    const card = hit.card;
    P.line = ""; P.settling = true;
    const res = await P.DEC.decide(card, verb, note);
    if (!res.ok) {
      P.settling = false;
      if (res.handled) { await P.handledElsewhere(res.line); return; }
      P.line = res.line; await P.flush(); return;
    }
    const now = M.find(P.DECKS, card.key) || hit, d = now.d, i = now.i, di = P.DECKS.indexOf(d);
    d.cards.splice(i, 1); P.openCard = null;
    const next = M.nextCard(P.DECKS, di, i);
    if (next != null) P.showCard(next);
    P.settling = false; P.pending = true; await P.flush();
  };
  P.handledElsewhere = async line => {
    const was = M.find(P.DECKS, P.openCard); P.closeCard(); P.notice = line || "That card was already handled";
    if (was) was.d.cards.splice(was.i, 1);
    await P.refresh();
    const next = was ? M.nextCard(P.DECKS, was.di, was.i) : null;
    if (next != null) T.set(() => P.showCard(next), 500);
  };
  P.ready = (api, mode, first) => {
    P.API = api; P.MODE = mode; P.DEC = ST.Decider(api); P.state = null; P.readyCount++;
    P.apply(first.deck, first.agents);
    if (api.live) { let t = 0; api.live(() => { T.clear(t); t = T.set(P.refresh, 1500); }); }
    T.set(() => P.refresh(), 60000, 60000);
  };
  P.boot = () => ST.boot({ client: sb, local: false, search: "", demo, clock: T.clock,
    go: url => { P.redirect = url; },
    fail: msg => { P.state = "Could not load HQ: " + msg; },
    retry: again => T.set(again, 60000),
    ready: (api, mode, first) => P.ready(api, mode, first) });
  // The album page: the three sentences and whether the red seal shows.
  P.person = id => { const a = P.AGENTS.find(x => x.id === id); return { agent: a, seal: M.needsYou(a, P.allCards(), P.AGENTS), lines: M.lines(a.row, T.now()) }; };
  P.where = id => { const h = M.find(P.DECKS, id); return h ? h.d.id + "#" + h.i : null; };
  P.decks = () => P.DECKS.map(d => d.id + ":" + d.cards.map(c => c.id).join(",")).join(" | ");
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

// ---- chain 01: signed out, then signed in but not the owner. Both go to /hq/ and read nothing. ----
sb.S.session = null;
await P.boot(); await settle();
let c = since();
ok("chain 01: signed out redirects, nothing queried",
  P.redirect === "/hq/" && c.length === 0 && P.readyCount === 0 && P.demoCalls === 0 && P.state === "Walking out to the field." && T.pending() === 0, { redirect: P.redirect, calls: c, pending: T.pending() });
P.redirect = null; sb.S.session = { user: { id: "someone-else" } }; sb.S.owner = false;
await P.boot(); await settle();
c = since();
ok("chain 01: signed in but not the owner also redirects; only hq_is_owner is asked, nothing is read",
  P.redirect === "/hq/" && c.length === 1 && rpcText(c[0]) === "hq_is_owner {} -> false" && P.readyCount === 0 && P.demoCalls === 0 && T.pending() === 0, c.map(rpcText));
// The ink page writes its own gate instead of loading hq/auth.js. Run both on the same sessions: they must agree.
const gateCases = [["signed out", null, false, false], ["not the owner", { user: { id: "x" } }, false, false], ["the owner", { user: { id: "y" } }, true, false], ["owner check fails", { user: { id: "z" } }, true, true]];
const agree = [];
for (const [label, session, owner, down] of gateCases) {
  const g1 = FakeSupabase(T); g1.S.session = session; g1.S.owner = owner; g1.S.network = !down;
  const ink = await ST.gate(g1);
  const g2 = FakeSupabase(T); g2.S.session = session; g2.S.owner = owner; g2.S.network = !down;
  let view = null; await AUTH.boot(g2, { show: v => { view = v; }, onSignIn() {}, onSignOut() {} }, { origin: "https://bitzyspider.com" });
  const inkSays = ink.redirect ? "go to /hq/" : ink.ok ? "show the page" : ink.error ? "error" : "?";
  const authSays = view === "signin" || view === "denied" ? "go to /hq/" : view === "deck" ? "show the page" : view === "error" ? "error" : "?";
  agree.push(label + ": ink " + inkSays + ", /hq/ " + authSays + (ink.redirect && ink.redirect !== "/hq/" ? " (redirect " + ink.redirect + ")" : ""));
}
ok("chain 01: the ink gate and hq/auth.js decide the same on every session state", agree.join() === "signed out: ink go to /hq/, /hq/ go to /hq/,not the owner: ink go to /hq/, /hq/ go to /hq/,the owner: ink show the page, /hq/ show the page,owner check fails: ink error, /hq/ error", agree);

// ---- chain 02: the chain restarts signed in with the network down. It says so, shows no sample data, and the next poll loads. ----
P.redirect = null; sb.S.session = { user: { id: "yitzy" } }; sb.S.owner = true; sb.S.network = false;
await P.boot(); await settle();
c = since();
const failedOnce = P.state;
ok("chain 02: first load fails loudly, no sample data",
  failedOnce === "Could not load HQ: TypeError: Failed to fetch" && P.readyCount === 0 && P.demoCalls === 0 && P.waiting() === 0 && P.redirect === null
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
  P.readyCount === 1 && P.MODE === "live" && P.state === null && P.demoCalls === 0 && c.filter(x => x.rpc).map(rpcText).join() === "hq_is_owner {} -> true" && reads(c) === "agent_status,today_deck" && sb.S.channels === 1, { mode: P.MODE, state: P.state, calls: c.map(x => x.rpc || x.from) });

// ---- chain 03: 5 figures in the right states, 6 cards in the right decks ----
const figs = P.AGENTS.map(a => a.id + "=" + a.state + "/" + a.motion + (a.asleep ? "/asleep" : "")).join(", ");
const zoneOf = id => { const f = P.FIGS.find(x => x.id === id), z = Object.keys(M.ZONE).find(k => M.ZONE[k].some(p => p[0] === f.x && p[1] === f.y)) || Object.keys(M.SPOT).find(k => M.SPOT[k][0] === f.x && M.SPOT[k][1] === f.y); return z; };
const faces = P.allCards().map(x => x.id + ":" + x.title).join(", ");
ok("chain 03: load shows 5 figures in the right states and 6 cards in the right decks",
  figs === "applier=idle/stretch, cmg=stuck/caller, gmail=work/lift, planner=idle/sleep/asleep, warden=watch/watchB"
  && ["applier", "cmg", "gmail", "planner", "warden"].map(zoneOf).join() === "idle,stuck,work,idle,watch"
  && P.decks() === "startup:1,2 | hackathon:3 | community:4 | inputs:5,6" && P.waiting() === 6 && P.openCard === null
  && faces === "1:Send a Letter, 2:Gather Stone, 3:Reinforce the Gate, 4:Secure Supplies, 5:Scout the Wilds, 6:Train the Militia"
  && P.allCards().find(x => x.id === 4).batch === true && c.filter(x => x.rpc).length === 1,
  { figs, zones: ["applier", "cmg", "gmail", "planner", "warden"].map(zoneOf), decks: P.decks(), faces });

// ---- chain 04: open the email card. Approve fails once on the network; the card stays; the retry goes through; the to-do opens. ----
P.showCard(1);
sb.faults.push({ when: x => x.rpc === "hq_swipe" && x.args.p_card === 1, mode: "throw", message: "Failed to fetch" });
await P.decide("approve"); c = since();
const after1 = { open: P.openCard, line: P.line, waiting: P.waiting(), status: sb.db.cards.find(x => x.id === 1).status, rpcs: c.filter(x => x.rpc).map(rpcText), reads: reads(c) };
await P.decide("approve"); c = since();
const swipes1 = sb.rpcs().filter(x => x.rpc === "hq_swipe" && x.args.p_card === 1);
ok("chain 04: open the email card, approve fails once, card stays, retry succeeds, next card opens by itself",
  after1.open === 1 && after1.line === "Not saved: Failed to fetch. Try again." && after1.waiting === 6 && after1.status === "new" && after1.reads === ""
  && J(after1.rpcs) === J(['hq_swipe {"p_card":1,"p_dir":"right","p_snooze_until":null,"p_veto":[],"p_edit":null} -> fault: Failed to fetch'])
  && c.filter(x => x.rpc).map(rpcText).join() === 'hq_swipe {"p_card":1,"p_dir":"right","p_snooze_until":null,"p_veto":[],"p_edit":null} -> approved'
  && swipes1.filter(x => x.out === "approved").length === 1 && swipes1.length === 2
  && P.openCard === 2 && P.line === "" && P.waiting() === 5 && P.decks() === "startup:2 | hackathon:3 | community:4 | inputs:5,6" && reads(c) === "agent_status,today_deck",
  { after1, open: P.openCard, decks: P.decks(), rpcs: c.map(x => x.rpc ? rpcText(x) : x.from) });

// ---- chain 05: send back the to-do. An empty note is refused with no call; with a note it is sent. ----
await P.decide("back", "   "); c = since();
const empty = { line: P.line, open: P.openCard, calls: c.length };
await P.decide("back", "  Make it shorter, lead with the Cornell story.  "); c = since();
ok("chain 05: send back the to-do with an empty note is refused, then with a note it is sent",
  empty.line === "Write a note first" && empty.open === 2 && empty.calls === 0
  && c.filter(x => x.rpc).map(rpcText).join() === 'hq_revise {"p_card":2,"p_note":"Make it shorter, lead with the Cornell story."} -> revising'
  && sb.db.cards.find(x => x.id === 2).status === "revising" && P.openCard === 3 && P.waiting() === 4 && P.decks() === "startup: | hackathon:3 | community:4 | inputs:5,6",
  { empty, rpcs: c.map(x => x.rpc ? rpcText(x) : x.from), open: P.openCard, decks: P.decks() });

// ---- chain 06: an agent files a card while the alert is open. Realtime says a run changed; one refresh follows. ----
sb.db.cards.splice(2, 0, JSON.parse(J(LIVE_CARD)));      // ranks ahead of the open alert in its own deck
sb.push("runs", { source: "beeper", cards_upserted: 1 }); await T.advance(700);
sb.push("runs", { source: "beeper", finished_at: iso(0) });
const beforeDebounce = { calls: since().length, waiting: P.waiting() };
await T.advance(1500); c = since();
ok("chain 06: a realtime card arrives while the alert is open, count rises, open card unmoved",
  beforeDebounce.calls === 0 && beforeDebounce.waiting === 4 && reads(c) === "agent_status,today_deck" && c.filter(x => x.rpc).length === 0
  && P.waiting() === 5 && P.openCard === 3 && P.where(3) === "hackathon#0" && P.where(7) === "hackathon#1" && P.notice === "",
  { beforeDebounce, reads: reads(c), waiting: P.waiting(), open: P.openCard, decks: P.decks() });

// ---- chain 07: the alert was handled on the phone before Approve here. P0003, the handled line, the next card opens. ----
sb.elsewhere(3, "done");               // an alert has no action, so the phone marked it done
await P.decide("approve"); c = since();
const right3 = 'hq_swipe {"p_card":3,"p_dir":"right","p_snooze_until":null,"p_veto":[],"p_edit":null} -> P0003: hq_swipe: card 3 is already done';
const mid7 = { open: P.openCard, notice: P.notice, line: P.line };
await T.advance(500);
ok("chain 07: the alert was handled elsewhere, P0003, handled line, next card opens",
  c.filter(x => x.rpc).map(rpcText).join() === right3 && reads(c) === "agent_status,today_deck"
  && mid7.open === null && mid7.notice === "That card was already handled" && mid7.line === ""
  && P.openCard === 7 && P.waiting() === 4 && P.decks() === "startup: | hackathon:7 | community:4 | inputs:5,6",
  { rpcs: c.map(x => x.rpc ? rpcText(x) : x.from), mid7, open: P.openCard, decks: P.decks() });

// ---- chain 08: put the birthday down, open the batch. It has no approve; set aside sends 06:00 tomorrow, device time. ----
P.notice = ""; P.closeCard(); P.showCard(4);
await P.decide("approve"); c = since();
const noApprove = { line: P.line, open: P.openCard, calls: c.length };
await P.decide("aside"); c = since();
ok("chain 08: the batch card has no approve, set aside sends the right time",
  noApprove.line === "Choose rows on the deck" && noApprove.open === 4 && noApprove.calls === 0
  && c.filter(x => x.rpc).map(rpcText).join() === 'hq_swipe {"p_card":4,"p_dir":"up","p_snooze_until":"' + AWAY + '","p_veto":[],"p_edit":null} -> snoozed'
  && sb.db.cards.find(x => x.id === 4).snoozed_until === AWAY && P.openCard === 5 && P.waiting() === 3 && P.decks() === "startup: | hackathon:7 | community: | inputs:5,6",
  { noApprove, rpcs: c.map(x => x.rpc ? rpcText(x) : x.from), open: P.openCard, decks: P.decks() });

// ---- chain 09: approve the note with no action. The database marks it done, not approved. ----
await P.decide("approve"); c = since();
ok("chain 09: approve the fyi with no action, status done",
  c.filter(x => x.rpc).map(rpcText).join() === 'hq_swipe {"p_card":5,"p_dir":"right","p_snooze_until":null,"p_veto":[],"p_edit":null} -> done'
  && sb.db.cards.find(x => x.id === 5).status === "done" && sb.db.cards.find(x => x.id === 1).status === "approved"
  && P.openCard === 6 && P.waiting() === 2 && P.decks() === "startup: | hackathon:7 | community: | inputs:6",
  { rpcs: c.map(x => x.rpc ? rpcText(x) : x.from), open: P.openCard, decks: P.decks() });

// ---- chain 10: the applier's next run fails. The minute poll picks it up: the figure falls and its album page shows the seal. ----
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
  && P.openCard === 6 && P.waiting() === 2 && sb.db.cards.find(x => x.id === 4).status === "snoozed" && P.where(4) === null,
  { before: [before10.agent.state, before10.seal.on], after: [after10.agent.state, after10.agent.motion, zoneOf("applier"), after10.seal.on, after10.lines.now], dots: M.dots(runs10) });

// ---- chain 11: decide what is left. The table reports clear and the field's sealed card is gone. ----
await P.decide("approve"); c = since();
const mid11 = { open: P.openCard, rpcs: c.filter(x => x.rpc).map(rpcText).join() };
await P.decide("approve"); c = since();
const tableNames = P.DECKS.map(d => d.name + " " + (d.cards.length ? d.cards.length + " waiting" : "clear")).join(", ");
const sealed = P.AGENTS.map(a => M.needsYou(a, P.allCards(), P.AGENTS)).filter(n => n.card).length;
ok("chain 11: decide the remaining cards, table reports clear, sealed card gone",
  mid11.open === 7 && mid11.rpcs === 'hq_swipe {"p_card":6,"p_dir":"right","p_snooze_until":null,"p_veto":[],"p_edit":null} -> approved'
  && c.filter(x => x.rpc).map(rpcText).join() === 'hq_swipe {"p_card":7,"p_dir":"right","p_snooze_until":null,"p_veto":[],"p_edit":null} -> approved'
  && P.openCard === null && P.waiting() === 0 && tableNames === "Startup clear, Hackathon clear, Community clear, Inputs clear" && sealed === 0
  && M.tableStack(0).faceUp === 0 && M.fieldStack(P.waiting()).layers === 0 && P.line === "" && P.notice === "",
  { mid11, open: P.openCard, waiting: P.waiting(), tableNames, sealed });

// ---- chain 12: every write the whole chain made, in order, with its arguments and what the database said ----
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

// ---------------- the page model follows app.js ----------------
const flat = app.replace(/\s+/g, "");
const anchors = {
  "decide asks the decider, then handled elsewhere": /constres=awaitDEC\.decide\(card,verb,note\);if\(!res\.ok\)\{settling=false;[^}]*if\(res\.handled\)\{awaithandledElsewhere\(res\.line\);return\}setLine\(res\.line\)/,
  "decide removes the card, then opens the next": /constnow=M\.find\(DECKS,card\.key\)\|\|hit[\s\S]*?d\.cards\.splice\(i,1\)[\s\S]*?constnext=M\.nextCard\(DECKS,di,i\)[\s\S]*?showCard\(next\)[\s\S]*?settling=false;pending=true;flush\(\);\}/,
  "handled elsewhere: close, say so, drop, refresh, next": /asyncfunctionhandledElsewhere\(line\)\{constwas=M\.find\(DECKS,openCard\);closeCard\(\);notice\(line\|\|'Thatcardwasalreadyhandled'\);if\(was\)was\.d\.cards\.splice\(was\.i,1\);awaitrefresh\(\);layoutTable\(false\);constnext=was\?M\.nextCard\(DECKS,was\.di,was\.i\):null;if\(next!=null\)setTimeout\(\(\)=>showCard\(next\),500\);\}/,
  "apply merges around the open card": /constres=M\.merge\(DECKS,M\.cards\(deckRows,Date\.now\(\)\),openCard\);DECKS=res\.decks;/,
  "a vanished card closes, says so, and the next opens": /if\(res\.vanished\)\{closeCard\(\);notice\('Thatcardwasalreadyhandled'\)\}[\s\S]*?if\(res\.vanished&&was\)\{constnext=M\.nextCard\(DECKS,was\.di,was\.i\);if\(next!=null\)setTimeout\(\(\)=>showCard\(next\),600\)\}/,
  "refresh waits while a decision settles, and a failed refresh keeps the picture": /asyncfunctionrefresh\(\)\{if\(!API\)return;if\(settling\|\|busy\)\{pending=true;return\}try\{constr=awaitPromise\.all\(\[API\.deck\(\),API\.agents\(\)\]\);if\(settling\)\{pending=true;return\}apply\(r\[0\],r\[1\]\);[^}]*\}catch\(e\)\{\$\('#stale'\)\.classList\.add\('on'\)\}/,
  "ready: decider, realtime debounced 1500 ms, poll every minute": /API=api;MODE=mode;DEC=ST\.Decider\(api\);[\s\S]*?apply\(first\.deck,first\.agents\);if\(api\.live\)\{lett=0;api\.live\(\(\)=>\{clearTimeout\(t\);t=setTimeout\(refresh,1500\)\}\)\}setInterval\(\(\)=>\{if\(!document\.hidden\)refresh\(\)\},60000\);/,
  "boot: failure says so and retries on the next poll": /fail:msg=>showState\('CouldnotloadHQ:'\+msg,true\),retry:again=>setTimeout\(again,60000\),/
};
const missing = Object.keys(anchors).filter(k => !anchors[k].test(flat));
ok("chain: the page model follows app.js (decide, handled elsewhere, refresh, realtime, poll, retry)", missing.length === 0, missing);

console.log(failed ? failed + " failed" : "all pass");
process.exit(failed ? 1 : 0);
})().catch(e => { console.log("FAIL crashed: " + (e && e.stack || e)); process.exit(1); });
