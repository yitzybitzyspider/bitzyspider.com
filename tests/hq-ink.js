// HQ ink view (issue #140, D-078): personas, states, decks, card faces, sentences, the store's calls, the gate,
// the refresh merge, and the page's wiring to the database.  node tests/hq-ink.js
"use strict";
const fs = require("fs"), path = require("path");
const repo = path.join(__dirname, ".."), dir = path.join(repo, "hq", "ink");
const M = require("../hq/ink/map.js"), ST = require("../hq/ink/store.js"), DEMO = require("../hq/ink/demo.js");
const S = require("./lib/schema.js").load(path.join(repo, "supabase", "migrations"));
let failed = 0;
const ok = (name, cond, extra) => { console.log((cond ? "pass " : "FAIL ") + name + (cond || extra === undefined ? "" : "  -> " + JSON.stringify(extra))); if (!cond) failed++; };
const read = f => fs.readFileSync(path.join(dir, f), "utf8");
// The ink page is HQ: it is hq/index.html, and hq/ink/index.html only sends old links there (issue #172).
const html = fs.readFileSync(path.join(repo, "hq", "index.html"), "utf8"), redirectHtml = read("index.html"), app = read("app.js"), mapJs = read("map.js"), storeJs = read("store.js"), flowJs = read("flow.js");
const row = (name, extra) => Object.assign({ name, title: name + " title", kind: "collector", state: "ok", on_demand: false }, extra || {});
const shuffle = (a, seed) => { a = a.slice(); let s = seed; for (let i = a.length - 1; i > 0; i--) { s = (s * 9301 + 49297) % 233280; const j = Math.floor(s / 233280 * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

(async () => {
// ---------------- persona (choice 14) ----------------
const TABLE14 = [
  ["The Listener", "lantern", ["gmail", "gmail-triage", "email"]],
  ["The Messenger", "youth", ["beeper", "beeper-replies", "executor-beeper"]],
  ["The Herald", "drummer", ["birthdays", "contacts", "facebook", "fb-birthdays", "executor-contacts"]],
  ["The Scholar", "porter", ["haas", "haas-sync"]],
  ["The Scout", "traveller", ["cmg", "jobs"]],
  ["The Lookout", "elder", ["planner", "plan"]],
  ["The Carter", "carrier", ["obsidian-export", "export"]],
  ["The Scribe", "scribe", ["applier"]],
  ["The Joiner", "joiner", ["reviser"]],
  ["The Rigger", "rigger", ["command"]],
  ["The Sentry", "sentry", ["warden"]],
  ["The Almoner", "almoner", ["warden-reasoning", "audit-daily"]]
];
TABLE14.forEach(([persona, portrait, names]) => {
  const got = names.map(n => M.cast([row(n)])[0]);
  ok("persona: each named agent gets its persona: " + persona + " (" + names.join(", ") + ")", got.every(a => a.name === persona && a.portrait === portrait), got.map(a => [a.id, a.name, a.portrait]));
});
const two = M.cast([row("gmail"), row("email")]);
ok("persona: two agents on one persona, the second falls to the pool", two.find(a => a.id === "email").name === "The Listener" && two.find(a => a.id === "gmail").name === "The Mason" && two.find(a => a.id === "gmail").portrait === "miner", two.map(a => [a.id, a.name]));
const POOLNAMES = ["The Mason", "The Tiller", "The Digger", "The Sawyer", "The Night Porter", "The Brewer", "The Ostler", "The Tollman", "The Diver", "The Ferryman"];
const unknown = ["zeta", "alpha", "mike", "delta", "kilo"].map(n => row(n));
const c1 = M.cast(unknown), c2 = M.cast(shuffle(unknown, 7)), names1 = c1.map(a => a.id + "=" + a.name).join(), names2 = c2.map(a => a.id + "=" + a.name).join();
ok("persona: unknown agents take pool personas in name order, same result on a shuffled list", names1 === "alpha=The Mason,delta=The Tiller,kilo=The Digger,mike=The Sawyer,zeta=The Night Porter" && names1 === names2, [names1, names2]);
ok("persona: the pool ends with the Ferryman, drawn as the injured portrait", M.POOL.map(p => p.name).join() === POOLNAMES.join() && M.POOL[0].portrait === "miner" && M.POOL[9].portrait === "injured");
const twelve = []; for (let i = 0; i < 12; i++) twelve.push(row("u" + String(i).padStart(2, "0"), { title: "Unknown " + i }));
const c12 = M.cast(twelve);
ok("persona: pool exhausted, the rest are named by title and share the traveller", c12.slice(0, 10).map(a => a.name).join() === POOLNAMES.join() && c12[10].name === "Unknown 10" && c12[11].name === "Unknown 11" && c12[10].portrait === "traveller" && c12[11].portrait === "traveller", c12.slice(9).map(a => [a.name, a.portrait]));
const tk = M.cast([row("ticket-140"), row("ticket-141", { state: "running" }), row("warden", { kind: "auditor" })]);
ok("persona: ticket- names are not drawn", tk.length === 1 && tk[0].id === "warden", tk.map(a => a.id));
ok("persona: the role line is the title, then the kind in plain words", M.cast([row("warden", { kind: "auditor", title: "Warden" })])[0].role === "Warden: checks the others." && M.cast([row("x", { kind: "executor", title: "Send it" })])[0].role === "Send it: carries out what you approved." && M.cast([row("x", { kind: "worker", title: "W" })])[0].role === "W: drafts or does the work." && M.cast([row("x", { kind: "collector", title: "C" })])[0].role === "C: gathers information.");
ok("persona: broken rows are skipped, duplicates drawn once", M.cast([null, {}, { name: "" }, row("cmg"), row("cmg")]).length === 1);

// ---------------- state (choice 15) ----------------
const lst = M.PERSONAS[0];
const st = (state, kind) => M.figure({ state, kind: kind || "collector" }, lst);
ok("state: running is working, in the middle (the persona's work motion)", st("running").zone === "work" && st("running").motion === lst.work);
ok("state: ok and an auditor is watching, on the rise", st("ok", "auditor").zone === "watch" && st("ok", "auditor").motion === lst.watch);
ok("state: ok and any other kind is resting", ["collector", "worker", "executor"].every(k => st("ok", k).zone === "idle" && st("ok", k).motion === lst.idle));
ok("state: never is resting", st("never").zone === "idle" && st("never").motion === lst.idle);
ok("state: late is stuck, calling out", st("late").zone === "stuck" && st("late").motion === "caller");
ok("state: failed and hung are fallen", st("failed").zone === "fallen" && st("hung").zone === "fallen" && st("hung").motion === "fallen");
const offA = M.cast([row("brief", { state: "off" })]);
ok("state: off is asleep, drawn at half strength", st("off").motion === "sleep" && st("off").asleep && M.place(offA)[0].a < M.place(M.cast([row("brief")]))[0].a * .51, M.place(offA)[0].a);
let threw = false, unk; try { unk = M.cast([row("x", { state: "exploded" }), row("y", { state: null }), row("z", { state: undefined })]); M.place(unk); } catch (e) { threw = e.message; }
ok("state: a state the page does not know rests and nothing throws", !threw && unk.every(a => a.state === "idle" && a.motion === M.POOL[unk.indexOf(a)].idle), threw || unk.map(a => [a.state, a.motion]));
const POSES = new Set((/const KIND=\{([\s\S]*?)\};/.exec(app)[1].match(/'(\w+)'/g) || []).map(s => s.slice(1, -1)));
const motions = M.PERSONAS.concat(M.POOL).reduce((a, p) => a.concat([p.work, p.idle, p.watch]), ["caller", "fallen", "sleep"]);
ok("state: every motion a persona uses exists in the drawing code", POSES.size >= 20 && motions.every(m => POSES.has(m)), motions.filter(m => !POSES.has(m)));
ok("state: each persona keeps one work, one idle and one watch motion of the right kind", M.PERSONAS.concat(M.POOL).every(p => /crouch|hoe|dig|saw|write|read|sweep|lift|carry|hammer|hold|brace/.test(p.work) && /^(sit|sip|leanon|stretch|pace)$/.test(p.idle) && /^(watchA|watchB|watchC|drum)$/.test(p.watch)));

// ---------------- deck (choice 11) ----------------
const now = Date.parse("2026-11-29T12:00:00Z"), at = h => new Date(now + h * 3600e3).toISOString();
const deckRows = [["startup", 1], ["inputs", 2], ["other", 3], ["community", 4], ["hackathon", 5], ["startup", 6], ["weird", 7], [undefined, 8]].map(([b, id]) => ({ id, bucket: b, kind: "do", title: "t" + id, source: "x" }));
const g = M.group(M.cards(deckRows, now));
ok("deck: each bucket lands in its deck, other goes to Inputs, order is kept", g.map(d => d.name).join() === "Startup,Hackathon,Community,Inputs" && g.map(d => d.cards.map(c => c.id).join("")).join("|") === "16|5|4|2378", g.map(d => d.cards.map(c => c.id)));

// ---------------- card face (choice 12) ----------------
const FACE = [
  ["email_reply", { proposed_action: { type: "email_reply" } }, "Send a Letter", "0-0"],
  ["beeper_message", { proposed_action: { type: "beeper_message" } }, "Send a Letter", "0-0"],
  ["contacts_update", { proposed_action: { type: "contacts_update" } }, "Secure Supplies", "0-1"],
  ["kind batch", { kind: "batch" }, "Secure Supplies", "0-1"],
  ["command", { proposed_action: { type: "command" } }, "Train the Militia", "0-2"],
  ["kind alert", { kind: "alert" }, "Reinforce the Gate", "2-1"],
  ["kind plan", { kind: "plan" }, "Map the Land", "1-1"],
  ["kind birthday", { kind: "birthday" }, "Share Knowledge", "3-2"],
  ["kind fyi", { kind: "fyi" }, "Scout the Wilds", "1-0"],
  ["kind todo", { kind: "todo" }, "Gather Stone", "2-2"],
  ["kind do", { kind: "do" }, "Gather Stone", "2-2"],
  ["source haas-sync", { source: "haas-sync" }, "Translate Texts", "3-1"],
  ["source haas", { source: "haas" }, "Translate Texts", "3-1"],
  ["source applier", { source: "applier" }, "Repair the Wall", "2-0"],
  ["Beeper sign-in", { kind: "todo", source: "beeper", key: "beeper:signin" }, "The Barred Gate", "gate"],
  ["message to-do", { kind: "todo", source: "beeper-todos" }, "Answer the Runner", "runner"],
  ["warden alert", { kind: "alert", source: "warden" }, "The Watch Reports", "watch"],
  ["scholarship", { source: "scholarships", key: "scholarship:x" }, "Seek a Patron", "patron"],
  ["scholarship packet", { key: "scholarship-packet:x" }, "Seal the Petition", "petition"],
  ["anything else", { kind: "approve", source: "jobs" }, "Study History", "3-0"]
];
FACE.forEach(([label, r, title, art]) => { const f = M.face(Object.assign({ kind: "approve", source: "x" }, r)); ok("face: " + label + " is " + title, f.title === title && f.art === art, f); });
const firsts = [
  [{ kind: "alert", proposed_action: { type: "email_reply" } }, "Send a Letter"],
  [{ kind: "batch", proposed_action: { type: "command" } }, "Secure Supplies"],
  [{ kind: "alert", proposed_action: { type: "command" } }, "Train the Militia"],
  [{ kind: "plan", source: "haas" }, "Map the Land"],
  [{ kind: "do", source: "applier" }, "Gather Stone"],
  [{ kind: "approve", source: "haas", proposed_action: { type: "reply" } }, "Translate Texts"]
];
ok("face: each rule of choice 12 in order, first match wins", firsts.every(([r, t]) => M.face(r).title === t), firsts.map(([r]) => M.face(r).title));
ok("face: every card face image exists", FACE.every(f => fs.existsSync(path.join(dir, "assets", "cards", "face-" + f[3] + ".webp"))));
ok("face: days waiting is 0 today, 1 after 24 h, 3 after 3 days, 0 for a future or missing date",
  M.daysWaiting(at(-2), now) === 0 && M.daysWaiting(at(-24), now) === 1 && M.daysWaiting(at(-72), now) === 3 && M.daysWaiting(at(5), now) === 0 && M.daysWaiting(null, now) === 0 && M.daysWaiting("garbage", now) === 0,
  [M.daysWaiting(at(-2), now), M.daysWaiting(at(-24), now), M.daysWaiting(at(-72), now), M.daysWaiting(at(5), now)]);
const long = ("A very long card title that goes on " + "and on ".repeat(60)).slice(0, 300), lc = M.card({ id: 9, kind: "do", title: long }, now);
ok("face: a 300 character title is clamped on the face and whole on the sheet", long.length === 300 && lc.text.length <= M.FACE_MAX && lc.text.endsWith("…") && lc.head === long && /\.card \.txt\{[^}]*-webkit-line-clamp:3[^}]*overflow:hidden/.test(html), [lc.text.length, lc.head.length]);
const bare = M.card({ id: 1, kind: "approve", title: "Only a title", source: "x" }, now);
ok("face: a card with no proposed_action, no body_md and no raw shows its title only", bare.head === "Only a title" && M.sheet(bare).length === 0 && bare.draft === null && !bare.batch);

// ---------------- sheet (choice 13) ----------------
const full = M.card({ id: 2, kind: "do", title: "T", body_md: "Body **bold**.", source: "cmg",
  proposed_action: { type: "email_reply", draft: { to: "a@b.example", subject: "Re", text: "Hi" } }, raw: { todo_reason: "Needs your login.", last_note: "Shorter." } }, now);
const parts = M.sheet(full).map(p => p.k).join();
const onlyDraft = M.sheet(M.card({ id: 3, kind: "approve", title: "T", proposed_action: { type: "email_reply", draft: { text: "Hi" } } }, now));
const reasonNotTodo = M.sheet(M.card({ id: 4, kind: "approve", title: "T", raw: { todo_reason: "x" } }, now));
ok("sheet: body, draft, to-do reason and last note each appear only when present", parts === "body,draft,reason,note" && onlyDraft.map(p => p.k).join() === "draft" && onlyDraft[0].text === "Hi" && reasonNotTodo.length === 0, [parts, onlyDraft, reasonNotTodo]);
const fp = M.sheet(full);
ok("sheet: the draft shows To, Subject and text; the note reads as your last note", fp[1].text === "To: a@b.example\nSubject: Re\n\nHi" && fp[3].text === "Your last note: Shorter." && fp[2].text.indexOf("Needs your login.") > 0 && fp[0].text === "Body bold.", fp);
ok("sheet: a note is cut at 4000 characters before it is sent", ST.NOTE_MAX === 4000);
const evil = M.card({ id: 5, kind: "fyi", title: "<script>alert(1)</script>", body_md: "<img src=x onerror=alert(1)> and [x](javascript:alert(1))", raw: { last_note: "<b>hi</b>" } }, now);
const innerSets = [...app.matchAll(/(?:innerHTML|outerHTML)\s*\+?=\s*([^;]*)/g)].map(m => m[1]);
ok("sheet: markup in card text is shown as text", evil.head === "<script>alert(1)</script>" && evil.text === "<script>alert(1)</script>" && M.sheet(evil)[0].text === "<img src=x onerror=alert(1)> and x" && M.sheet(evil)[1].text === "Your last note: <b>hi</b>"
  && !/insertAdjacentHTML|document\.write/.test(app) && innerSets.every(v => !/\b(card|c|a|who|p|r|row|by|nd|L)\.(title|head|text|work|name|tag|role|draft|reason|lastNote|row|source|now|next|last)\b(?!\.length)/.test(v)), innerSets.filter(v => /card|\.name|\.tag|\.role/.test(v)));
ok("sheet: card faces, tags and the sheet are built with textContent", /mk\('div','ttl',card\.title\),mk\('p','txt',card\.text\)/.test(app) && /h2\.textContent=card\.head/.test(app) && /sm\.textContent=a\.tag/.test(app) && /mk\('p',p\.k,p\.text\)/.test(app));

// ---------------- album page (choices 16, 17) ----------------
const runs = n => { const out = []; for (let i = 0; i < n; i++) out.push({ started_at: at(-i), finished_at: i === 0 ? null : at(-i + .1), error: i === 2 ? "boom" : null }); return out; };
const d0 = M.dots(runs(0)), d3 = M.dots(runs(3)), d7 = M.dots(runs(7));
ok("dots: 0, 3 and 7 runs give 0, 3 and 5 dots, oldest first, error and running marked", d0.length === 0 && d3.join() === "fail,ok,live" && d7.length === 5 && d7.join() === "ok,ok,fail,ok,live", [d0, d3, d7]);
ok("dots: the note under the dots counts them plainly", M.dotsNote(d7) === "three clean, one fell, one running" && M.dotsNote([]) === "no runs on record" && M.dotsNote(["ok", "ok", "ok", "ok", "ok"]) === "five clean");
const T = Date.parse("2026-11-29T15:00:00Z"), t = (min) => new Date(T + min * 60e3).toISOString();
const L = (r) => M.lines(Object.assign({ on_demand: false, runs_24h: 4, cards_24h: 6 }, r), T);
const lines = {
  running: L({ state: "running", last_started_at: t(-3.2), next_due_at: t(25) }),
  ok: L({ state: "ok", last_finished_at: t(-120), next_due_at: t(25) }),
  late: L({ state: "late", last_ok_at: t(-400), next_due_at: t(-180) }),
  failed: L({ state: "failed", last_finished_at: t(-120), last_error: "HTTP 401: the mail token was revoked. Sign in again to renew it before Friday.", next_due_at: t(-5) }),
  hung: L({ state: "hung", last_started_at: t(-45) }),
  never: L({ state: "never", runs_24h: 0, cards_24h: 0 }),
  off: L({ state: "off", runs_24h: 1, cards_24h: 1 }),
  demand: L({ state: "ok", last_finished_at: t(-1), on_demand: true }),
  odd: L({ state: "who-knows", last_ok_at: t(-60) })
};
ok("lines: one sentence per state for now, next and last day (fixed clock)",
  lines.running.now === "Working for 3:12" && lines.ok.now === "Last ran 2 h ago" && lines.late.now === "Late: was due 3 h ago" &&
  lines.failed.now === "Failed 2 h ago: HTTP 401: the mail token was revoked. Sign in again to renew" && lines.hung.now === "Stuck: started 45 min ago, never finished" &&
  lines.never.now === "Has not run yet" && lines.off.now === "Switched off" && lines.odd.now === "Last ran 1 h ago" &&
  lines.ok.next === "Next run in 25 min" && lines.demand.next === "Runs on demand" && lines.failed.next === "Next run is due now" && lines.off.next === "Sleeps until switched back on" && lines.never.next === "Waiting for its first run" &&
  lines.ok.last === "4 runs and 6 cards in the last day" && lines.off.last === "1 run and 1 card in the last day" && lines.never.last === "No runs in the last day",
  Object.fromEntries(Object.entries(lines).map(([k, v]) => [k, v.now + " | " + v.next + " | " + v.last])));
ok("lines: the failure sentence carries the first 60 characters of the error", lines.failed.now.length === "Failed 2 h ago: ".length + 60);
const sealAgents = M.cast([row("email"), row("gmail"), row("warden", { kind: "auditor" }), row("cmg", { state: "late" }), row("jobs", { state: "failed" }), row("plan", { state: "hung" })]);
const sealCards = M.cards([{ id: 1, kind: "approve", title: "x", source: "gmail" }, { id: 2, kind: "approve", title: "y", source: "email-old" }, { id: 3, kind: "approve", title: "z", source: "warden" }], now);
const seal = id => M.needsYou(sealAgents.find(a => a.id === id), sealCards, sealAgents);
ok("seal: shows for a pending card or a late, failed or hung agent; one card seals one person", seal("gmail").card.id === 1 && !seal("email").on && seal("warden").card.id === 3 && seal("cmg").on && !seal("cmg").card && seal("jobs").on && seal("plan").on, ["email", "gmail", "warden", "cmg", "jobs", "plan"].map(i => [i, seal(i).on, seal(i).card && seal(i).card.id]));
const solo = M.cast([row("email")]), soloSeal = M.needsYou(solo[0], M.cards([{ id: 7, kind: "approve", title: "x", source: "gmail-triage" }], now), solo);
ok("seal: a card from an agent with no row of its own seals its persona", !!soloSeal.card && soloSeal.card.id === 7);
ok("seal: Prepared by names the persona, and the source when no one is drawn", M.preparedBy("email", sealAgents).name === "The Listener" && M.preparedBy("beeper", sealAgents).name === "The Messenger" && M.preparedBy("beeper", sealAgents).id === null && M.preparedBy("mystery", []).name === "mystery");
ok("portraits: every persona's picture exists", M.PERSONAS.concat(M.POOL).every(p => M.PORTRAITS[p.portrait] && fs.existsSync(path.join(dir, "assets", "people", M.PORTRAITS[p.portrait][0] + ".webp"))));

// ---------------- set aside time ----------------
const iso = d => { const x = new Date(d); return [x.getFullYear(), x.getMonth() + 1, x.getDate(), x.getHours(), x.getMinutes(), x.getSeconds()].join("-"); };
ok("aside time: always 06:00 on the next calendar day, device time", iso(M.asideTime(new Date(2026, 10, 29, 23, 59))) === "2026-11-30-6-0-0" && iso(M.asideTime(new Date(2026, 10, 30, 0, 30))) === "2026-12-1-6-0-0" && iso(M.asideTime(new Date(2026, 11, 31, 12, 0))) === "2027-1-1-6-0-0",
  [M.asideTime(new Date(2026, 10, 29, 23, 59)), M.asideTime(new Date(2026, 10, 30, 0, 30))].map(iso));

// ---------------- store (choice 6) ----------------
function fakeSb(o) {
  o = o || {}; const calls = [];
  const chain = table => { const q = { select(c) { calls.push({ from: table, select: c }); return q; }, eq(k, v) { q.eq_ = [k, v]; return q; }, order(k, x) { q.order_ = [k, x]; return q; }, limit(n) { q.limit_ = n; return q; },
    then(res, rej) { return Promise.resolve(o.from ? o.from(table, q) : { data: [], error: null }).then(res, rej); } }; return q; };
  return { calls, from: chain,
    rpc: async (name, args) => { calls.push({ rpc: name, args }); return o.rpc ? o.rpc(name, args, calls) : { data: null, error: null }; },
    auth: { getSession: async () => ({ data: { session: o.session === undefined ? { user: { id: "u" } } : o.session }, error: o.sessionError || null }),
      signOut: async () => { calls.push({ auth: "signOut" }); return { error: null }; },
      signInWithOAuth: async a => { calls.push({ auth: "oauth", a }); return o.oauthError ? { error: { message: o.oauthError } } : { data: {}, error: null }; } },
    channel: () => ({ on() { return this; }, subscribe() { return this; } }), removeChannel() {} };
}
const rpcs = sb => sb.calls.filter(c => c.rpc);
const clock = () => new Date(2026, 10, 29, 23, 59);
let sb = fakeSb(), store = ST.Store(sb, clock);
await store.approve({ id: 41, kind: "approve" });
ok("store: approve calls hq_swipe right with empty veto and null edit", JSON.stringify(rpcs(sb)) === JSON.stringify([{ rpc: "hq_swipe", args: { p_card: 41, p_dir: "right", p_snooze_until: null, p_veto: [], p_edit: null } }]), rpcs(sb));
sb = fakeSb(); store = ST.Store(sb, clock); await store.aside({ id: 42, kind: "do" });
ok("store: aside calls hq_swipe up with the snooze time", JSON.stringify(rpcs(sb)) === JSON.stringify([{ rpc: "hq_swipe", args: { p_card: 42, p_dir: "up", p_snooze_until: new Date(2026, 10, 30, 6, 0).toISOString(), p_veto: [], p_edit: null } }]), rpcs(sb));
sb = fakeSb(); store = ST.Store(sb, clock); await store.revise({ id: 43 }, "  make it shorter  ");
let emptyErr = null; try { await store.revise({ id: 43 }, "   \n "); } catch (e) { emptyErr = e; }
ok("store: revise passes the note; an empty note makes no call", JSON.stringify(rpcs(sb)) === JSON.stringify([{ rpc: "hq_revise", args: { p_card: 43, p_note: "make it shorter" } }]) && emptyErr && emptyErr.message === "Write a note first", rpcs(sb));
sb = fakeSb(); store = ST.Store(sb, clock); await store.revise({ id: 44 }, "x".repeat(5000));
ok("store: a note over 4000 characters is cut to 4000", rpcs(sb)[0].args.p_note.length === 4000);
sb = fakeSb(); store = ST.Store(sb, clock); let batchErr = null; try { await store.approve({ id: 45, kind: "batch", batch: true }); } catch (e) { batchErr = e; }
ok("store: a batch card has no approve path", batchErr && rpcs(sb).length === 0 && /Choose rows on the deck/.test(html), rpcs(sb));
sb = fakeSb({ rpc: () => ({ data: null, error: { message: "permission denied", code: "42501" } }) }); store = ST.Store(sb, clock); let rpcErr = null;
try { await store.approve({ id: 46, kind: "approve" }); } catch (e) { rpcErr = e; }
let readErr = null; try { await ST.Store(fakeSb({ from: () => ({ data: null, error: { message: "JWT expired" } }) })).deck(); } catch (e) { readErr = e; }
ok("store: an rpc error is thrown, not swallowed", rpcErr && rpcErr.message === "permission denied" && rpcErr.code === "42501" && readErr && readErr.message === "JWT expired");
sb = fakeSb({ from: (t, q) => ({ data: t === "runs" ? [{ started_at: "x" }] : [{ id: 1 }], error: null }) }); store = ST.Store(sb);
const rr = await store.runs("email"); const deckRead = await store.deck(), agentRead = await store.agents();
const runQ = sb.calls.find(c => c.from === "runs");
ok("store: reads all of today_deck and agent_status, and the last five runs of one agent", rr.length === 1 && deckRead.length === 1 && agentRead.length === 1 && runQ.select === "started_at,finished_at,error,cards_upserted" && sb.calls.filter(c => c.from).map(c => c.from + ":" + c.select).join() === "runs:started_at,finished_at,error,cards_upserted,today_deck:*,agent_status:*");

// The decider: one call at a time, failures say so and leave the card, P0003 means handled elsewhere.
const held = []; sb = fakeSb({ rpc: () => new Promise(r => { held.push(() => r({ data: null, error: null })); }) });
let dec = ST.Decider(ST.Store(sb, clock));
const p1 = dec.decide({ id: 50, kind: "approve" }, "approve"), p2p = dec.decide({ id: 50, kind: "approve" }, "approve");
await new Promise(r => setTimeout(r, 0)); held.forEach(f => f()); const [r1, p2] = await Promise.all([p1, p2p]);
ok("decide: a double click on Approve makes one call", rpcs(sb).length === 1 && p2.busy === true && r1.ok === true, rpcs(sb));
let fail = true; sb = fakeSb({ rpc: () => fail ? Promise.reject(new TypeError("Failed to fetch")) : { data: null, error: null } }); dec = ST.Decider(ST.Store(sb, clock));
const down = await dec.decide({ id: 51, kind: "approve" }, "approve"); fail = false; const retry = await dec.decide({ id: 51, kind: "approve" }, "approve");
ok("decide: the network is down: the card stays, the line shows, a retry works", down.ok === false && down.line === "Not saved: Failed to fetch. Try again." && !down.handled && retry.ok === true && rpcs(sb).length === 2, [down, retry]);
sb = fakeSb({ rpc: (n, a, calls) => calls.filter(c => c.rpc).length === 1 ? { data: null, error: { message: "hq_revise: card 52 is not in the deck", code: "P0001" } } : { data: null, error: null } }); dec = ST.Decider(ST.Store(sb, clock));
const bad = await dec.decide({ id: 52 }, "back", "note"), good = await dec.decide({ id: 52 }, "back", "note");
ok("decide: hq_swipe or hq_revise returns an error: the line shows and a retry works", bad.ok === false && /^Not saved: hq_revise/.test(bad.line) && good.ok === true, [bad, good]);
sb = fakeSb({ rpc: () => ({ data: null, error: { message: "hq_swipe: card 53 was handled elsewhere", code: "P0003" } }) }); dec = ST.Decider(ST.Store(sb, clock));
const handled = await dec.decide({ id: 53, kind: "approve" }, "approve");
ok("decide: P0003 means the card was already handled", handled.handled === true && handled.line === "That card was already handled");
sb = fakeSb(); dec = ST.Decider(ST.Store(sb, clock));
const e1 = await dec.decide({ id: 54 }, "back", "  "), e2 = await dec.decide({ id: 55, kind: "batch", batch: true }, "approve"), e3 = await dec.decide({ id: 56 }, "approve");
ok("decide: an empty note and a batch approve make no call; a bare card's approve still calls hq_swipe", e1.line === "Write a note first" && e2.line === "Choose rows on the deck" && e3.ok && rpcs(sb).length === 1 && rpcs(sb)[0].rpc === "hq_swipe", rpcs(sb));
ok("decide: the page waits for the answer before the card leaves (not optimistic)", /var mine = gen, res = await s\.dec\.decide\(card, verb, note\);\s*if \(mine !== gen\) return;[^\n]*\n\s*if \(!res\.ok\)/.test(flowJs) && flowJs.indexOf("d.cards.splice(i, 1)") > flowJs.indexOf("await s.dec.decide("));

// ---------------- next card (choice 10) ----------------
const mk = (deck, n, from) => { const out = []; for (let i = 0; i < n; i++) out.push({ id: from + i, deck, key: String(from + i) }); return out; };
const decksOf = (a, b, c, d) => M.group([].concat(mk("startup", a, 100), mk("hackathon", b, 200), mk("community", c, 300), mk("inputs", d, 400)));
let dk = decksOf(4, 0, 2, 1); dk[0].cards.splice(1, 1);          // decided card 101 in Startup, slot 1
const n1 = M.nextCard(dk, 0, 1);
let dk2 = decksOf(1, 0, 2, 1); dk2[0].cards.splice(0, 1);        // last Startup card decided
const n2 = M.nextCard(dk2, 0, 0);
let dk3 = decksOf(0, 0, 0, 1); dk3[3].cards.splice(0, 1);
const n3 = M.nextCard(dk3, 3, 0);
let dk4 = decksOf(3, 0, 0, 0); dk4[0].cards.splice(2, 1);        // the bottom card of three: wrap back up the same deck
const n4 = M.nextCard(dk4, 0, 2);
ok("next: after a decision the same deck's next card opens, then the next deck, then none", n1 === 102 && n2 === 300 && n3 === null && n4 === 100, [n1, n2, n3, n4]);

// ---------------- refresh (choices 9a, 10, edge cases) ----------------
const C = (id, deck) => ({ id, key: String(id), deck });
const prev = M.group([C(1, "startup"), C(2, "startup"), C(3, "startup"), C(4, "inputs")]);
const kept = M.merge(prev, [C(9, "startup"), C(1, "startup"), C(3, "startup"), C(2, "startup"), C(4, "inputs"), C(5, "community")], "2");
const gone = M.merge(prev, [C(1, "startup"), C(3, "startup"), C(4, "inputs")], "2");
const moved = M.merge(prev, [C(1, "startup"), C(3, "startup"), C(2, "inputs"), C(4, "inputs")], "2");
ok("refresh: an open card is kept in place; a vanished open card is reported; new cards are added; counts match",
  kept.decks[0].cards.findIndex(c => c.id === 2) === 1 && !kept.vanished && kept.decks[2].cards[0].id === 5 && kept.decks[0].cards.some(c => c.id === 9) && M.count(kept.decks) === 6 &&
  gone.vanished === true && M.count(gone.decks) === 3 && moved.decks[0].cards[1].id === 2 && M.count(moved.decks) === 4,
  { kept: kept.decks.map(d => d.cards.map(c => c.id)), gone: gone.vanished, moved: moved.decks.map(d => d.cards.map(c => c.id)) });
const was = M.find(prev, "2"), nextAfterGone = M.nextCard(gone.decks, was.di, was.i);
ok("refresh: the open card disappears in a refresh: the sheet closes with the line and the next card opens", nextAfterGone === 3 && /if \(res\.vanished\) \{ close\(\); notice\(HANDLED\); \}/.test(flowJs) && /res\.vanished && was\) \{ var next = M\.nextCard/.test(flowJs));
ok("refresh: nothing open, nothing reported", M.merge(prev, [], null).vanished === false && M.merge([], [C(1, "startup")], "1").vanished === false);
ok("refresh: a refresh waits while a decision is on its way", /if \(s\.settling \|\| paused\(\)\) \{ s\.pending = true; return; \}/.test(flowJs));

// ---------------- gate (issue #172: sign-in on this page) and demo (choice 19) ----------------
const envOf = (client, extra) => { const seen = { signin: null, fail: null, ready: null, left: [] }; return { seen, env: Object.assign({ client, local: false, search: "", demo: DEMO.api(),
  signin: v => { seen.signin = v; }, go: u => { seen.left.push(u); }, fail: m => { seen.fail = m; }, ready: (api, mode, first) => { seen.ready = { mode, first }; } }, extra || {}) }; };
const reads = sb => sb.calls.filter(c => c.from);
let out = fakeSb({ session: null }), e = envOf(out); await ST.boot(e.env);
ok("signed_out_shows_sign_in_and_calls_nothing: no session shows the sign-in line, no call of any kind, no sample data",
  e.seen.signin === "signin" && !e.seen.ready && !e.seen.fail && out.calls.length === 0, out.calls);
out = fakeSb({ rpc: n => ({ data: n === "hq_is_owner" ? false : null, error: null }) }); e = envOf(out); await ST.boot(e.env);
ok("not_owner_shows_sign_in: someone else is shown the not-yours line and signed out; only hq_is_owner is asked, nothing is read",
  e.seen.signin === "denied" && !e.seen.ready && reads(out).length === 0 && JSON.stringify(out.calls.map(c => c.rpc || c.auth)) === JSON.stringify(["hq_is_owner", "signOut"]), out.calls);
{
  const offline = fakeSb({ rpc: () => ({ data: false, error: null }) }); const scopes = [];
  offline.auth.signOut = async o => { scopes.push(o ? o.scope : "global"); return scopes.length === 1 ? { error: { message: "Failed to fetch" } } : { error: null }; };
  const x = envOf(offline); await ST.boot(x.env);
  ok("not_owner_shows_sign_in: if the server cannot be reached, the session is still dropped on this device", x.seen.signin === "denied" && scopes.join() === "global,local", scopes);
}
out = fakeSb({ rpc: () => ({ data: "true", error: null }) }); e = envOf(out); await ST.boot(e.env);
ok("not_owner_shows_sign_in: a truthy answer that is not true is not the owner", e.seen.signin === "denied" && !e.seen.ready && reads(out).length === 0);
ok("not_owner_shows_sign_in: the not-yours words are the old page's, word for word",
  (() => { const said = (fs.readFileSync(path.join(repo, "hq", "classic", "index.html"), "utf8").match(/<section id="v-denied"[\s\S]*?<p class="note">([^<]+)<\/p>/) || [])[1];
    return !!said && app.includes("denied:'" + said + "'"); })());
out = fakeSb({ rpc: () => ({ data: null, error: { message: "network down" } }) }); e = envOf(out); await ST.boot(e.env);
ok("gate: a failed owner check says so and reads nothing", e.seen.fail === "network down" && !e.seen.signin && !e.seen.ready && reads(out).length === 0);
out = fakeSb({ session: null, sessionError: { message: "storage blocked" } }); e = envOf(out); await ST.boot(e.env);
ok("gate: a session that cannot be read says so and calls nothing", e.seen.fail === "storage blocked" && !e.seen.signin && out.calls.length === 0);
out = fakeSb({ rpc: () => ({ data: true, error: null }), from: t => ({ data: t === "today_deck" ? [{ id: 1 }] : [{ name: "warden" }], error: null }) }); e = envOf(out); await ST.boot(e.env);
ok("owner_loads_field: the owner gets the live deck and agents, never the sign-in line, and is not signed out",
  e.seen.ready && e.seen.ready.mode === "live" && e.seen.ready.first.deck[0].id === 1 && e.seen.ready.first.agents[0].name === "warden" && !e.seen.signin && !out.calls.some(c => c.auth));
{
  // no_self_redirect_in_any_state: every state the gate can reach stays on the page; none hands back a place to go.
  const states = [["signed out", { session: null }], ["not the owner", { rpc: () => ({ data: false, error: null }) }], ["owner check fails", { rpc: () => ({ data: null, error: { message: "x" } }) }],
    ["session unreadable", { session: null, sessionError: { message: "x" } }], ["the owner", { rpc: () => ({ data: true, error: null }) }], ["owner, deck read fails", { rpc: () => ({ data: true, error: null }), from: () => ({ data: null, error: { message: "x" } }) }]];
  const left = [];
  for (const [label, o] of states) {
    const c = fakeSb(o), g = await ST.gate(c); const x = envOf(fakeSb(o)); await ST.boot(x.env);
    if (g.redirect || x.seen.left.length) left.push(label);
  }
  ok("no_self_redirect_in_any_state: no session state sends the page anywhere", left.length === 0, left);
  ok("no_self_redirect_in_any_state: the page has no redirect of its own (no location.replace or assign, no go hook)",
    !/location\.(replace|assign)\(|location\.href\s*=|go:url=>/.test(app) && !/\bredirect\b|env\.go\b/.test(storeJs + flowJs) && !/http-equiv="refresh"/.test(html));
}
// ink_path_redirects_keeping_query: /hq/ink/ runs one line that sends the visitor to /hq/ with the query and the hash.
{
  const inline = (redirectHtml.match(/<script>([\s\S]*?)<\/script>/) || [])[1] || "";
  const go = (search, hash) => { const seen = []; new Function("location", inline)({ search, hash, replace: u => seen.push(u), assign: u => seen.push("assign " + u) }); return seen.join("|"); };
  ok("ink_path_redirects_keeping_query: /hq/ink/?view=table&demo=1 goes to /hq/?view=table&demo=1, once, as a replace",
    go("?view=table&demo=1", "") === "/hq/?view=table&demo=1" && go("?demo=1", "") === "/hq/?demo=1" && go("", "") === "/hq/" && go("?view=person&id=warden", "#x") === "/hq/?view=person&id=warden#x", [go("?view=table&demo=1", ""), go("", "")]);
  ok("ink_path_redirects_keeping_query: the redirect page loads no script file and draws nothing, and without JavaScript it still goes to /hq/",
    !/<script src=/.test(redirectHtml) && /<meta http-equiv="refresh" content="0; url=\/hq\/">/.test(redirectHtml) && /<body><\/body>/.test(redirectHtml) && /noindex/.test(redirectHtml));
}
const live = fakeSb({ rpc: () => ({ data: true, error: null }) });
ok("demo: sample data only with no client or on localhost with ?demo=1", ST.wantsDemo({ client: null }) && ST.wantsDemo({ client: live, local: true, search: "?demo=1&still" }) && !ST.wantsDemo({ client: live, local: false, search: "?demo=1" }) && !ST.wantsDemo({ client: live, local: true, search: "" }) && !ST.wantsDemo({ client: live, local: true, search: "?demo=10" }));
out = fakeSb({ rpc: () => ({ data: true, error: null }), from: () => ({ data: null, error: { message: "relation does not exist" } }) }); e = envOf(out); await ST.boot(e.env);
ok("demo: never after a failed live load", e.seen.fail === "relation does not exist" && !e.seen.ready);
e = envOf(null); await ST.boot(e.env);
ok("demo: no database client shows the sample deck", e.seen.ready && e.seen.ready.mode === "demo" && e.seen.ready.first.deck.length > 5 && M.cast(e.seen.ready.first.agents).length >= 12);
const demoApi = DEMO.api(), demoDeck = await demoApi.deck(), first = demoDeck[0];
await demoApi.approve({ id: first.id }); let demoDup = null; try { await demoApi.approve({ id: first.id }); } catch (x) { demoDup = x; }
ok("demo: sample decisions remove the card, and a second decision is P0003", (await demoApi.deck()).length === demoDeck.length - 1 && demoDup && demoDup.code === "P0003");

// ---------------- scale (edge cases) ----------------
const kinds = ["running", "ok", "late", "failed", "off", "never", "hung"];
const scale = (state) => { const rows = []; for (let i = 0; i < 40; i++) rows.push(row("agent-" + String(i).padStart(2, "0"), { state: state || kinds[i % kinds.length], kind: i % 5 ? "collector" : "auditor", title: "Agent " + i })); return M.place(M.cast(rows)); };
const sets = { mixed: scale(), late: scale("late"), failed: scale("failed"), running: scale("running"), ok: scale("ok") };
const apart = f => f.every((a, i) => f.every((b, j) => i === j || Math.hypot(a.x - b.x, a.y - b.y) >= 20));
ok("scale: 40 agents all placed, none inside the table area; 60 cards counted as 60",
  Object.values(sets).every(f => f.length === 40 && f.every(p => !M.inTable(p.x, p.y) && p.x > 20 && p.x < 1580 && p.y > 400 && p.y < 880)) &&
  M.count(M.group(M.cards(Array.from({ length: 60 }, (_, i) => ({ id: i + 1, bucket: "startup", kind: "do", title: "c" + i })), now))) === 60,
  Object.fromEntries(Object.entries(sets).map(([k, f]) => [k, f.filter(p => M.inTable(p.x, p.y)).map(p => [p.id, p.x, p.y])])));
ok("scale: 40 agents never stand on top of each other", Object.values(sets).every(apart), Object.keys(sets).filter(k => !apart(sets[k])));
ok("scale: unknown agents past the pool still draw", M.cast(Array.from({ length: 40 }, (_, i) => row("q" + String(i).padStart(2, "0")))).filter(a => a.portrait === "traveller").length === 30);
ok("scale: 60 cards in one deck: three face up, 57 in the deck, 60 layers on the field", M.tableStack(60).faceUp === 3 && M.tableStack(60).layers === 57 && M.fieldStack(60).layers === 60 && M.fieldStack(60).h * 60 <= 45.01);
{
  const D = ns => ns.map((n, i) => ({ id: "d" + i, cards: Array.from({ length: n }, (_, k) => ({ id: i + "-" + k })) }));
  const eq = (ns, want) => JSON.stringify(M.tableOrder(D(ns))) === JSON.stringify(want);
  ok("table order: every deck has cards: columns stay as they were", eq([4, 2, 3, 5], [0, 1, 2, 3]), M.tableOrder(D([4, 2, 3, 5])));
  ok("table order: an empty first deck goes to the far right, the rest shift left in order", eq([0, 2, 3, 5], [3, 0, 1, 2]), M.tableOrder(D([0, 2, 3, 5])));
  ok("table order: empty decks in the middle go right and keep their own order", eq([4, 0, 0, 5], [0, 2, 3, 1]), M.tableOrder(D([4, 0, 0, 5])));
  ok("table order: only the last deck has cards: it takes the first column", eq([0, 0, 0, 1], [1, 2, 3, 0]), M.tableOrder(D([0, 0, 0, 1])));
  ok("table order: nothing waiting anywhere: columns stay as they were", eq([0, 0, 0, 0], [0, 1, 2, 3]), M.tableOrder(D([0, 0, 0, 0])));
  ok("table order: every deck gets its own column, and no decks is no columns", [[3, 0, 1, 0], [0, 7, 0, 0], [1, 1, 0, 1]].every(ns => M.tableOrder(D(ns)).slice().sort().join() === "0,1,2,3") && M.tableOrder([]).length === 0 && M.tableOrder(null).length === 0);
  ok("table order: the real buckets, one empty: the deck with nothing sits last", (() => { const g = M.group(M.cards([{ id: 1, bucket: "hackathon", kind: "do", title: "a" }, { id: 2, bucket: "community", kind: "do", title: "b" }, { id: 3, bucket: "inputs", kind: "do", title: "c" }], now)), col = M.tableOrder(g); return g.every((d, i) => (d.cards.length === 0) === (col[i] === g.length - 1)); })());
  ok("table order: the page places decks, cards and names by it", /COL=M\.tableOrder\(S\.decks\)/.test(app) && (app.match(/const ci=colOf\(di\)/g) || []).length === 3);
}
ok("scale: no agents and no cards: nothing to draw, the cleared line, nothing throws", M.cast([]).length === 0 && M.place([]).length === 0 && M.count(M.group(M.cards([], now))) === 0 && M.nextCard(M.group([]), 0, 0) === null && M.tableStack(0).layers === 0 && html.includes("Nothing waits for you. The table is clear.") && /\$\('#cleared'\)\.classList\.toggle\('on',waiting\(\)===0\)/.test(app));

// ---------------- the page and the database agree ----------------
const scripts = [...html.matchAll(/<script src="([^"]+)"/g)].map(m => m[1]);
ok("index_is_ink_page: hq/index.html loads the ink scripts and none of the old deck's", scripts.length === 11 && ["ink/map.js", "ink/store.js", "ink/flow.js", "ink/app.js"].every(f => scripts.includes(f))
  && !scripts.some(f => /(^|\/)(deck-ui|agents-ui|deck|md|push|offline)\.js$/.test(f)) && /<section id="field" class="view on"/.test(html) && /<div id="stage">/.test(html), scripts);
ok("wiring: every script the page loads exists", scripts.every(f => fs.existsSync(path.join(repo, "hq", f))), scripts);
ok("wiring: helpers load before the logic, the logic before the page", ["vendor/supabase-2.45.4.js", "config.js", "auth.js", "agents.js", "ink/map.js", "ink/store.js", "ink/flow.js", "ink/demo.js", "ink/pages.js", "ink/living.js", "ink/app.js"].join() === scripts.join());
{ const named = [...(html + app).matchAll(/(["'(])([\w./-]*assets\/[\w./-]+?\.webp)/g)].map(m => m[2]);
  ok("wiring: every asset the page names exists, at its path from /hq/", named.length >= 14 && named.every(f => f.startsWith("ink/assets/") && fs.existsSync(path.join(repo, "hq", f))), named.filter(f => !f.startsWith("ink/assets/") || !fs.existsSync(path.join(repo, "hq", f)))); }
ok("wiring: assets named in code start with ink/assets/ (the page is /hq/ now)", !/'assets\//.test(app) && !/url\(assets\//.test(html));
ok("wiring: the page stays out of search engines", /<meta name="robots" content="noindex, nofollow">/.test(html));
ok("wiring: no analytics tag on the page (D-077 (9))", !/clarity/i.test(html + app + storeJs + mapJs));
ok("wiring: all database calls live in store.js; map.js, store.js and flow.js touch no DOM, timer or real clock", !/\.rpc\(|\.from\(|\.channel\(/.test(app.replace(/Array\.from\(/g, "")) && !/\.rpc\(|\.from\("/.test(mapJs + flowJs) && !/document\.|window\.|setTimeout|setInterval|Date\.now/.test(mapJs + storeJs + flowJs.replace(/function \(\) \{ return Date\.now\(\); \}/, "")));
const calls = [...storeJs.matchAll(/sb\.rpc\("(\w+)"(?:,\s*\{([^}]*)\})?\)/g)].map(m => ({ name: m[1], keys: (m[2] || "").split(",").map(x => x.split(":")[0].trim()).filter(Boolean) }));
ok("wiring: the page calls hq_is_owner, hq_swipe and hq_revise, nothing else (no dismiss, no undo)", [...new Set(calls.map(r => r.name))].sort().join() === "hq_is_owner,hq_revise,hq_swipe" && !/hq_unswipe|"left"/.test(storeJs + app), calls.map(r => r.name));
calls.forEach(r => {
  const sig = S.functions[r.name]; if (!sig) return ok("wiring: function " + r.name + " exists in the migrations", false);
  const names = sig.map(p => p.name), unknownK = r.keys.filter(k => !names.includes(k)), missing = sig.filter(p => !p.optional && !r.keys.includes(p.name)).map(p => p.name);
  ok("wiring: " + r.name + " arguments match the SQL signature", unknownK.length === 0 && missing.length === 0, { unknownK, missing, sql: names });
  ok("wiring: " + r.name + " may be run by the signed-in browser, not by anonymous", S.exec[r.name].has("authenticated") && !S.exec[r.name].has("anon"));
});
const froms = [...storeJs.matchAll(/sb\.from\("(\w+)"\)\.select\("([^"]*)"/g)].map(m => ({ t: m[1], cols: m[2] }));
ok("wiring: the page reads today_deck, agent_status, runs and hq_pages", froms.map(f => f.t).sort().join() === "agent_status,hq_pages,runs,today_deck");
froms.forEach(f => { const known = S.tables[f.t] || (S.views.includes(f.t) ? [] : null), cols = f.cols === "*" ? [] : f.cols.split(",");
  ok("wiring: select from " + f.t + " uses columns that exist", !!known && cols.every(c => known.includes(c)), { cols, known }); });
ok("wiring: the page writes nothing except through those functions", !/\.(insert|update|upsert|delete)\(/.test((storeJs + app).replace(/cardEls\.delete\(/g, "")));
{
  const sbIn = fakeSb({ session: null }); await ST.signIn(sbIn, { origin: "https://bitzyspider.com", href: "https://bitzyspider.com/hq/ink/?next=https://evil.example" });
  const sbBad = fakeSb({ oauthError: "provider is not enabled" }); let bad = null; try { await ST.signIn(sbBad, { origin: "https://bitzyspider.com" }); } catch (x) { bad = x; }
  ok("wiring: sign-in happens here, with Google and hq/auth.js's fixed return address /hq/",
    sbIn.calls.length === 1 && sbIn.calls[0].a.provider === "google" && sbIn.calls[0].a.options.redirectTo === "https://bitzyspider.com/hq/" && /AUTH\.redirectTarget\(loc\)/.test(storeJs)
    && bad && bad.message === "provider is not enabled" && (app.match(/signInWith/g) || []).length === 0 && /HQInkStore\.signIn\(client,location\)/.test(app), sbIn.calls);
  ok("wiring: the page trades Google's returned code for a session (detectSessionInUrl) and hands auth events to the flow",
    /detectSessionInUrl:true,flowType:'pkce'/.test(app) && /client\.auth\.onAuthStateChange\(ev=>\{F\.auth\(ev\)\}\)/.test(app));
  ok("wiring: the sign-in line reuses the page's own caption and action, and adds no style", /mk\('button','act s1','Sign in with Google'\);b\.append\(mk\('i'\)\)/.test(app) && /mk\('p','fine on',SIGNIN_LINE\[view\]/.test(app)
    && (html.match(/<style>/g) || []).length === 1 && !/\.signin|#signin|sign-in/i.test(html.slice(html.indexOf("<style>"), html.indexOf("</style>"))));
}
ok("wiring: the database's buckets and kinds are all handled", S.checks["cards.bucket"].every(b => M.deckOf(b)) && S.checks["cards.kind"].every(k => M.face({ kind: k }).title));
ok("wiring: no em or en dashes in what Yitzy reads", !/[–—]/.test(html + redirectHtml + app + mapJs + storeJs + flowJs + read("demo.js")));

// ---------- the private pages (D-101) ----------
{
  const G = require("../hq/ink/pages.js"), at = (d, h, mi) => new Date(2026, 11, 28 + d, h, mi || 0), n = at(0, 10).getTime();
  const e = (title, a, b, x) => Object.assign({ title, start: a.toISOString(), end: b ? b.toISOString() : null, all_day: false, kind: "event", urgent: false }, x || {});
  const page = (entries, x) => ({ updated_at: new Date(n).toISOString(), data: Object.assign({ entries, problems: [] }, x || {}) });
  const v = G.calendar(page([e("Dinner", at(0, 19), at(0, 21)), e("Case prep", at(0, 8), at(0, 9, 30)), e("Yesterday", at(-1, 8), at(-1, 9)), e("Tomorrow small", at(1, 8), at(1, 9)),
    e("Firm: Arrival (In Person)", at(10, 7), at(10, 8), { urgent: true }), e("Firm: Round", at(10, 8), at(10, 9), { urgent: true }), e("Flight west (AB 100)", at(6, 12), at(6, 19), { urgent: true })]), n);
  ok("calendar: the scroll holds today only, in order, with short times", v.scroll.join("|") === "8 Case prep|7 Dinner", v.scroll);
  ok("calendar: the title names the day", v.title === "Monday the 28th", v.title);
  ok("calendar: the road holds the big days, one place each, nearest first", v.road.map(r => r.at + ":" + r.text + "+" + r.more).join("|") === "g1:Jan 3 Flight west+0|g2:Jan 7 Firm: Arrival+1", v.road);
  const many = G.calendar(page([8, 9, 10, 11, 12, 13].map(h => e("E" + h, at(0, h), at(0, h, 30)))), n);
  ok("calendar: six things show four and say how many more", many.scroll.length === 5 && many.scroll[4] === "and 2 more" && many.day.length === 6, many.scroll);
  ok("calendar: an empty day, a missing page and an old page each say so", G.calendar(page([]), n).scroll[0] === "a clear day" && G.calendar(null, n).notes.length === 1
    && /Last brought up to date on Saturday the 26th/.test(G.calendar({ updated_at: at(-2, 9).toISOString(), data: { entries: [] } }, n).notes.join()));
  ok("calendar: a feed that did not load is passed on; more than five big days are counted", G.calendar(page([], { problems: ["Berkeley feed did not load."] }), n).notes[0] === "Berkeley feed did not load."
    && /2 more big days/.test(G.calendar(page([1, 2, 3, 4, 5, 6, 7].map(d => e("Big", at(d, 9), null, { urgent: true }))), n).notes.join()));
  ok("calendar: an all-day entry lands on its own date and a bad date is skipped", G.calendar(page([{ title: "Holiday", start: "2026-12-28", end: "2026-12-29", all_day: true, kind: "event" }, { title: "Bad", start: "nope" }]), n).day.map(d => d.time + d.title).join() === "all dayHoliday");
  const hp = { updated_at: new Date(n).toISOString(), data: { night: "2026-12-28", vitals: [{ field: "sleep_minutes", value: 390, mark: "down" }, { field: "readiness", value: null, mark: null }, { field: "hrv_ms", value: 40, mark: "level" }, { field: "steps", value: 8000, date: "2026-12-27", mark: null }],
    steps: [{ date: "2026-12-26", value: 8000 }, { date: "2026-12-27", value: null }], sleep: [{ date: "2026-12-28", value: 390 }] } }, hv = G.health(hp, n);
  ok("health: figures are worded, a mark only when there is one, and a missing figure says so, never zero", hv.rest.map(r => r.value + "," + r.mark).join("|") === "6h 30m,below usual|no record,|40 ms,as usual" && hv.movement[0].value === "8,000" && hv.movement[0].mark === "" && hv.movement[0].label === "Steps, Sunday", hv);
  ok("health: a missing day in the week has no stroke", hv.steps[1].part === null && hv.steps[1].text === "no record" && hv.steps[0].part === 1 && hv.steps[0].day === "S");
  ok("health: no page yet says so", /has not been brought over/.test(G.health(null, n).empty));
  const sbP = { from: t2 => ({ select: () => ({ eq: (c, nm) => ({ limit: async () => t2 === "hq_pages" && nm === "health" ? { data: [{ data: { a: 1 }, updated_at: "x" }] } : { data: [] } }) }) }) };
  ok("pages: the store reads one page by name, null when there is none", (await ST.Store(sbP).page("health")).data.a === 1 && (await ST.Store(sbP).page("calendar")) === null);
  ok("pages: signing out clears them, and the picture is only ever an image in the data itself", /function showSignIn\(view,client\)\{\s*clearPages\(\)/.test(app) && /PICTURE\.test\(src\)/.test(app));
  ok("people: nobody is sent to stand on an animal", M.place(M.cast(Array.from({ length: 160 }, (_, i) => row("agent-" + String(i).padStart(3, "0"), { state: ["ok", "running", "late", "failed"][i % 4] })))).every(f => M.BEASTS.every(b => Math.abs(b[0] - f.x) >= 30 || Math.abs(b[1] - f.y) >= 20)));
}
console.log(failed ? failed + " FAILED" : "all pass");
process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); console.log("crashed"); process.exit(1); });
