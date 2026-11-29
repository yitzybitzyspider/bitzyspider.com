// HQ field view: three pages over the same data as the swipe deck.
//   the field  - a painting with one live figure per agent and the card table in the corner
//   the table  - every waiting card, face up, in its section
//   one agent  - who it is, what it is doing, how its last runs went
// Reads today_deck and agent_status, writes through hq_swipe / hq_revise / hq_unswipe, the same
// calls the deck makes. Sign-in happens on /hq/; this page only uses the session it left behind.
(function () {
  "use strict";
  var M = window.HQFieldMap, S = window.HQScene, MD = window.HQMarkdown, AG = window.HQAgents;
  var $ = function (s) { return document.querySelector(s); }, app = $("#app"), dlg = $("#dlg"), toastEl = $("#toast");
  var reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var A = (document.body.getAttribute("data-assets") || "assets/");
  var ESC = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;", "`": "&#96;" };
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"'`]/g, function (c) { return ESC[c]; }); }
  var WORDS = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];
  function count(n, one, many) { return (n <= 12 ? WORDS[n] : n) + " " + (n === 1 ? one : many); }
  function cap(s) { return s.charAt(0).toUpperCase() + s.slice(1); }
  function ago(iso) { if (!iso) return ""; if (AG && AG.ago) return AG.ago(iso, Date.now()); var m = Math.round((Date.now() - new Date(iso).getTime()) / 60e3); return m < 1 ? "just now" : m < 60 ? m + " min ago" : m < 2880 ? Math.round(m / 60) + " h ago" : Math.round(m / 1440) + " d ago"; }

  var st = { api: null, mode: "", cardRows: [], agentRows: [], cards: [], agents: [], scene: null, toast: null, error: "", loaded: false, queue: [], open: null };

  // ----- who is ignored today (this device only) -----
  function today() { var d = new Date(); return d.getFullYear() + "-" + (d.getMonth() + 1) + "-" + d.getDate(); }
  function ignored() { try { var v = JSON.parse(localStorage.getItem("hq-field-ignored") || "{}"); return v.day === today() ? v.names || {} : {}; } catch (e) { return {}; } }
  function setIgnored(name, on) { var n = ignored(); if (on) n[name] = 1; else delete n[name]; try { localStorage.setItem("hq-field-ignored", JSON.stringify({ day: today(), names: n })); } catch (e) {} }

  function remap() { st.agents = M.agents(st.agentRows, ignored()); st.cards = M.cards(st.cardRows, Date.now()); }
  var agent = function (id) { return st.agents.filter(function (a) { return a.id === id; })[0]; };
  var card = function (id) { return st.cards.filter(function (c) { return String(c.id) === String(id); })[0]; };
  var cardsOf = function (a) { return st.cards.filter(function (c) { return c.source === a.id; }); };

  async function refresh(quiet) {
    if (quiet && !st.loaded) return;        // nothing to refresh after a sign-out or before the first read
    try {
      var r = await Promise.all([st.api.deck(), st.api.agents()]);
      st.cardRows = r[0] || []; st.agentRows = r[1] || []; st.error = ""; st.loaded = true;
    } catch (e) { st.error = (e && e.message) || String(e); if (!st.loaded && !quiet) return show("error"); }
    remap();
    if (dlg.open) return;                       // do not pull a card out from under the reader
    if (current() === "field" && st.scene && $("#field")) return paintField();
    route();
  }

  // ----- routing -----
  function current() { var h = location.hash.replace("#", ""); return h === "table" ? "table" : h.indexOf("agent-") === 0 && agent(h.slice(6)) ? "agent" : "field"; }
  function route() {
    if (!st.loaded) return;
    if (dlg.open) dlg.close();
    var v = current(); if (v !== "field" && st.scene) { st.scene.stop(); st.scene = null; }
    if (v === "table") table(); else if (v === "agent") profile(agent(location.hash.slice(7))); else field();
  }
  function go(h) { if (location.hash.replace("#", "") === h) route(); else location.hash = h; }
  window.addEventListener("hashchange", route);
  function show(what) {
    if (st.scene) { st.scene.stop(); st.scene = null; }
    var body = { loading: "<p class=\"lone\">Walking out to the field.</p>",
      signin: "<div class=\"lone\"><h1>Personal HQ</h1><p>Sign in on the deck first, then come back here.</p><p><a class=\"btn go\" href=\"../\">Go to sign in</a></p></div>",
      denied: "<div class=\"lone\"><h1>Personal HQ</h1><p>This account is not the owner of this HQ.</p></div>",
      error: "<div class=\"lone\"><h1>Personal HQ</h1><p>Could not reach HQ: " + esc(st.error) + "</p><p><button type=\"button\" class=\"btn\" id=\"again\">Try again</button></p></div>" }[what];
    app.innerHTML = "<section class=\"view\">" + body + "</section>";
    var b = $("#again"); if (b) b.onclick = function () { show("loading"); refresh(); };
  }

  // ----- toast with undo -----
  function toast(text, undoId) {
    st.toast = { text: text, undo: undoId }; clearTimeout(toast.t);
    toastEl.innerHTML = "<span>" + esc(text) + "</span>" + (undoId != null ? "<button type=\"button\" class=\"link\" id=\"undo\">Undo</button>" : "");
    toastEl.hidden = false;
    var u = $("#undo"); if (u) u.onclick = async function () { toastEl.hidden = true; try { await st.api.unswipe(undoId); } catch (e) { toast("Could not undo: " + ((e && e.message) || e)); } refresh(true); };
    toast.t = setTimeout(function () { toastEl.hidden = true; }, 9000);
  }

  // ----- the field -----
  function field() {
    app.innerHTML = "<section class=\"view\"><div class=\"bar\"><h1>Personal HQ</h1><p id=\"headline\"></p><a class=\"link sp\" href=\"../\" id=\"classic\">Swipe deck</a></div>" +
      "<div class=\"field\" id=\"field\"><div class=\"world\" id=\"world\"><img src=\"" + A + "field.jpg\" alt=\"An ink painting of a misty field with pines, a far tower and a wooden table in the near corner.\">" +
      "<canvas id=\"scene\" aria-hidden=\"true\"></canvas><div id=\"spots\"></div></div></div>" +
      "<nav class=\"roster\" id=\"roster\" aria-label=\"Everyone in the field\"></nav>" +
      (st.mode === "demo" ? "<p class=\"fine\">Example agents and cards. Sign in on the deck to see the real ones.</p>" : "") + "</section>";
    if (st.mode === "demo") $("#classic").hidden = true;
    st.scene = new S.Scene($("#scene"), { reduce: reduce });
    paintField(); st.scene.start();
    var f = $("#field"), w = $("#world"); if (w.offsetWidth > f.clientWidth) f.scrollLeft = (w.offsetWidth - f.clientWidth) * .42;   // phones pan across the scene
  }
  function paintField() {
    var secs = M.sections(st.cards), n = st.cards.length;
    $("#headline").textContent = M.headline(st.agents, st.cards) + (st.error ? " (Showing the last good read.)" : "");
    st.scene.setAgents(st.agents); st.scene.setStacks(secs.map(function (s) { return { count: s.cards.length, urgent: s.urgent }; }));
    var spots = st.scene.spots(), byId = {}; spots.forEach(function (s) { byId[s.id] = s; });
    $("#spots").innerHTML = "<button type=\"button\" class=\"spot tablespot\" data-go=\"table\"><span class=\"tag\">The table, " + esc(count(n, "card", "cards")) + "</span></button>" +
      st.agents.map(function (a) { var s = byId[a.id]; return "<button type=\"button\" class=\"spot person" + (a.ignored ? " ignored" : "") + "\" style=\"left:" + s.x.toFixed(2) + "%;top:" + s.y.toFixed(2) + "%;width:" + s.w.toFixed(2) + "%;height:" + s.h.toFixed(2) + "%\" data-go=\"agent-" + esc(a.id) + "\" aria-label=\"" + esc(a.name + ", " + a.status) + "\">" +
        (a.needs && !a.ignored ? "<span class=\"mark\"></span>" : "") + "<span class=\"tag\">" + esc(a.name) + "</span></button>"; }).join("");
    $("#roster").innerHTML = M.GROUPS.map(function (g) { var mine = st.agents.filter(function (a) { return a.group === g.key; }); if (!mine.length) return "";
      return "<div><b>" + g.label + "</b>" + mine.map(function (a) { return "<button type=\"button\" class=\"" + (a.needs && !a.ignored ? "need" : "") + (a.ignored || a.state === "off" ? " off" : "") + "\" data-go=\"agent-" + esc(a.id) + "\">" + esc(a.name) + "</button>"; }).join("") + "</div>"; }).join("") ||
      "<p class=\"fine\">No agent has reported yet.</p>";
    var f = $("#field"), world = $("#world");
    app.querySelectorAll("[data-go]").forEach(function (b) { b.onclick = function () {
      if (!b.classList.contains("spot") || reduce) return go(b.dataset.go);
      var r = f.getBoundingClientRect(), s = b.getBoundingClientRect();
      world.style.transformOrigin = ((s.left + s.width / 2 - r.left) / r.width * 100) + "% " + ((s.top + s.height / 2 - r.top) / r.height * 100) + "%";
      f.classList.add("zoom"); setTimeout(function () { go(b.dataset.go); }, 430);
    }; });
  }
  window.addEventListener("resize", function () { if (st.scene) { st.scene.resize(); if (reduce) st.scene.start(); } });

  // ----- the table -----
  function tile(c) { var a = agent(c.source);
    return "<button type=\"button\" class=\"tc\" data-id=\"" + esc(c.id) + "\"><span class=\"ttl\">" + esc(c.title) + "</span>" +
      "<span class=\"art\"><img src=\"" + A + "art" + c.art + ".jpg\" alt=\"\" loading=\"lazy\">" + (c.urgent ? "<span class=\"seal\">" + (c.kind === "alert" ? "Alert" : "Soon") + "</span>" : "") + "</span>" +
      "<span class=\"txt\">" + esc(c.why) + "</span><span class=\"foot\"><span>" + esc(a ? a.name : c.source) + "</span><span>" + esc(c.due) + "</span></span></button>"; }
  function table() {
    var secs = M.sections(st.cards), n = st.cards.length, need = st.cards.filter(function (c) { return c.urgent; }).length;
    app.innerHTML = "<section class=\"view\"><div class=\"bar\"><h1>The table</h1><p>" + (n ? cap(count(n, "decision", "decisions")) + " waiting" + (need ? ", " + count(need, "is", "are") + " pressing." : ".") : "Every card is decided.") + "</p>" +
      "<span class=\"sp tools\">" + (n > 1 ? "<button type=\"button\" class=\"link\" id=\"all\">Go through all " + n + "</button>" : "") + "<button type=\"button\" class=\"link\" id=\"back\">Back to the field</button></span></div>" +
      "<div class=\"tabletop\">" + (secs.length ? "<div class=\"cols\">" + secs.map(function (s) {
        return "<div class=\"col\"><div class=\"deckback\"><img src=\"" + A + "back.jpg\" alt=\"\"><h2>" + esc(s.label) + "</h2><button type=\"button\" class=\"through\" data-sec=\"" + s.key + "\">" + esc(count(s.cards.length, "card", "cards")) + (s.cards.length > 1 ? ", go through" : "") + "</button></div>" + s.cards.map(tile).join("") + "</div>"; }).join("") + "</div>"
        : "<p class=\"none\">The table is clear. Go back out to the field.</p>") + "</div></section>";
    $("#back").onclick = function () { go(""); };
    var all = $("#all"); if (all) all.onclick = function () { var q = st.cards.slice().sort(function (a, b) { return (b.urgent ? 1 : 0) - (a.urgent ? 1 : 0); }).map(function (c) { return c.id; }); openCard(q[0], q); };
    app.querySelectorAll(".through").forEach(function (b) { b.onclick = function () { var q = secs.filter(function (s) { return s.key === b.dataset.sec; })[0].cards.map(function (c) { return c.id; }); openCard(q[0], q); }; });
    app.querySelectorAll(".tc").forEach(function (b) { b.onclick = function () { var c = card(b.dataset.id); var q = M.sections(st.cards).filter(function (s) { return s.key === c.section; })[0].cards.map(function (x) { return x.id; }); openCard(c.id, q); }; });
  }

  // ----- one card, large. Drag it right to approve, left to dismiss. -----
  function openCard(id, queue) {
    var c = card(id); if (!c) { if (dlg.open) dlg.close(); return; }
    st.queue = (queue || [id]).filter(function (q) { return card(q); }); st.open = c.id;
    var a = agent(c.source), at = st.queue.map(String).indexOf(String(c.id)), more = st.queue.length > 1;
    dlg.innerHTML = "<div class=\"big\" id=\"big\"><span class=\"stamp yes\">" + esc(c.go) + "</span><span class=\"stamp no\">Dismiss</span>" +
      (more ? "<p class=\"where\">Card " + (at + 1) + " of " + st.queue.length + "</p>" : "") +
      "<h2>" + esc(c.title) + "</h2><div class=\"art\"><img src=\"" + A + "art" + c.art + ".jpg\" alt=\"\">" + (c.urgent ? "<span class=\"seal\">" + (c.kind === "alert" ? "Alert" : "Soon") + "</span>" : "") + "</div>" +
      (c.revised ? "<p class=\"revised\">" + esc(c.revised) + "</p>" : "") +
      "<div class=\"body\">" + (MD ? MD.render(c.body) : "<p>" + esc(c.body).replace(/\n/g, "<br>") + "</p>") + "</div>" +
      (c.reason ? "<p class=\"reason\"><b>Why this is yours to do.</b> " + esc(c.reason) + "</p>" : "") +
      (c.rows.length ? "<ul class=\"rows\">" + c.rows.map(function (r) { return "<li>" + esc(r.label) + (r.detail ? "<i>" + esc(r.detail) + "</i>" : "") + "</li>"; }).join("") + "</ul>" : "") +
      (c.draft ? "<div class=\"draft\">" + (c.draft.to ? "<p class=\"to\">To " + esc(c.draft.to) + (c.draft.subject ? " · " + esc(c.draft.subject) : "") + "</p>" : "") + "<p>" + esc(c.draft.text).replace(/\n/g, "<br>") + "</p></div>" : "") +
      "<dl class=\"meta\"><dt>From</dt><dd>" + (a ? "<button type=\"button\" class=\"link\" id=\"c-agent\">" + esc(a.name) + "</button>" : esc(c.source || "unknown")) + "</dd>" +
      (c.due ? "<dt>When</dt><dd>" + esc(c.due) + "</dd>" : "") + (c.url ? "<dt>Source</dt><dd><a class=\"link\" href=\"" + esc(/^https?:\/\//.test(c.url) ? c.url : "#") + "\" target=\"_blank\" rel=\"noopener noreferrer\">Open it</a></dd>" : "") + "</dl>" +
      "<div class=\"acts\"><button type=\"button\" class=\"btn go\" id=\"c-go\">" + esc(c.go) + "</button><button type=\"button\" class=\"btn\" id=\"c-back\">Send back</button><button type=\"button\" class=\"btn\" id=\"c-no\">Dismiss</button>" +
      (more ? "<button type=\"button\" class=\"btn\" id=\"c-skip\">Skip</button>" : "") + "<button type=\"button\" class=\"btn\" id=\"c-close\">Close</button></div>" +
      "<form class=\"note\" id=\"c-note\" hidden><input id=\"c-note-text\" maxlength=\"400\" autocomplete=\"off\" aria-label=\"What should change?\" placeholder=\"What should change?\"><button type=\"submit\" class=\"btn go\">Send back</button></form></div>";
    $("#c-close").onclick = function () { dlg.close(); };
    var ca = $("#c-agent"); if (ca) ca.onclick = function () { go("agent-" + a.id); };
    $("#c-go").onclick = function () { decide(c, "right"); }; $("#c-no").onclick = function () { decide(c, "left"); };
    var sk = $("#c-skip"); if (sk) sk.onclick = function () { next(c.id, true); };
    $("#c-back").onclick = function () { $("#c-note").hidden = false; $("#c-note-text").focus(); };
    $("#c-note").onsubmit = function (e) { e.preventDefault(); var t = $("#c-note-text").value.trim(); if (t) decide(c, "note", t); };
    drag($("#big"), c);
    if (!dlg.open) dlg.showModal();
    $("#big").scrollTop = 0;
  }
  function next(afterId, keep) {
    var q = st.queue.map(String), i = q.indexOf(String(afterId)), rest = st.queue.filter(function (id) { return card(id) && String(id) !== String(afterId); });
    if (!rest.length) { dlg.close(); return; }
    var after = st.queue.slice(i + 1).filter(function (id) { return card(id); })[0];
    openCard(after != null ? after : rest[0], keep ? st.queue : rest);
  }
  dlg.addEventListener("click", function (e) { if (e.target === dlg) dlg.close(); });
  dlg.addEventListener("close", function () { st.open = null; if (current() === "table") table(); });
  dlg.addEventListener("keydown", function (e) {
    if (!st.open || /INPUT|TEXTAREA/.test(e.target.tagName)) return; var c = card(st.open); if (!c) return;
    if (e.key === "ArrowRight") { e.preventDefault(); decide(c, "right"); } if (e.key === "ArrowLeft") { e.preventDefault(); decide(c, "left"); }
  });
  function drag(el, c) {
    var sx = 0, sy = 0, dx = 0, down = false, on = false, yes = el.querySelector(".yes"), no = el.querySelector(".no");
    el.addEventListener("pointerdown", function (e) { if (e.button || /BUTTON|INPUT|A/.test(e.target.tagName)) return; down = true; on = false; sx = e.clientX; sy = e.clientY; dx = 0; el.classList.remove("settle"); });
    el.addEventListener("pointermove", function (e) { if (!down) return; dx = e.clientX - sx; var dy = e.clientY - sy;
      if (!on) { if (Math.abs(dx) < 10 || Math.abs(dx) < Math.abs(dy)) return; on = true; el.classList.add("drag"); try { el.setPointerCapture(e.pointerId); } catch (x) {} }
      el.style.transform = "translate(" + dx + "px," + dy * .12 + "px) rotate(" + dx / 26 + "deg)"; yes.style.opacity = Math.max(0, Math.min(1, dx / 120)); no.style.opacity = Math.max(0, Math.min(1, -dx / 120)); });
    function end() { if (!down) return; down = false; if (!on) return; el.classList.remove("drag");
      if (dx > 120) return decide(c, "right"); if (dx < -120) return decide(c, "left");
      el.classList.add("settle"); el.style.transform = ""; yes.style.opacity = no.style.opacity = 0; }
    el.addEventListener("pointerup", end); el.addEventListener("pointercancel", end);
  }
  // how: right (approve or done), left (dismiss), note (send back with a note)
  async function decide(c, how, note) {
    if (decide.busy) return; decide.busy = true;
    var rows = st.cardRows, at = rows.map(function (r) { return String(r.id); }).indexOf(String(c.id)), row = rows[at];
    st.cardRows = rows.filter(function (r) { return String(r.id) !== String(c.id); }); remap();    // the card leaves now and comes back if the write fails
    var big = $("#big"); if (big && !reduce) { big.classList.add("fly"); big.style.transform = how === "right" ? "translate(120%,-30px) rotate(14deg)" : how === "left" ? "translate(-120%,-30px) rotate(-14deg)" : "translate(0,-60%)"; }
    var label = how === "right" ? c.go + ": done." : how === "left" ? "Dismissed." : "Sent back for a rewrite.";
    try {
      if (how === "note") await st.api.revise(c.id, note); else await st.api.swipe(c.id, how);
      toast(label, c.id);
    } catch (e) {
      var back = st.cardRows.slice(); back.splice(at < 0 ? 0 : at, 0, row); st.cardRows = back; remap();
      toast("Not saved: " + ((e && e.message) || e));
    }
    decide.busy = false;
    setTimeout(function () { if (dlg.open) next(c.id); }, reduce ? 0 : 240);
  }

  // ----- one agent -----
  function profile(a) {
    var r = a.row, mine = cardsOf(a), g = M.GROUPS.filter(function (x) { return x.key === a.group; })[0];
    var doing = AG && AG.detail ? AG.detail(r, new Date()) : a.status;
    var facts = [["Last good run", ago(r.last_ok_at) || "none on record"], ["Next run", r.on_demand ? "when called" : r.next_due_at ? (AG && AG.until ? AG.until(r.next_due_at, Date.now()) : "") : "not scheduled"], ["Runs on", r.last_host || r.runs_on || "unknown"]];
    var bars = [["Runs in the last day", r.runs_24h, Math.min(1, (r.runs_24h || 0) / 24)], ["Cards made in the last day", r.cards_24h, Math.min(1, (r.cards_24h || 0) / 12)], ["Cards from the last run", r.last_cards, Math.min(1, (r.last_cards || 0) / 6)]]
      .filter(function (b) { return b[1] != null; });
    app.innerHTML = "<section class=\"view\"><div class=\"bar\"><p>" + esc(g.label) + ": " + esc(g.does.toLowerCase()) + "</p><button type=\"button\" class=\"link sp\" id=\"back\">Back to the field</button></div>" +
      "<div class=\"album\"><div class=\"who" + (a.ignored ? " dim" : "") + "\"><img src=\"" + A + esc(a.face) + "\" alt=\"Ink portrait for " + esc(a.name) + "\"></div><div class=\"page\">" +
      "<div class=\"cartouche\"><h1>" + esc(a.name) + "</h1><p>" + esc(g.one) + " · " + esc(a.kind) + "</p></div>" +
      "<div class=\"status " + a.state + "\"><i></i>" + esc(a.ignored ? "Ignored for today" : a.status) + "</div>" +
      "<p class=\"doing\">" + esc(/[.!?]$/.test(doing) ? doing : doing + ".") + "</p>" +
      (r.last_error && (a.state === "hurt" || a.state === "help") ? "<p class=\"wound\">" + esc(String(r.last_error).slice(0, 300)) + "</p>" : "") +
      "<div><p class=\"lbl\">Last five runs</p><div class=\"runs\" id=\"runs\"><span>Reading the record.</span></div></div>" +
      (bars.length ? "<div class=\"bars\">" + bars.map(function (b) { return "<div><span>" + b[0] + "</span><em>" + esc(b[1]) + "</em><u style=\"width:" + Math.max(5, b[2] * 100) + "%\"></u></div>"; }).join("") + "</div>" : "") +
      "<dl class=\"meta\">" + facts.map(function (f) { return "<dt>" + f[0] + "</dt><dd>" + esc(f[1]) + "</dd>"; }).join("") + "</dl>" +
      "<div class=\"acts\">" + (mine.length ? "<button type=\"button\" class=\"btn go\" id=\"a-card\">See their " + esc(count(mine.length, "card", "cards")) + "</button>" : "") +
      "<button type=\"button\" class=\"btn\" id=\"a-ignore\">" + (a.ignored ? "Stop ignoring" : "Ignore for today") + "</button></div>" +
      "<div class=\"sealbox\" aria-hidden=\"true\">" + esc(a.name.charAt(0).toUpperCase()) + "</div></div></div></section>";
    $("#back").onclick = function () { go(""); };
    $("#a-ignore").onclick = function () { setIgnored(a.id, !a.ignored); remap(); profile(agent(a.id)); };
    var b = $("#a-card"); if (b) b.onclick = function () { var q = mine.map(function (c) { return c.id; }); go("table"); setTimeout(function () { openCard(q[0], q); }, 80); };
    st.api.runs(a.id).then(function (runs) {
      var box = $("#runs"); if (!box || current() !== "agent") return; runs = (runs || []).slice(0, 5).reverse();
      var ok = runs.filter(function (x) { return x.finished_at && !x.error; }).length, dots = [];
      for (var i = 0; i < 5; i++) { var x = runs[i - (5 - runs.length)]; dots.push("<i class=\"" + (!x ? "none" : x.error ? "fail" : x.finished_at ? "ok" : "live") + "\" title=\"" + (!x ? "No run" : x.error ? "Failed" : x.finished_at ? "Finished" : "Running") + "\"></i>"); }
      box.innerHTML = dots.join("") + "<span>" + (runs.length ? ok + " of " + runs.length + " finished clean." : "No runs on record yet.") + "</span>";
    }).catch(function () { var box = $("#runs"); if (box) box.innerHTML = "<span>The run record could not be read.</span>"; });
  }

  // ----- data sources -----
  function must(r) { if (r.error) throw new Error(r.error.message); return r; }
  function liveApi(sb) {
    return {
      deck: async function () { return must(await sb.from("today_deck").select("*")).data; },
      agents: async function () { return must(await sb.from("agent_status").select("*")).data; },
      swipe: async function (id, dir) { must(await sb.rpc("hq_swipe", { p_card: id, p_dir: dir, p_snooze_until: null, p_veto: [], p_edit: null })); },
      revise: async function (id, note) { must(await sb.rpc("hq_revise", { p_card: id, p_note: note })); },
      unswipe: async function (id) { must(await sb.rpc("hq_unswipe", { p_card: id })); },
      runs: async function (name) { return must(await sb.from("runs").select("started_at,finished_at,error,cards_upserted").eq("source", name).order("started_at", { ascending: false }).limit(5)).data; },
      live: function (onEvent) {
        var ch = sb.channel("hq-field").on("postgres_changes", { event: "*", schema: "public", table: "runs" }, onEvent)
          .on("postgres_changes", { event: "*", schema: "public", table: "sources" }, onEvent).subscribe();
        return function () { sb.removeChannel(ch); };
      }
    };
  }
  function start(api, mode) {
    st.api = api; st.mode = mode; show("loading");
    refresh().then(function () {
      var t = 0; if (api.live) api.live(function () { clearTimeout(t); t = setTimeout(function () { refresh(true); }, 1500); });
      setInterval(function () { if (!document.hidden) refresh(true); }, 60000);
    });
  }
  async function boot() {
    var local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname) || /\.localhost$/.test(location.hostname);
    var wantsDemo = /[?&]demo=1(&|$)/.test(location.search);
    // Example data only where there is no real HQ to read: a local preview asked for it, or a copy of this page with no database client.
    if (!window.supabase || !window.HQ_CONFIG || (local && wantsDemo)) return start(window.HQFieldDemo.api(), "demo");
    show("loading");
    try {
      var sb = window.supabase.createClient(window.HQ_CONFIG.url, window.HQ_CONFIG.key, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, flowType: "pkce" } });
      var got = await sb.auth.getSession(); if (got.error) throw new Error(got.error.message);
      if (!got.data.session) return show("signin");
      var own = await sb.rpc("hq_is_owner"); if (own.error) throw new Error(own.error.message);
      if (own.data !== true) return show("denied");
      sb.auth.onAuthStateChange(function (event) { if (event === "SIGNED_OUT") { st.loaded = false; st.cardRows = []; st.agentRows = []; show("signin"); } });
      start(liveApi(sb), "live");
    } catch (e) { st.error = (e && e.message) || String(e); show("error"); }
  }
  boot();
})();
