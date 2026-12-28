// HQ ink view: everything that turns database rows into the painting, with no DOM, canvas or network,
// so tests can drive it.  Decision D-078 (issue #140). Rows come from today_deck, agent_status and runs.
(function (root) {
  "use strict";
  var AG = typeof module !== "undefined" && module.exports ? require("../agents.js") : root.HQAgents;

  // ---------- portraits: file in assets/people, then where it sits on the album page: left, top, width, height ----------
  var PORTRAITS = {
    traveller: ["traveller", 0, 0, 717, 900], elder: ["elder", -24, 56, 800, 800], lantern: ["lantern", -24, 56, 800, 800],
    scribe: ["scribe", -24, 56, 800, 800], carrier: ["carrier", -24, 56, 800, 800], injured: ["injured", -24, 56, 800, 800],
    porter: ["porter", -24, 56, 800, 800], miner: ["miner", -24, 56, 800, 800], drummer: ["drummer", 70, 56, 474, 800], youth: ["youth", 150, 56, 430, 800],
    sentry: ["sentry", -24, 56, 800, 800], joiner: ["joiner", -24, 56, 800, 800], rigger: ["rigger", -24, 56, 800, 800], tiller: ["tiller", -24, 56, 800, 800],
    digger: ["digger", -24, 56, 800, 800], sawyer: ["sawyer", -24, 56, 800, 800], nightporter: ["nightporter", -24, 56, 800, 800], brewer: ["brewer", -24, 56, 800, 800],
    almoner: ["almoner", -24, 56, 800, 800], ostler: ["ostler", -24, 56, 800, 800], tollman: ["tollman", -24, 56, 800, 800], diver: ["diver", -24, 56, 800, 800],
    knotkeeper: ["knotkeeper", -24, 56, 800, 800], almanac: ["almanac", -24, 56, 800, 800], physician: ["physician", -24, 56, 800, 800],
    gleaner: ["gleaner", -24, 56, 800, 800], petitioner: ["petitioner", -24, 56, 800, 800]
  };

  // ---------- who each agent is (choice 14). Each persona keeps one work, one idle and one watch motion. ----------
  var PERSONAS = [
    { name: "The Listener",  portrait: "lantern",   agents: ["gmail", "gmail-triage", "email"],                                         work: "lift",   idle: "sit",     watch: "watchC" },
    { name: "The Messenger", portrait: "youth",     agents: ["beeper", "beeper-replies", "executor-beeper"],                            work: "sweep",  idle: "pace",    watch: "watchB" },
    { name: "The Herald",    portrait: "drummer",   agents: ["birthdays", "contacts", "facebook", "fb-birthdays", "executor-contacts"], work: "dig",    idle: "stretch", watch: "drum" },
    { name: "The Scholar",   portrait: "porter",    agents: ["haas", "haas-sync"],                                                      work: "read",   idle: "sip",     watch: "watchA" },
    { name: "The Scout",     portrait: "traveller", agents: ["cmg", "jobs"],                                                            work: "crouch", idle: "leanon",  watch: "watchB" },
    { name: "The Lookout",   portrait: "elder",     agents: ["planner", "plan"],                                                        work: "hoe",    idle: "sit",     watch: "watchA" },
    { name: "The Carter",    portrait: "carrier",   agents: ["obsidian-export", "export"],                                              work: "carry",  idle: "sip",     watch: "watchC" },
    { name: "The Scribe",    portrait: "scribe",    agents: ["applier"],                                                                work: "write",  idle: "stretch", watch: "watchA" },
    { name: "The Joiner",    portrait: "joiner",    agents: ["reviser"],                                                                work: "hold",   idle: "leanon",  watch: "watchC" },
    { name: "The Rigger",    portrait: "rigger",    agents: ["command"],                                                                work: "brace",  idle: "pace",    watch: "watchB" },
    { name: "The Sentry",    portrait: "sentry",    agents: ["warden"],                                                                 work: "saw",    idle: "sit",     watch: "watchB" },
    { name: "The Almoner",   portrait: "almoner",   agents: ["warden-reasoning", "audit-daily"],                                        work: "write",  idle: "sip",     watch: "watchA" },
    // Added with the living field (D-101).
    { name: "The Knot Keeper",     portrait: "knotkeeper", agents: ["beeper-todos"],          work: "read",   idle: "sit",     watch: "watchA" },
    { name: "The Almanac Keeper",  portrait: "almanac",    agents: ["calendar"],              work: "write",  idle: "pace",    watch: "watchB" },
    { name: "The Physician",       portrait: "physician",  agents: ["health"],                work: "crouch", idle: "sip",     watch: "watchC" },
    { name: "The Gleaner",         portrait: "gleaner",    agents: ["scholarships"],          work: "lift",   idle: "leanon",  watch: "watchA" },
    { name: "The Petition Writer", portrait: "petitioner", agents: ["scholarship-packets"],   work: "write",  idle: "stretch", watch: "watchB" }
  ];
  // Unknown agents take these in name order, so the same agent is the same person on every load.
  var POOL = [
    { name: "The Mason",        portrait: "miner",       work: "hammer", idle: "sit",     watch: "watchA" },
    { name: "The Tiller",       portrait: "tiller",      work: "hoe",    idle: "leanon",  watch: "watchB" },
    { name: "The Digger",       portrait: "digger",      work: "dig",    idle: "sip",     watch: "watchC" },
    { name: "The Sawyer",       portrait: "sawyer",      work: "saw",    idle: "stretch", watch: "watchA" },
    { name: "The Night Porter", portrait: "nightporter", work: "carry",  idle: "sit",     watch: "watchB" },
    { name: "The Brewer",       portrait: "brewer",      work: "lift",   idle: "sip",     watch: "watchC" },
    { name: "The Ostler",       portrait: "ostler",      work: "sweep",  idle: "leanon",  watch: "watchA" },
    { name: "The Tollman",      portrait: "tollman",     work: "crouch", idle: "pace",    watch: "watchB" },
    { name: "The Diver",        portrait: "diver",       work: "dig",    idle: "sit",     watch: "watchC" },
    { name: "The Ferryman",     portrait: "injured",     work: "carry",  idle: "stretch", watch: "watchA" }
  ];
  // Past the pool: named by the database title, all drawn as the traveller, motions turning through these.
  var SPARE_WORK = ["crouch", "hoe", "dig", "saw", "read", "sweep", "lift", "carry"], SPARE_IDLE = ["sit", "sip", "leanon", "stretch", "pace"], SPARE_WATCH = ["watchA", "watchB", "watchC"];
  var BY_AGENT = {};
  PERSONAS.forEach(function (p) { p.agents.forEach(function (n) { BY_AGENT[n] = p; }); });

  var KIND_WORDS = { collector: "gathers information", worker: "drafts or does the work", executor: "carries out what you approved", auditor: "checks the others" };

  // ---------- agent state to figure (choice 15). zone is where the figure stands, motion what it does. ----------
  function figure(row, persona) {
    var s = row && row.state, p = persona || POOL[0];
    if (s === "running") return { zone: "work", motion: p.work, word: "working" };
    if (s === "ok" && row.kind === "auditor") return { zone: "watch", motion: p.watch, word: "watching" };
    if (s === "late") return { zone: "stuck", motion: "caller", word: "late, calling for you" };
    if (s === "failed") return { zone: "fallen", motion: "fallen", word: "fallen: the last run failed" };
    if (s === "hung") return { zone: "fallen", motion: "fallen", word: "fallen: the last run hung" };
    if (s === "off") return { zone: "idle", motion: "sleep", word: "asleep, switched off", asleep: true };
    return { zone: "idle", motion: p.idle, word: "resting" };        // ok, never, and any state this page does not know
  }

  function byName(a, b) { return a.name < b.name ? -1 : a.name > b.name ? 1 : 0; }

  // agent_status rows to the people in the field, in name order. ticket- agents are not drawn (F-026).
  function cast(rows) {
    var seen = {}, list = (rows || []).filter(function (r) {
      if (!r || typeof r.name !== "string" || !r.name || r.name.indexOf("ticket-") === 0 || seen[r.name]) return false;
      return (seen[r.name] = true);
    }).sort(byName);
    var taken = {}, who = {}, unknown = [];
    list.forEach(function (r) { var p = BY_AGENT[r.name]; if (p && !taken[p.name]) { taken[p.name] = 1; who[r.name] = p; } else unknown.push(r); });
    unknown.forEach(function (r, i) {
      who[r.name] = i < POOL.length ? POOL[i] : { name: r.title || r.name, portrait: "traveller", spare: true,
        work: SPARE_WORK[i % SPARE_WORK.length], idle: SPARE_IDLE[i % SPARE_IDLE.length], watch: SPARE_WATCH[i % SPARE_WATCH.length] };
    });
    return list.map(function (r) {
      var p = who[r.name], f = figure(r, p), title = r.title || r.name, kw = KIND_WORDS[r.kind];
      return { id: r.name, name: p.name, portrait: p.portrait, persona: p, state: f.zone, motion: f.motion, asleep: !!f.asleep, dbState: r.state,
        tag: title + ", " + f.word, role: kw ? title + ": " + kw + "." : title + ".", row: r };
    });
  }

  // Which agent a card belongs to: the agent of that exact name, else the drawn agent whose persona lists the source.
  function ownerOf(source, agents) {
    var hit = (agents || []).filter(function (a) { return a.id === source; })[0];
    if (hit) return hit;
    var p = BY_AGENT[source];
    return p ? (agents || []).filter(function (a) { return a.persona === p; })[0] || null : null;
  }
  // The name on "Prepared by": the owning agent's persona, else the persona the table gives the source, else the source.
  function preparedBy(source, agents) {
    var a = ownerOf(source, agents);
    if (a) return { name: a.name, id: a.id };
    var p = BY_AGENT[source];
    return { name: p ? p.name : String(source || "an agent"), id: null };
  }

  // ---------- decks (choice 11) ----------
  var DECKS = [{ id: "startup", name: "Startup" }, { id: "hackathon", name: "Hackathon" }, { id: "community", name: "Community" }, { id: "inputs", name: "Inputs" }];
  function deckOf(bucket) { return bucket === "startup" || bucket === "hackathon" || bucket === "community" ? bucket : "inputs"; }

  // ---------- card face (choice 12): first match wins ----------
  function face(row) {
    var pa = row && row.proposed_action, t = pa && typeof pa === "object" ? pa.type : null, k = row && row.kind, s = row && row.source, key = String((row && row.key) || "");
    // The five faces of D-101 name one agent's card each, so they come before the general rules below.
    if (key === "beeper:signin") return { title: "The Barred Gate", art: "gate" };
    if (key.indexOf("scholarship-packet:") === 0) return { title: "Seal the Petition", art: "petition" };
    if (key.indexOf("scholarship:") === 0) return { title: "Seek a Patron", art: "patron" };
    if (s === "beeper-todos" && k === "todo" && !t) return { title: "Answer the Runner", art: "runner" };
    if (s === "warden" && k === "alert" && !t) return { title: "The Watch Reports", art: "watch" };
    if (t === "email_reply" || t === "beeper_message") return { title: "Send a Letter", art: "0-0" };
    if (t === "contacts_update" || k === "batch") return { title: "Secure Supplies", art: "0-1" };
    if (t === "command") return { title: "Train the Militia", art: "0-2" };
    if (k === "alert") return { title: "Reinforce the Gate", art: "2-1" };
    if (k === "plan") return { title: "Map the Land", art: "1-1" };
    if (k === "birthday") return { title: "Share Knowledge", art: "3-2" };
    if (k === "fyi") return { title: "Scout the Wilds", art: "1-0" };
    if (k === "todo" || k === "do") return { title: "Gather Stone", art: "2-2" };
    if (s === "haas-sync" || s === "haas") return { title: "Translate Texts", art: "3-1" };
    if (s === "applier") return { title: "Repair the Wall", art: "2-0" };
    return { title: "Study History", art: "3-0" };
  }
  // Whole days since the card was made. Today, a future date or no date shows 0.
  function daysWaiting(iso, nowMs) {
    var t = iso ? new Date(iso).getTime() : NaN;
    if (isNaN(t) || t > nowMs) return 0;
    return Math.floor((nowMs - t) / 86400000);
  }
  // The small text on the face is cut on a word so it never runs out of its box; the sheet shows it whole.
  var FACE_MAX = 90;
  function faceText(title) {
    var s = String(title == null ? "" : title).replace(/\s+/g, " ").trim();
    if (s.length <= FACE_MAX) return s;
    var cut = s.slice(0, FACE_MAX - 1), sp = cut.lastIndexOf(" ");
    return (sp > FACE_MAX * 0.6 ? cut.slice(0, sp) : cut).replace(/[\s.,;:]+$/, "") + "…";
  }
  // Card Markdown as plain readable text. Markup characters that are not Markdown (such as <script>) are kept,
  // because the page only ever sets this as text, never as HTML.
  function plain(md) {
    if (md == null) return "";
    var s = String(md).replace(/\r\n?/g, "\n");
    s = s.replace(/^\s*```.*$/gm, "")
      .replace(/^\s{0,3}#{1,6}\s+/gm, "")
      .replace(/^\s{0,3}>\s?/gm, "")
      .replace(/!?\[([^\]\n]*)\]\((?:[^()\s]|\([^()\s]*\))*\)/g, "$1")
      .replace(/\*\*([^*\n]+)\*\*/g, "$1").replace(/__([^_\n]+)__/g, "$1")
      .replace(/(^|[^*\w])\*([^*\n]+)\*(?!\w)/g, "$1$2")
      .replace(/`([^`\n]+)`/g, "$1")
      .replace(/^\s*[-*+]\s+/gm, "  • ");
    return s.replace(/\n{3,}/g, "\n\n").trim();
  }
  function str(v) { return typeof v === "string" ? v : v == null ? "" : String(v); }

  // One today_deck row to one card on the table.
  function card(row, nowMs) {
    var f = face(row), raw = row.raw && typeof row.raw === "object" ? row.raw : {}, pa = row.proposed_action && typeof row.proposed_action === "object" ? row.proposed_action : null;
    var d = pa && pa.draft && typeof pa.draft === "object" ? pa.draft : null;
    var draft = d && (str(d.to) || str(d.subject) || str(d.text)) ? { to: str(d.to), subject: str(d.subject), text: str(d.text) } : null;
    var todo = row.kind === "todo" || row.kind === "do", title = str(row.title) || "Untitled";
    return { id: row.id, key: String(row.id), title: f.title, art: f.art, days: daysWaiting(row.created_at, nowMs),
      text: faceText(title), head: title, work: plain(row.body_md), draft: draft,
      reason: todo && raw.todo_reason ? str(raw.todo_reason) : "", lastNote: raw.last_note ? str(raw.last_note) : "",
      source: row.source, kind: row.kind, batch: row.kind === "batch", deck: deckOf(row.bucket), row: row };
  }
  function cards(rows, nowMs) { return (rows || []).filter(function (r) { return r && r.id != null; }).map(function (r) { return card(r, nowMs); }); }
  // What the open card's sheet says under the heading, in order, each part only when it is there (choice 13).
  function sheet(c) {
    var parts = [];
    if (c.work) parts.push({ k: "body", text: c.work });
    if (c.draft) {
      var head = []; if (c.draft.to) head.push("To: " + c.draft.to); if (c.draft.subject) head.push("Subject: " + c.draft.subject);
      parts.push({ k: "draft", text: head.join("\n") + (head.length && c.draft.text ? "\n\n" : "") + c.draft.text });
    }
    if (c.reason) parts.push({ k: "reason", text: "Why this is yours to do: " + c.reason });
    if (c.lastNote) parts.push({ k: "note", text: "Your last note: " + c.lastNote });
    return parts;
  }
  // Cards into the four decks, keeping today_deck's order inside each.
  function group(list) {
    return DECKS.map(function (d) { return { id: d.id, name: d.name, cards: list.filter(function (c) { return c.deck === d.id; }) }; });
  }
  function find(decks, id) {
    for (var di = 0; di < decks.length; di++) for (var i = 0; i < decks[di].cards.length; i++) if (String(decks[di].cards[i].id) === String(id)) return { di: di, d: decks[di], i: i, card: decks[di].cards[i] };
    return null;
  }
  function count(decks) { return decks.reduce(function (n, d) { return n + d.cards.length; }, 0); }

  // After a decision: the card that slid into this place, then the rest of the face-up cards in this deck, then the next deck.
  function nextCard(decks, di, i) {
    for (var k = 0; k < decks.length; k++) {
      var d = decks[(di + k) % decks.length], n = Math.min(3, d.cards.length), from = k ? 0 : Math.min(i, n), q;
      for (q = from; q < n; q++) return d.cards[q].id;
      for (q = 0; q < from; q++) return d.cards[q].id;
    }
    return null;
  }
  // A refresh: the new cards, but the open card stays exactly where it lies. If it is gone, say so.
  function merge(prevDecks, freshCards, openId) {
    var decks = group(freshCards), vanished = false;
    if (openId != null) {
      var was = find(prevDecks || [], openId), now = find(decks, openId);
      if (!now) vanished = !!was;
      else if (was) {
        now.d.cards.splice(now.i, 1);
        var home = decks.filter(function (d) { return d.id === was.d.id; })[0] || now.d;
        home.cards.splice(Math.min(was.i, home.cards.length), 0, now.card);
      }
    }
    return { decks: decks, vanished: vanished };
  }

  // Set aside means back tomorrow at 06:00, device time.
  function asideTime(now) { return new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 6, 0, 0, 0).toISOString(); }

  // ---------- the album page ----------
  // The last five runs, oldest first: ok (finished clean), fail (an error), live (still running).
  function dots(runs) {
    return (runs || []).filter(Boolean).slice(0, 5).reverse().map(function (r) { return r.error ? "fail" : r.finished_at ? "ok" : "live"; });
  }
  var WORDS = ["no", "one", "two", "three", "four", "five"];
  function dotsNote(kinds) {
    if (!kinds.length) return "no runs on record";
    var n = function (k) { return kinds.filter(function (x) { return x === k; }).length; }, parts = [];
    if (n("ok")) parts.push(WORDS[n("ok")] + " clean"); if (n("fail")) parts.push(WORDS[n("fail")] + " fell"); if (n("live")) parts.push(WORDS[n("live")] + " running");
    return parts.join(", ");
  }
  function plural(n, one, many) { return n + " " + (n === 1 ? one : many); }
  // Three plain sentences from the database: the state now, what is next, the last day (choice 16).
  function lines(row, nowMs) {
    var r = row || {}, did = r.last_finished_at || r.last_ok_at, now;
    switch (r.state) {
      case "running": now = "Working for " + AG.elapsed(r.last_started_at, nowMs); break;
      case "late": now = r.next_due_at ? "Late: was due " + AG.ago(r.next_due_at, nowMs) : "Late"; break;
      case "failed": var when = AG.ago(r.last_finished_at || r.last_started_at, nowMs);
        now = "Failed" + (when ? " " + when : "") + (r.last_error ? ": " + String(r.last_error).slice(0, 60) : ""); break;
      case "hung": now = "Stuck: started " + (AG.ago(r.last_started_at, nowMs) || "a while ago") + ", never finished"; break;
      case "off": now = "Switched off"; break;
      case "never": now = "Has not run yet"; break;
      default: now = did ? "Last ran " + AG.ago(did, nowMs) : "Has not run yet";
    }
    var due = r.next_due_at ? new Date(r.next_due_at).getTime() : NaN, next;
    if (r.state === "off") next = "Sleeps until switched back on";
    else if (r.on_demand) next = "Runs on demand";
    else if (!isNaN(due)) next = due > nowMs ? "Next run " + AG.until(r.next_due_at, nowMs) : "Next run is due now";
    else next = "Waiting for its first run";
    var runs = +r.runs_24h || 0, made = +r.cards_24h || 0;
    var last = runs ? plural(runs, "run", "runs") + " and " + plural(made, "card", "cards") + " in the last day" : "No runs in the last day";
    return { now: now, next: next, last: last };
  }
  // The red seal: a card waiting from this agent, or the agent is late, failed or hung (choice 17).
  // A card belongs to the agent ownerOf names, so one card never seals two people.
  function needsYou(agent, cardList, agents) {
    var mine = (cardList || []).filter(function (c) { return ownerOf(c.source, agents || [agent]) === agent; })[0] || null;
    return { card: mine, on: !!mine || agent.dbState === "late" || agent.dbState === "failed" || agent.dbState === "hung" };
  }

  // ---------- stacks ----------
  // On the field, one layer per card; a tall pile gets thinner layers so it stays on the table.
  function fieldStack(n) { return { layers: n, h: n ? Math.min(1.5, 45 / n) : 0 }; }
  // On the table, three lie face up and the deck holds the rest, one layer each.
  function tableStack(n) { var up = Math.min(3, n); return { faceUp: up, layers: n - up, h: Math.min(2.3, 31 / Math.max(1, n - up)) }; }
  // Which column each deck takes: decks holding cards fill from the left in their usual order, empty decks go to the right.
  function tableOrder(decks) {
    var full = [], empty = [], col = [];
    (decks || []).forEach(function (d, i) { (d && d.cards && d.cards.length ? full : empty).push(i); });
    full.concat(empty).forEach(function (di, c) { col[di] = c; });
    return col;
  }

  // ---------- where everyone stands on the field (1600 x 900). Places are handed out by state. ----------
  // Places chosen for the river painting (D-101): resting under the left pines, watching from the far rise, working on the right bank.
  var SPOT = { hammer: [1168, 566, -1], hold: [1142, 566, -1], brace: [1092, 568, 1], carry: [1200, 702, 1], pace: [440, 566, 1] };
  var ZONE = {
    work: [[1040, 552, 1], [1250, 585, -1], [1060, 690, 1], [1150, 706, -1], [1290, 692, 1], [1380, 700, -1], [1440, 690, 1], [1230, 640, -1]],
    idle: [[330, 500, 1], [372, 506, -1], [420, 498, 1], [468, 508, -1], [285, 512, 1], [240, 520, -1], [190, 530, 1], [150, 540, -1], [505, 548, 1], [395, 560, -1]],
    watch: [[1200, 468, -1], [1232, 466, -1], [1264, 469, -1], [1296, 465, -1], [1160, 474, -1], [1128, 478, -1], [1328, 470, -1]],
    stuck: [[330, 640, 1], [270, 652, 1], [215, 664, 1]],
    fallen: [[420, 640, -1], [480, 652, 1], [535, 664, -1]]
  };
  // Where the deer, the heron, the fox and the birds are. Nobody is sent to stand on them.
  var BEASTS = [[852, 624], [928, 612], [962, 734], [1338, 600], [640, 716], [715, 722], [790, 720], [1025, 648]];
  // The table in the near corner, as the field's hotspot outlines it.
  var TABLE = [[0, 734], [170, 692], [516, 745], [516, 900], [0, 900]];
  function inTable(x, y) {
    var c = false;
    for (var i = 0, j = TABLE.length - 1; i < TABLE.length; j = i++) {
      var a = TABLE[i], b = TABLE[j];
      if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) c = !c;
    }
    return c;
  }
  // When a zone is full, the rest stand in the open middle ground, clear of the table and of each other.
  var SPARE = (function () {
    var all = [], reserved = [];
    Object.keys(ZONE).forEach(function (z) { reserved = reserved.concat(ZONE[z]); });
    Object.keys(SPOT).forEach(function (k) { reserved.push(SPOT[k]); });
    for (var y = 506; y <= 756; y += 25) for (var x = 590; x <= 1330; x += 37) {
      if (inTable(x, y) || BEASTS.some(function (p) { return Math.abs(p[0] - x) < 52 && Math.abs(p[1] - y) < 34; }) || reserved.some(function (p) { return Math.hypot(p[0] - x, p[1] - y) < 30; })) continue;
      all.push([x, y, (x / 37 | 0) % 2 ? 1 : -1]);
    }
    return all;
  })();
  function place(agents) {
    var used = { work: 0, idle: 0, watch: 0, stuck: 0, fallen: 0 }, spare = 0, out = [];
    (agents || []).forEach(function (a, i) {
      var zone = ZONE[a.state] ? a.state : "idle", pose = a.motion;
      var sp = SPOT[pose] && !out.some(function (f) { return f.pose === pose; }) ? SPOT[pose] : null;
      if (!sp) {
        var k = used[zone]++, z = ZONE[zone];
        if (k < z.length) sp = z[k];
        else if (spare < SPARE.length) sp = SPARE[spare++];
        else { var q = spare++ - SPARE.length, base = SPARE[q % SPARE.length]; sp = [base[0] + 12, base[1] + 9, base[2]]; }
      }
      var x = sp[0], y = sp[1], s = Math.max(.78, Math.min(1.2, .8 + (y - 452) / (722 - 452) * .4));
      out.push({ id: a.id, pose: pose, x: x, y: y, dir: sp[2], s: s, a: (.78 + (s - .78) * .55) * (a.asleep ? .5 : 1), seed: i + 3, off: (i * 1.7) % 9, st: {} });
    });
    out.forEach(function (f) { if (f.pose === "hammer" || f.pose === "hold" || f.pose === "brace") f.off = 0; });
    return out.sort(function (p, q) { return p.y - q.y; });
  }

  var api = { PORTRAITS: PORTRAITS, PERSONAS: PERSONAS, POOL: POOL, KIND_WORDS: KIND_WORDS, DECKS: DECKS, SPOT: SPOT, ZONE: ZONE, BEASTS: BEASTS, TABLE: TABLE, FACE_MAX: FACE_MAX,
    figure: figure, cast: cast, ownerOf: ownerOf, preparedBy: preparedBy, deckOf: deckOf, face: face, daysWaiting: daysWaiting, faceText: faceText, plain: plain,
    card: card, cards: cards, sheet: sheet, group: group, find: find, count: count, nextCard: nextCard, merge: merge, asideTime: asideTime,
    dots: dots, dotsNote: dotsNote, lines: lines, needsYou: needsYou, fieldStack: fieldStack, tableStack: tableStack, tableOrder: tableOrder, inTable: inTable, place: place };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.HQInkMap = api;
})(typeof window !== "undefined" ? window : globalThis);
