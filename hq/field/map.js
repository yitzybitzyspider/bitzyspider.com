// HQ field view: pure mapping from database rows to what the scene and the pages show.
// No DOM and no network here, so tests/hq-field.js can run it in node.
(function (root) {
  "use strict";

  // Three groups in the field. Auditors watch the others from the ridge, collectors dig for
  // information in the middle of the field, workers and executors build and deliver.
  var GROUPS = [
    { key: "watch", label: "Watchers", one: "Watcher", does: "Check the others" },
    { key: "work", label: "Workers", one: "Worker", does: "Dig for information" },
    { key: "build", label: "Builders", one: "Builder", does: "Draft the work and carry out what you approved" }
  ];
  function groupOf(kind) { return kind === "auditor" ? "watch" : kind === "worker" || kind === "executor" ? "build" : "work"; }

  // What a figure is doing, from agent_status.state. A healthy scheduled agent keeps working at an easy
  // pace; one mid-run works fast; a healthy on-demand agent rests until called.
  var SCENE = { running: "work", ok: "work", late: "help", failed: "hurt", hung: "hurt", never: "rest", off: "off", planned: "off" };
  function sceneState(a) { if (a.state === "ok" && a.on_demand) return "rest"; return SCENE[a.state] || "rest"; }
  var STATUS = { work: "Working", rest: "Resting", help: "Asking for you", hurt: "Hurt", off: "Off duty" };
  function statusText(a) {
    if (a.state === "running") return "Working, mid-run";
    if (a.state === "late") return "Late, asking for you";
    if (a.state === "failed") return "Hurt: the last run failed";
    if (a.state === "hung") return "Hurt: started and never finished";
    if (a.state === "never") return "Resting, has not run yet";
    return STATUS[sceneState(a)];
  }
  function needsYou(a) { var s = sceneState(a); return s === "help" || s === "hurt"; }

  function hash(s) { var h = 2166136261; s = String(s); for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }

  // Ten ink portraits. Each agent keeps the same face: names we know get a fitting one, the rest are
  // dealt from whatever is still free, in name order, so two agents only share a face past ten.
  var FACES = ["p-inbox.jpg", "p-cal.jpg", "p-scout.jpg", "p-chat.jpg", "p-hw.jpg", "p-lecture.jpg", "p-jobs.jpg", "p-applier.jpg", "p-pod.jpg", "p-digest.jpg"];
  var FACE_FOR = { email: "p-inbox.jpg", haas: "p-cal.jpg", cmg: "p-scout.jpg", beeper: "p-chat.jpg", jobs: "p-jobs.jpg", reviser: "p-applier.jpg", plan: "p-pod.jpg", "executor-beeper": "p-digest.jpg", export: "p-lecture.jpg" };
  function faces(names) {
    var out = {}, used = {}, rest = [];
    names.slice().sort().forEach(function (n) { if (FACE_FOR[n] && !used[FACE_FOR[n]]) { out[n] = FACE_FOR[n]; used[FACE_FOR[n]] = 1; } else rest.push(n); });
    var free = FACES.filter(function (f) { return !used[f]; });
    rest.forEach(function (n, i) { out[n] = free.length ? free[i % free.length] : FACES[hash(n) % FACES.length]; if (i >= free.length) out[n] = FACES[hash(n) % FACES.length]; });
    return out;
  }

  // rows: agent_status rows. Agents nobody has built are left out of the field.
  function agents(rows, ignored) {
    rows = (rows || []).filter(function (r) { return r && r.name && r.state !== "planned"; });
    var face = faces(rows.map(function (r) { return r.name; })), order = { watch: 0, work: 1, build: 2 };
    return rows.map(function (r) {
      var g = groupOf(r.kind), s = sceneState(r);
      return { id: r.name, name: r.title && r.title !== r.name ? r.title : r.name, kind: r.kind || "collector", group: g, state: s,
        tempo: r.state === "running" ? 1.25 : .7, ignored: !!(ignored && ignored[r.name]), needs: needsYou(r), status: statusText(r), face: face[r.name], row: r };
    }).sort(function (a, b) { return order[a.group] - order[b.group] || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0); });
  }

  // ----- cards -----
  var SECTIONS = [
    { key: "startup", label: "Startup" }, { key: "hackathon", label: "Hackathon" }, { key: "community", label: "Community" },
    { key: "inputs", label: "Inputs" }, { key: "other", label: "Everything else" }
  ];
  function sectionOf(c) { var b = c && c.bucket; return SECTIONS.some(function (s) { return s.key === b; }) ? b : "other"; }
  function hasAction(c) { return !!(c && c.proposed_action && typeof c.proposed_action === "object" && c.proposed_action.type); }
  function goLabel(c) {
    var t = hasAction(c) ? String(c.proposed_action.type) : "";
    if (/reply|email|message|send/.test(t)) return "Send";
    if (t === "contacts_update") return "Update contacts";
    if (c.kind === "plan") return "Accept the plan";
    if (t) return "Approve";
    if (c.kind === "todo" || c.kind === "do") return "Mark done";
    return "Got it";
  }
  // One of the twelve ink illustrations, picked by what the card is.
  function artFor(c) {
    var t = hasAction(c) ? String(c.proposed_action.type) : "", h = hash(c.key || c.id || c.title), pick = function (a) { return a[h % a.length]; };
    if (c.kind === "alert") return 3;                                   // repairing the wall
    if (c.kind === "plan") return 6;                                    // mapping the land
    if (c.kind === "birthday") return 12;                               // a circle of friends
    if (c.kind === "batch") return 5;                                   // a train of supplies
    if (/reply|email|message|send/.test(t)) return pick([1, 8, 12]);    // writing
    if (c.source === "cmg" || c.source === "jobs") return pick([2, 10, 7]);   // scouting, travelling, the gate
    if (c.kind === "todo" || c.kind === "do") return pick([11, 9, 4]);  // labour and study
    return (h % 12) + 1;
  }
  function plain(md) {
    return String(md || "").replace(/```[\s\S]*?```/g, " ").replace(/^\s*>\s?/gm, "").replace(/^\s*([-*]|\d+\.)\s+/gm, "").replace(/\[([^\]]+)\]\((?:[^()]|\([^()]*\))*\)/g, "$1").replace(/[*_`#]/g, "").replace(/\s+/g, " ").trim();
  }
  function first(md, max) { var t = plain(String(md || "").split(/\n\s*\n/)[0]); if (!t) t = plain(md); return t.length > max ? t.slice(0, max - 1).replace(/\s+\S*$/, "") + "…" : t; }
  function due(iso, now) {
    var t = iso ? new Date(iso).getTime() : NaN; if (isNaN(t)) return null;
    var h = (t - now) / 3600e3;
    if (h < 0) return { text: "Overdue", soon: true };
    if (h < 1) return { text: "Due within the hour", soon: true };
    if (h < 24) return { text: "Due in " + Math.round(h) + " h", soon: true };
    var d = Math.round(h / 24); return { text: "Due in " + d + (d === 1 ? " day" : " days"), soon: false };
  }
  function cards(rows, nowMs) {
    return (rows || []).filter(function (c) { return c && c.id != null; }).map(function (c) {
      var d = due(c.due_at, nowMs), act = hasAction(c), draft = act && c.proposed_action.draft && typeof c.proposed_action.draft === "object" ? c.proposed_action.draft : null;
      var raw = c.raw && typeof c.raw === "object" ? c.raw : {};
      return { id: c.id, section: sectionOf(c), title: String(c.title || "Untitled"), kind: c.kind || "fyi", source: c.source || "", why: first(c.body_md, 150), body: c.body_md || "",
        draft: draft ? { to: draft.to || "", subject: draft.subject || "", text: draft.text || "" } : null, hasAction: act, go: goLabel(c), art: artFor(c),
        due: d ? d.text : "", urgent: c.kind === "alert" || !!(d && d.soon), url: c.url || "", reason: raw.todo_reason || "",
        rows: Array.isArray(raw.rows) ? raw.rows : [], revised: raw.revision_count > 0 ? (raw.revision_summary || "Rewritten after your note") : "" };
    });
  }
  // Sections that have cards, in a fixed order, with their cards (urgent first).
  function sections(list) {
    return SECTIONS.map(function (s) {
      var mine = list.filter(function (c) { return c.section === s.key; }).sort(function (a, b) { return (b.urgent ? 1 : 0) - (a.urgent ? 1 : 0); });
      return { key: s.key, label: s.label, cards: mine, urgent: mine.some(function (c) { return c.urgent; }) };
    }).filter(function (s) { return s.cards.length; });
  }
  function headline(ags, list) {
    var n = function (s) { return ags.filter(function (a) { return !a.ignored && a.state === s; }).length; }, need = ags.filter(function (a) { return a.needs && !a.ignored; }).length;
    return n("work") + " working, " + (n("rest") + n("off")) + " resting, " + need + (need === 1 ? " needs you. " : " need you. ") + list.length + (list.length === 1 ? " card" : " cards") + " on the table.";
  }

  var api = { GROUPS: GROUPS, SECTIONS: SECTIONS, groupOf: groupOf, sceneState: sceneState, statusText: statusText, needsYou: needsYou, faces: faces, agents: agents,
    cards: cards, sections: sections, goLabel: goLabel, artFor: artFor, first: first, due: due, headline: headline, hasAction: hasAction, FACES: FACES };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.HQFieldMap = api;
})(typeof window !== "undefined" ? window : globalThis);
