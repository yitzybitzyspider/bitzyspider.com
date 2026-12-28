// Sample data for the ink view, in the shape the database returns (agent_status and today_deck rows), with the
// prototype's words. Used only where there is no real HQ: no database client, or localhost with ?demo=1 (D-077 (10)).
(function (root) {
  "use strict";
  function api() {
    var now = Date.now(), m = function (n) { return new Date(now + n * 60e3).toISOString(); }, h = function (n) { return m(n * 60); }, d = function (n) { return h(-24 * n - 1); };
    var A = function (name, title, kind, state, x) { return Object.assign({ name: name, title: title, kind: kind, state: state, enabled: state !== "off", on_demand: false, runs_on: "box",
      last_ok_at: h(-2), next_due_at: m(25), last_started_at: h(-2), last_finished_at: h(-2), last_error: null, last_host: "box", last_cards: 1, cards_24h: 6, runs_24h: 4 }, x || {}); };
    var agents = [
      A("warden", "Warden", "auditor", "ok", { next_due_at: m(12), runs_24h: 48, cards_24h: 2 }),
      A("audit-daily", "Daily reasoning pass", "auditor", "ok", { next_due_at: h(15), runs_24h: 1, cards_24h: 0 }),
      A("email", "Email triage", "collector", "failed", { last_error: "HTTP 401: the mail token was revoked. Sign in again to renew it.", next_due_at: h(-3) }),
      A("beeper-replies", "Chats needing a reply", "collector", "late", { last_ok_at: h(-7), next_due_at: h(-3), last_finished_at: h(-7) }),
      A("birthdays", "Birthdays", "collector", "ok", { next_due_at: h(19), runs_24h: 1, cards_24h: 1 }),
      A("haas-sync", "Haas calendar and Canvas", "collector", "running", { last_started_at: m(-3), last_finished_at: h(-1) }),
      A("cmg", "CMG Bears scout", "collector", "running", { last_started_at: m(-1), last_finished_at: h(-4), on_demand: true, next_due_at: null }),
      A("plan", "Morning plan", "worker", "ok", { next_due_at: h(18), runs_24h: 1, cards_24h: 1 }),
      A("export", "Nightly export to Obsidian", "worker", "running", { last_started_at: m(-2) }),
      A("applier", "Resume applier", "worker", "running", { last_started_at: m(-6), on_demand: true, next_due_at: null }),
      A("reviser", "Reviser", "worker", "running", { last_started_at: m(-1), on_demand: true, next_due_at: null }),
      A("command", "Command executor", "executor", "running", { last_started_at: m(-1), next_due_at: m(2) }),
      A("backup-nightly", "Nightly backup", "worker", "running", { last_started_at: m(-4) }),
      A("brief-monday", "Monday brief", "worker", "off", { last_ok_at: d(5), last_finished_at: d(5), runs_24h: 0, cards_24h: 0 }),
      A("build-cache", "Build machines", "collector", "ok", { runs_24h: 9 }),
      A("calendar-gate", "Calendar sign-in", "executor", "late", { last_ok_at: h(-30), next_due_at: h(-6), last_finished_at: h(-30), runs_24h: 0, cards_24h: 0 }),
      A("deep-archive", "Deep archive", "collector", "hung", { last_started_at: h(-2), last_finished_at: null }),
      A("quota-keeper", "Quota keeper", "collector", "never", { last_ok_at: null, last_started_at: null, last_finished_at: null, next_due_at: null, runs_24h: 0, cards_24h: 0 }),
      A("ticket-140", "Ticket #140", "worker", "running", { last_started_at: m(-30), on_demand: true })   // never drawn (F-026)
    ];
    var id = 0, C = function (bucket, source, kind, title, body, days, x) { return Object.assign({ id: ++id, key: "demo:" + id, bucket: bucket, source: source, kind: kind, title: title, body_md: body,
      proposed_action: null, raw: {}, created_at: d(days) }, x || {}); };
    var cards = [
      C("startup", "email", "approve", "Reply to the study team about Sunday", "Sunday works for the whole team.", 2,
        { proposed_action: { type: "email_reply", draft: { to: "study-team@example.org", subject: "Re: Sunday", text: "To the team,\n\nSunday works. I have the digest drafted and will share it by noon so we each get a quiet hour with it before we meet.\n\nSee you at four." } } }),
      C("startup", "jobs", "fyi", "Five partner leads, two of them open", "Open, by their own public pages:\n\n1. A filing shop of twelve people, no reseller yet.\n2. A tax practice that lists the feature as coming soon.\n\nUnsure, and I would not act on these yet: **three** name a partner on an old page that may be stale.", 1),
      C("startup", "applier", "approve", "Fix the nightly sync", "What broke: the sync assumed every class has a syllabus file. One does not, and the run stopped there.\n\nThe fix: skip a class with no syllabus and say so in the log, instead of stopping.\n\nTested three ways. All pass.", 2),
      C("startup", "command", "approve", "Send the morning brief at eight", "Three lines for the team this morning:\n\n- The write-up is due Thursday at midnight.\n- Practice round moved to four.\n- Bring the two exhibits.", 1,
        { proposed_action: { type: "command", steps: [] } }),
      C("hackathon", "plan", "plan", "This week's deadlines, and two that collide", "Seven things are due this week.\n\nTwo land on the same evening: the problem set and the team write-up, both Thursday at midnight.\n\nMy suggestion: finish the problem set Wednesday, since it is yours alone.", 0),
      C("hackathon", "warden", "alert", "Rotate the sign-in tokens", "Three tokens expire within seven days.\n\nI prepared new ones and a plan to swap them one at a time, checking each service after its swap.", 2),
      C("community", "birthdays", "birthday", "Noa's birthday is tomorrow", "Last talked in September about her move to Seattle.", 1,
        { proposed_action: { type: "beeper_message", draft: { to: "Noa (WhatsApp)", text: "Happy birthday Noa! Hope Seattle is treating you well and this year is a big one." } } }),
      C("community", "facebook", "batch", "Two birthdays and a relationship to add to Contacts", "Found on Facebook, matched to one contact each.", 1,
        { proposed_action: { type: "contacts_update", rows: [] }, raw: { rows: [{ id: "a", label: "Avi: birthday March 4" }, { id: "b", label: "Dana: sister" }] } }),
      C("community", "beeper-replies", "approve", "Answer two letters by Friday", "Two in the inbox are waiting on you, both from people who asked a direct question.\n\nI drafted a short answer to each. Neither commits you to anything new.", 3,
        { proposed_action: { type: "beeper_message", draft: { to: "Two chats", text: "Thanks for asking. Yes to Thursday, and I will bring the notes." } }, raw: { last_note: "Make the second one warmer.", revision_count: 1 } }),
      C("inputs", "cmg", "do", "Register for the consulting coffee chat (closes Friday)", "Thursday, 12:30 to 1:30pm, on campus. 14 of 20 spots taken. No conflict on your calendar.", 1,
        { raw: { todo_reason: "Registration needs your own login, and agents never register for events on your behalf." } }),
      C("inputs", "haas-sync", "approve", "Plain notes from Tuesday's lecture", "Ninety minutes of transcript, now two pages.\n\nI kept every worked example and every time the professor said this will be on the exam, which was four times.", 2),
      C("inputs", "haas", "fyi", "Ten practice questions from last week", "Ten questions, drawn from the three lectures of last week. Each has a worked answer on the back.", 1),
      C("inputs", "export", "approve", "Free up storage before it fills", "The shared store is at ninety percent. The largest things in it are old lecture recordings already filed elsewhere.", 1),
      C("other", "warden", "fyi", "Forty stale branches to prune", "Forty branches have had no commit in sixty days and are already merged. None is checked out anywhere.", 4)
    ];
    function take(card) { var i = cards.findIndex(function (c) { return String(c.id) === String(card && card.id != null ? card.id : card); }); if (i < 0) { var e = new Error("card was handled elsewhere"); e.code = "P0003"; throw e; } cards.splice(i, 1); }
    function runs(name) {
      var a = agents.filter(function (x) { return x.name === name; })[0]; if (!a || a.state === "never") return [];
      var out = [], bad = a.state === "failed" || a.state === "late" ? 2 : 0;
      if (a.state === "running" || a.state === "hung") out.push({ started_at: a.last_started_at, finished_at: null, error: null, cards_upserted: null });
      for (var i = 0; out.length < 5; i++) out.push({ started_at: h(-2 - i * 3), finished_at: h(-2 - i * 3 + .1), error: i < bad ? "HTTP 401" : null, cards_upserted: i % 3 });
      return out;
    }
    var wait = function () { return new Promise(function (r) { setTimeout(r, 120); }); };
    return {
      deck: async function () { return cards.slice(); },
      agents: async function () { return agents.slice(); },
      runs: async function (name) { return runs(name); },
      page: async function (name) {
        var at = function (days, hh, mm) { var t = new Date(now); return new Date(t.getFullYear(), t.getMonth(), t.getDate() + days, hh, mm || 0).toISOString(); };
        var iso = function (n) { var t = new Date(now), q = new Date(t.getFullYear(), t.getMonth(), t.getDate() - n), p = function (x) { return (x < 10 ? "0" : "") + x; }; return q.getFullYear() + "-" + p(q.getMonth() + 1) + "-" + p(q.getDate()); };
        var E = function (title, a, b, x) { return Object.assign({ title: title, start: a, end: b, all_day: false, kind: "event", urgent: false }, x || {}); };
        if (name === "calendar") return { updated_at: m(-10), data: { problems: [], entries: [E("Case practice", at(0, 8), at(0, 9)), E("Lunch", at(0, 12), at(0, 13)), E("A call", at(0, 15, 30), at(0, 16)), E("Dinner", at(0, 19), at(0, 21), { location: "At home" }),
          E("Flight west", at(4, 9), at(4, 14), { urgent: true }), E("Interview", at(6, 10), at(6, 11), { urgent: true }), E("Second interview", at(8, 9), at(8, 10), { urgent: true })] } };
        if (name === "health") return { updated_at: m(-60), data: { night: iso(0), vitals: [{ field: "sleep_minutes", date: iso(0), value: 432, mark: "level" }, { field: "readiness", date: iso(0), value: 82, mark: "up" }, { field: "hrv_ms", date: iso(0), value: 48, mark: "down" }, { field: "steps", date: iso(1), value: 9400, mark: "up" }],
          steps: [7200, 5100, 8800, null, 6400, 10200, 9400].map(function (v, i) { return { date: iso(7 - i), value: v }; }), sleep: [410, 455, 398, 470, null, 445, 432].map(function (v, i) { return { date: iso(6 - i), value: v }; }) } };
        return null;
      },
      approve: async function (card) { await wait(); if (card && card.batch) { var e = new Error("Choose rows on the deck"); e.code = "BATCH"; throw e; } take(card); },
      aside: async function (card) { await wait(); take(card); },
      revise: async function (card, note) { await wait(); if (!String(note || "").trim()) { var e = new Error("Write a note first"); e.code = "EMPTY_NOTE"; throw e; } take(card); }
    };
  }
  var out = { api: api };
  if (typeof module !== "undefined" && module.exports) module.exports = out;
  else root.HQInkDemo = out;
})(typeof window !== "undefined" ? window : globalThis);
