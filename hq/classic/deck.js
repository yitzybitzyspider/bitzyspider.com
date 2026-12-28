// HQ deck logic: no DOM here. D-004 swipe semantics, D-022 batch veto.
(function (root) {
  "use strict";

  // Up-swipe: tomorrow 06:00 in the phone's own time zone.
  function snoozeUntil(now) {
    var d = new Date(now.getTime());
    d.setDate(d.getDate() + 1); d.setHours(6, 0, 0, 0);
    return d;
  }

  // Which way did a drag go? dx, dy in px from the start; w, h the card size.
  // Horizontal wins ties so a sloppy sideways flick never snoozes.
  function dirFromDrag(dx, dy, w, h) {
    var ax = Math.abs(dx), ay = Math.abs(dy);
    if (ax >= w * 0.28 && ax >= ay) return dx > 0 ? "right" : "left";
    if (dy <= -h * 0.22 && ay > ax) return "up";
    if (dy >= h * 0.22 && ay > ax) return "down";     // down opens the revise note, it is not a swipe
    return null;
  }

  function hasAction(card) {
    return !!(card.proposed_action && typeof card.proposed_action.type === "string" && card.proposed_action.type);
  }

  // What a swipe will do, in words the buttons and the toast can use.
  function outcome(card, dir) {
    if (dir === "left") return { status: "dismissed", label: "Dismissed", undoable: true };
    if (dir === "up") return { status: "snoozed", label: "Snoozed until tomorrow", undoable: true };
    if (hasAction(card)) return { status: "approved", label: "Approved, sent to an agent", undoable: false };
    return { status: "done", label: "Done", undoable: true };
  }

  // The finished artifact an agent prepared (D-034): proposed_action.draft, string fields only.
  var LABEL = { to: "To", cc: "Cc", from: "From", subject: "Subject", when: "When", where: "Where", title: "Title", text: "" };
  function draftFields(card) {
    var d = card && card.proposed_action && card.proposed_action.draft;
    if (!d || typeof d !== "object" || Array.isArray(d)) return [];
    var keys = Object.keys(d).filter(function (k) { return typeof d[k] === "string"; });
    keys.sort(function (a, b) { return (a === "text") - (b === "text"); });      // body last
    return keys.map(function (k) {
      return { key: k, value: d[k], main: k === "text", label: LABEL[k] !== undefined ? LABEL[k] : k.charAt(0).toUpperCase() + k.slice(1).replace(/_/g, " ") };
    });
  }
  // Only the fields Yitzy actually changed, so an untouched edit box is not an edit.
  function editDiff(card, edits) {
    var out = {}, any = false;
    draftFields(card).forEach(function (f) {
      if (edits && typeof edits[f.key] === "string" && edits[f.key] !== f.value) { out[f.key] = edits[f.key]; any = true; }
    });
    return any ? out : null;
  }
  function approveLabel(card) { return hasAction(card) ? "Approve" : "Done"; }
  function revisedInfo(card) {
    var r = (card && card.raw) || {};
    if (!r.revision_count) return null;
    return { count: r.revision_count, note: r.last_note || "", summary: r.revision_summary || "" };
  }

  function batchRows(card) {
    var rows = card && card.kind === "batch" && card.raw && Array.isArray(card.raw.rows) ? card.raw.rows : [];
    return rows.filter(function (r) { return r && r.id !== undefined && r.id !== null; });
  }

  function dueLabel(due, now) {
    if (!due) return "";
    var d = new Date(due), ms = d - now;
    if (isNaN(d)) return "";
    var day = function (x) { return new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime(); };
    var days = Math.round((day(d) - day(now)) / 86400000);
    var time = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
    if (ms < 0) return "Overdue";
    if (days === 0) return "Due today " + time;
    if (days === 1) return "Due tomorrow " + time;
    if (days < 7) return "Due " + d.toLocaleDateString([], { weekday: "short" });
    return "Due " + d.toLocaleDateString([], { month: "short", day: "numeric" });
  }

  // Postgres interval as PostgREST returns it: "00:15:00", "1 day", "1 day 02:00:00".
  function intervalMs(s) {
    if (typeof s !== "string") return null;
    var ms = 0, m, found = false, re = /(-?\d+)\s*(day|days|hour|hours|mon|mons|year|years)/g;
    var unit = { day: 864e5, days: 864e5, hour: 36e5, hours: 36e5, mon: 2592e6, mons: 2592e6, year: 31536e6, years: 31536e6 };
    while ((m = re.exec(s))) { ms += +m[1] * unit[m[2]]; found = true; }
    if ((m = /(\d+):(\d{2}):(\d{2})/.exec(s))) { ms += (+m[1] * 3600 + +m[2] * 60 + +m[3]) * 1000; found = true; }
    return found ? ms : null;
  }

  // Earliest time any enabled source is expected to run again; null when unknown.
  function nextRun(sources, now) {
    var best = null;
    (sources || []).forEach(function (s) {
      var step = intervalMs(s.expected_interval);
      if (!s.enabled || !s.last_ok_at || !step) return;
      var t = new Date(s.last_ok_at).getTime() + step;
      while (t <= now.getTime()) t += step;
      if (best === null || t < best.at) best = { at: t, name: s.name };
    });
    return best;
  }

  // Stacks (#128, D-018 era): fixed piles computed on the phone, first match wins.
  var STACKS = [
    { id: "all", label: "All" }, { id: "plan", label: "Today's plan" }, { id: "alerts", label: "Alerts" },
    { id: "email", label: "Email" }, { id: "todos", label: "To do" }, { id: "startup", label: "Startup" },
    { id: "hackathon", label: "Hackathon" }, { id: "community", label: "Community" }, { id: "inputs", label: "Input" }, { id: "other", label: "Other" }
  ];
  var BUCKETS = { startup: 1, hackathon: 1, community: 1, inputs: 1, other: 1 };
  function stackOf(card) {
    if (!card) return "other";
    // Rule 0 (#129): a card that names its stack (a command result) goes there. "all" is not a pile.
    var named = card.raw && card.raw.stack;
    if (typeof named === "string" && named !== "all" && isStack(named)) return named;
    if (card.kind === "plan") return "plan";
    if (card.kind === "alert") return "alerts";
    if (card.kind === "todo") return "todos";
    if (card.source === "gmail") return "email";
    return BUCKETS.hasOwnProperty(card.bucket) ? card.bucket : "other";
  }
  function isStack(id) { return STACKS.some(function (s) { return s.id === id; }); }
  function inStack(card, id) { return id === "all" || stackOf(card) === id; }
  // "3m ago", "5h ago", "3d ago"; blank when the time is missing or unreadable.
  function ageLabel(iso, now) {
    var t = Date.parse(iso || ""); if (isNaN(t)) return "";
    var m = Math.max(0, Math.round((now - t) / 60000));
    return m < 1 ? "just now" : m < 60 ? m + "m ago" : m < 1440 ? Math.round(m / 60) + "h ago" : Math.round(m / 1440) + "d ago";
  }
  // One row per stack in grid order: count and the age of its oldest card.
  function stackSummary(cards, now) {
    return STACKS.map(function (s) {
      var oldest = null, count = 0;
      (cards || []).forEach(function (c) {
        if (!inStack(c, s.id)) return;
        count++;
        var t = Date.parse(c.created_at || "");
        if (!isNaN(t) && (oldest === null || t < oldest)) oldest = t;
      });
      return { id: s.id, label: s.label, count: count, oldest: oldest === null ? "" : ageLabel(new Date(oldest).toISOString(), now) };
    });
  }

  // Commands typed in an open stack (#129). Checked here, again by a database check.
  var COMMAND_MAX = 1000, COMMAND_WARN = 800, COMMAND_IDS = 50;
  function commandCheck(text) {
    var t = String(text == null ? "" : text).trim();
    if (!t) return { ok: false, reason: "empty", length: 0 };
    if (t.length > COMMAND_MAX) return { ok: false, reason: "long", length: t.length };
    return { ok: true, text: t, length: t.length };
  }
  // The counter shows only past 800 characters.
  function commandCounter(text) {
    var n = String(text == null ? "" : text).trim().length;
    return n > COMMAND_WARN ? n + " / " + COMMAND_MAX : "";
  }
  function commandPayload(text, stack, cards) {
    return { text: text, stack: stack, card_ids: (cards || []).slice(0, COMMAND_IDS).map(function (c) { return c.id; }) };
  }
  // An actions row as PostgREST returns it, reduced to what the stack shows.
  function commandRow(r) {
    var p = (r && r.payload) || {};
    return { id: r.id, text: String(p.text || ""), stack: String(p.stack || ""), status: r.status || "pending" };
  }

  // The controller. api: { deck(), swipe(id, dir, until, veto), unswipe(id), cleared(), sources() }
  // Each returns a promise. onChange(state) is called after every state change.
  // cache (optional): { put(cards, cleared, now), get(now) } for the last synced deck (see offline.js).
  function Deck(api, onChange, clock, cache) {
    this.api = api; this.onChange = onChange || function () {}; this.cache = cache || null;
    this.now = clock || function () { return new Date(); };
    this.state = { loading: true, cards: [], cleared: 0, next: null, error: null, toast: null, stale: null, commands: [], commandError: null };
    this.busy = {}; this.stack = "all"; this.sending = false;
  }
  // Which stack the swipe deck shows. Unknown ids show everything.
  Deck.prototype.setStack = function (id) { this.stack = isStack(id) ? id : "all"; this.emit(); };
  Deck.prototype.visible = function () { var id = this.stack; return this.state.cards.filter(function (c) { return inStack(c, id); }); };
  Deck.prototype.emit = function () { this.onChange(this.state); };
  Deck.prototype.load = async function () {
    this.state.loading = true; this.state.error = null; this.emit();
    try {
      var r = await Promise.all([this.api.deck(), this.api.cleared(), this.api.sources()]);
      this.state.cards = r[0] || []; this.state.cleared = r[1] || 0; this.state.next = nextRun(r[2], this.now());
      this.state.stale = null;
      if (this.cache) this.cache.put(this.state.cards, this.state.cleared, this.now());
      // Pending commands ride along; failing to read them never fails the deck.
      if (this.api.commands) {
        try { this.state.commands = ((await this.api.commands()) || []).map(commandRow); } catch (e2) { /* keep what we had */ }
      }
    } catch (e) {
      // No fresh deck. Show the last one we synced, clearly marked, instead of an empty screen.
      var last = this.cache && this.cache.get(this.now());
      if (last) { this.state.cards = last.cards; this.state.cleared = last.cleared || 0; this.state.next = null; this.state.stale = last.at; }
      else this.state.error = (e && e.message) || String(e);
    }
    this.state.loading = false; this.emit();
  };
  Deck.prototype.top = function () { return this.visible()[0] || null; };
  Deck.prototype.take = function (card) {
    var i = this.state.cards.indexOf(card);
    this.state.cards = this.state.cards.filter(function (c) { return c !== card; });
    return i < 0 ? 0 : i;
  };
  Deck.prototype.swipe = async function (dir, veto, edit) {
    var card = this.top();
    if (!card || this.busy[card.id]) return null;
    if (dir !== "right" && dir !== "left" && dir !== "up") return null;
    var out = outcome(card, dir), self = this;
    this.busy[card.id] = true;
    // Optimistic: the card leaves now; it comes back in place if the write fails.
    var index = this.take(card); this.state.cleared += dir === "up" ? 0 : 1;
    var diff = dir === "right" && hasAction(card) ? editDiff(card, edit) : null;
    this.state.toast = { text: diff ? "Approved with your edits" : out.label, undo: out.undoable ? card : null, kind: dir }; this.emit();
    try {
      await this.api.swipe(card.id, dir, dir === "up" ? snoozeUntil(this.now()).toISOString() : null, dir === "right" ? (veto || []) : [], diff);
    } catch (e) {
      var cards = self.state.cards.slice(); cards.splice(index, 0, card);
      self.state.cards = cards; self.state.cleared -= dir === "up" ? 0 : 1;
      self.state.toast = { text: "Not saved: " + ((e && e.message) || e), undo: null, kind: "error" };
    }
    delete this.busy[card.id]; this.emit();
    return out;
  };
  // Send the top card back with a note (D-036). It leaves the deck until an agent returns it.
  Deck.prototype.revise = async function (note) {
    var card = this.top(), text = String(note == null ? "" : note).trim();
    if (!card || this.busy[card.id] || !text) return false;
    this.busy[card.id] = true;
    var index = this.take(card);
    this.state.toast = { text: "Sent back for a rewrite", undo: card, kind: "up" }; this.emit();
    var okay = true;
    try { await this.api.revise(card.id, text); }
    catch (e) {
      okay = false;
      var back = this.state.cards.slice(); back.splice(index, 0, card); this.state.cards = back;
      this.state.toast = { text: "Not sent: " + ((e && e.message) || e), undo: null, kind: "error", keepNote: text };
    }
    delete this.busy[card.id]; this.emit();
    return okay;
  };
  Deck.prototype.undo = async function () {
    var t = this.state.toast, card = t && t.undo;
    if (!card || this.busy[card.id]) return false;
    this.busy[card.id] = true; this.state.toast = null;
    try {
      await this.api.unswipe(card.id);
      this.state.cards = [card].concat(this.state.cards);
      if (t.kind !== "up") this.state.cleared = Math.max(0, this.state.cleared - 1);
    } catch (e) { this.state.toast = { text: "Could not undo: " + ((e && e.message) || e), undo: null, kind: "error" }; }
    delete this.busy[card.id]; this.emit();
    return true;
  };
  // Does the open stack take commands? Not on the grid, not in All, not without a way to send.
  Deck.prototype.canCommand = function () { return !!this.api.command && this.stack !== "all" && isStack(this.stack); };
  Deck.prototype.pendingCommands = function () { var id = this.stack; return this.state.commands.filter(function (c) { return c.stack === id; }); };
  // File one command row for the open stack. Resolves { ok, reason }; the box keeps its text unless ok.
  Deck.prototype.command = async function (text) {
    if (this.sending) return { ok: false, reason: "busy" };
    if (!this.canCommand()) return { ok: false, reason: "nostack" };
    var c = commandCheck(text);
    if (!c.ok) return c;
    this.sending = true; this.state.commandError = null; this.emit();
    var payload = commandPayload(c.text, this.stack, this.visible()), out;
    try {
      var row = await this.api.command(payload);
      this.state.commands = this.state.commands.concat([commandRow(row && row.id != null ? row : { id: "local", payload: payload, status: "pending" })]);
      out = { ok: true };
    } catch (e) {
      this.state.commandError = "Not sent: " + ((e && e.message) || e) + ". Your text is still here.";
      out = { ok: false, reason: "error" };
    }
    this.sending = false; this.emit();
    return out;
  };
  Deck.prototype.dismissToast = function () { this.state.toast = null; this.emit(); };

  var api = { snoozeUntil: snoozeUntil, dirFromDrag: dirFromDrag, outcome: outcome, hasAction: hasAction,
              batchRows: batchRows, draftFields: draftFields, editDiff: editDiff, approveLabel: approveLabel, revisedInfo: revisedInfo, STACKS: STACKS, stackOf: stackOf, isStack: isStack, ageLabel: ageLabel, stackSummary: stackSummary, commandCheck: commandCheck, commandCounter: commandCounter, commandPayload: commandPayload, commandRow: commandRow, COMMAND_MAX: COMMAND_MAX, dueLabel: dueLabel, intervalMs: intervalMs, nextRun: nextRun, Deck: Deck };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.HQDeck = api;
})(typeof window !== "undefined" ? window : globalThis);
