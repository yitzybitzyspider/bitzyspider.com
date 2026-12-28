// Example data for the field view, in the same shape the database returns. Used only where there
// is no real HQ to read: a local preview opened with ?demo=1, or a copy of the page with no database client.
(function (root) {
  "use strict";
  function api() {
    var m = function (n) { return new Date(Date.now() + n * 60e3).toISOString(); }, h = function (n) { return m(n * 60); };
    var agents = [
      { name: "warden", title: "Warden", kind: "auditor", runs_on: "hosted", enabled: true, on_demand: false, state: "ok", last_ok_at: m(-7), next_due_at: m(23), last_finished_at: m(-7), last_cards: 1, cards_24h: 2, runs_24h: 48, last_host: "database" },
      { name: "audit-daily", title: "Daily reasoning pass", kind: "auditor", runs_on: "box", enabled: true, on_demand: false, state: "ok", last_ok_at: h(-9), next_due_at: h(15), last_finished_at: h(-9), last_cards: 0, cards_24h: 0, runs_24h: 1, last_host: "box" },
      { name: "beeper", title: "Beeper chat dump", kind: "collector", runs_on: "mac", enabled: true, on_demand: false, state: "running", last_ok_at: m(-31), next_due_at: m(0), last_started_at: m(-1), last_cards: 0, cards_24h: 3, runs_24h: 44, last_host: "mac" },
      { name: "haas", title: "Haas calendar and Canvas", kind: "collector", runs_on: "box", enabled: true, on_demand: false, state: "ok", last_ok_at: m(-20), next_due_at: m(10), last_finished_at: m(-20), last_cards: 4, cards_24h: 16, runs_24h: 24, last_host: "box" },
      { name: "cmg", title: "CMG Bears scout", kind: "collector", runs_on: "mac", enabled: true, on_demand: false, state: "late", last_ok_at: h(-7), next_due_at: h(-3), last_finished_at: h(-7), last_cards: 2, cards_24h: 2, runs_24h: 1, last_host: "mac" },
      { name: "email", title: "Email triage", kind: "collector", runs_on: "box", enabled: true, on_demand: false, state: "failed", last_ok_at: m(-200), next_due_at: m(-185), last_started_at: m(-9), last_finished_at: m(-9), last_error: "HTTP 401: the mail token was revoked. Sign in again to renew it.", last_cards: 0, cards_24h: 5, runs_24h: 9, last_host: "box" },
      { name: "jobs", title: "Job pipeline", kind: "collector", runs_on: "box", enabled: true, on_demand: false, state: "ok", last_ok_at: m(-48), next_due_at: m(72), last_finished_at: m(-48), last_cards: 3, cards_24h: 7, runs_24h: 12, last_host: "box" },
      { name: "birthdays", title: "Birthdays", kind: "collector", runs_on: "box", enabled: true, on_demand: false, state: "ok", last_ok_at: h(-5), next_due_at: h(19), last_finished_at: h(-5), last_cards: 1, cards_24h: 1, runs_24h: 1, last_host: "box" },
      { name: "reviser", title: "Reviser", kind: "worker", runs_on: "hosted", enabled: true, on_demand: true, state: "ok", last_ok_at: m(-95), last_finished_at: m(-95), last_cards: 1, cards_24h: 2, runs_24h: 2, last_host: "github" },
      { name: "plan", title: "Morning plan", kind: "worker", runs_on: "box", enabled: true, on_demand: false, state: "ok", last_ok_at: h(-6), next_due_at: h(18), last_finished_at: h(-6), last_cards: 1, cards_24h: 1, runs_24h: 1, last_host: "box" },
      { name: "export", title: "Nightly export to Obsidian", kind: "worker", runs_on: "mac", enabled: true, on_demand: false, state: "ok", last_ok_at: h(-11), next_due_at: h(13), last_finished_at: h(-11), last_cards: 0, cards_24h: 0, runs_24h: 1, last_host: "mac" },
      { name: "executor-beeper", title: "Send approved chat replies", kind: "executor", runs_on: "mac", enabled: false, on_demand: true, state: "off", last_host: "mac" }
    ];
    var cards = [
      { id: 1, key: "plan:today", kind: "plan", bucket: "other", source: "plan", title: "Today: finish the field view, answer the pilot thread, problem set 5",
        body_md: "**Why these three**\n\n1. The field view is the one thing on the goal line.\n2. The pilot thread has waited two days.\n3. Problem 3 is the long one and it is due tomorrow." },
      { id: 2, key: "gmail:18c2f", kind: "approve", bucket: "startup", source: "email", title: "Reply to Dana: Thursday 4pm pilot call",
        body_md: "> Thursday 4 works on our side, can you confirm and send the deck beforehand?\n\nDana Levi, pilot lead at Northwind. Second email in this thread.",
        proposed_action: { type: "email_reply", draft: { to: "dana@northwind.example", subject: "Re: Pilot call", text: "Hi Dana,\n\nThursday at 4pm works. I will send the deck Wednesday night so you have time to look before we talk.\n\nYitzy" } } },
      { id: 3, key: "gmail:77a1", kind: "approve", bucket: "startup", source: "email", title: "Thank the alum from Thursday's coffee chat", due_at: h(20),
        body_md: "It has been two days. A short note keeps the intro offer alive.",
        proposed_action: { type: "email_reply", draft: { to: "alum@example.org", subject: "Thank you", text: "Thank you for the time on Thursday. The point about starting in operations before product stuck with me. I would love to take you up on the intro when the timing works." } } },
      { id: 4, key: "cmg:4471", kind: "todo", bucket: "community", source: "cmg", title: "Register for the consulting coffee chat (closes Friday)", due_at: h(70), url: "https://example.org/events",
        body_md: "Thursday, 12:30 to 1:30pm, on campus. 14 of 20 spots taken. No conflict on your calendar.", raw: { todo_reason: "Registration needs your own login, and agents never register for events on your behalf." } },
      { id: 5, key: "warden:agent:cmg", kind: "alert", bucket: "inputs", source: "warden", title: "cmg has not reported since Mon 09:10 AM",
        body_md: "- **Has not reported since Mon 09:10 AM.** Expected every 4 hours. The portal session has likely expired. Runbook: `docs/hq/RUNBOOKS/cmg-relogin.md`" },
      { id: 6, key: "warden:agent:email", kind: "alert", bucket: "inputs", source: "warden", title: "email: failed on its last run; found nothing in its last 3 runs",
        body_md: "- **Failed on its last run.** Error:\n```\nHTTP 401 token_revoked\n```\n- **Found nothing in its last 3 runs.** Nothing new has been read since this morning. Sign in again from the setup wizard to renew the token." },
      { id: 7, key: "birthday:77", kind: "birthday", bucket: "community", source: "birthdays", title: "Noa's birthday is tomorrow", due_at: h(30),
        body_md: "Last talked in September about her move to Seattle.", proposed_action: { type: "reply", draft: { to: "Noa (WhatsApp)", text: "Happy birthday Noa! Hope Seattle is treating you well and this year is a big one." } } },
      { id: 8, key: "canvas:881", kind: "do", bucket: "inputs", source: "haas", title: "INDENG 240: Homework 5", due_at: h(20), url: "https://example.org/course",
        body_md: "Problems 1 to 4. Problem 3 needs the solver.\n\n- Read section 7.2 first\n- Submit as one PDF" },
      { id: 9, key: "jobs:pm-intern", kind: "approve", bucket: "startup", source: "jobs", title: "Apply: product manager intern, summer 2027", due_at: h(120),
        body_md: "The posting closes Friday and the packet is finished.\n\n- Resume tailored to the posting, one page\n- Two short answers drafted\n- Every number checked against your profile", proposed_action: { type: "application_packet" } }
    ];
    var gone = {}, listener = null;
    setInterval(function () {   // one worker starts and finishes a run every few seconds, so the live path is visible
      var b = agents[2];
      if (b.state === "running") { b.state = "ok"; b.last_finished_at = b.last_ok_at = m(0); b.next_due_at = m(30); } else { b.state = "running"; b.last_started_at = m(0); }
      if (listener) listener();
    }, 14000);
    return {
      deck: async function () { return cards.filter(function (c) { return !gone[c.id]; }); },
      agents: async function () { return agents.map(function (a) { return Object.assign({}, a); }); },
      swipe: async function (id) { gone[id] = 1; },
      revise: async function (id) { gone[id] = 1; },
      unswipe: async function (id) { delete gone[id]; },
      runs: async function (name) {
        var a = agents.filter(function (x) { return x.name === name; })[0] || {}, bad = a.state === "failed" ? 2 : a.state === "late" ? 0 : 0, n = a.state === "off" ? 0 : 5, out = [];
        for (var i = 0; i < n; i++) out.push({ started_at: m(-30 * (i + 1)), finished_at: a.state === "running" && i === 0 ? null : m(-30 * (i + 1) + 1), error: i < bad ? "failed" : null, cards_upserted: 0 });
        return out;
      },
      live: function (onEvent) { listener = onEvent; return function () { listener = null; }; }
    };
  }
  root.HQFieldDemo = { api: api };
})(typeof window !== "undefined" ? window : globalThis);
