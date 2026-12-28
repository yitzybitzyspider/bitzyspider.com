// HQ ink view: turns the two private pages (hq_pages, D-101) into what the calendar and health scenes write.
// No DOM, network or clock of its own, so tests can drive it. Times are shown in the device's own zone.
(function (root) {
  "use strict";
  var DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  var MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  var SCROLL_MAX = 5, STALE_MS = 26 * 3600e3;
  // Which places on the road are used, nearest first, by how many big days there are: stones, then the two gates.
  var ROAD = [[], ["g1"], ["g1", "g2"], ["s2", "g1", "g2"], ["s2", "s3", "g1", "g2"], ["s1", "s2", "s3", "g1", "g2"]];

  function dayOf(d) { return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); }
  function when(v, allDay) {
    if (!v) return null;
    if (allDay) { var p = String(v).slice(0, 10).split("-"); return new Date(+p[0], p[1] - 1, +p[2]); }
    var d = new Date(v); return isNaN(d.getTime()) ? null : d;
  }
  function cut(s, max) {
    s = String(s == null ? "" : s).replace(/\s*\([^)]*\)/g, "").replace(/[\u2013\u2014]/g, "-").replace(/\s+/g, " ").trim() || "Untitled";
    if (s.length <= max) return s;
    var c = s.slice(0, max - 1), sp = c.lastIndexOf(" ");
    return (sp > max * .5 ? c.slice(0, sp) : c).replace(/[\s.,;:&-]+$/, "") + "\u2026";
  }
  function short(d) { var m = d.getMinutes(); return (d.getHours() % 12 || 12) + (m ? ":" + (m < 10 ? "0" : "") + m : ""); }
  function clock(d) { var m = d.getMinutes(); return (d.getHours() % 12 || 12) + ":" + (m < 10 ? "0" : "") + m + (d.getHours() < 12 ? " am" : " pm"); }
  function ordinal(n) { var t = n % 100; return n + (t > 10 && t < 14 ? "th" : ["th", "st", "nd", "rd"][n % 10] || "th"); }
  function asOf(updated, nowMs) {
    var t = updated ? new Date(updated).getTime() : NaN;
    if (isNaN(t) || nowMs - t < STALE_MS) return "";
    var d = new Date(t); return "Last brought up to date on " + DAYS[d.getDay()] + " the " + ordinal(d.getDate()) + ".";
  }

  function calendar(page, nowMs) {
    var now = new Date(nowMs), today = dayOf(now), tomorrow = dayOf(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1));
    var out = { title: DAYS[now.getDay()] + " the " + ordinal(now.getDate()), scroll: [], day: [], road: [], notes: [] };
    if (!page || !page.data) { out.scroll = ["not here yet"]; out.notes = ["The calendar has not been brought over yet."]; return out; }
    var list = (Array.isArray(page.data.entries) ? page.data.entries : []).map(function (e) {
      var s = when(e.start, e.all_day), n = when(e.end, e.all_day);
      return s && { e: e, s: s, n: n && n > s ? n : null };
    }).filter(Boolean).sort(function (a, b) { return a.s - b.s; });
    var mine = list.filter(function (x) { return x.s.getTime() < tomorrow && (x.n ? x.n.getTime() > today : x.s.getTime() >= today); });
    out.day = mine.map(function (x) {
      var card = x.e.kind === "card", sub = [];
      if (x.e.location) sub.push(String(x.e.location).replace(/[\u2013\u2014]/g, "-"));
      return { time: x.e.all_day ? "all day" : (card ? "due " : "") + clock(x.s) + (x.n && !card ? " to " + clock(x.n) : ""), title: cut(x.e.title, 90), sub: sub.join(", "), big: !!x.e.urgent };
    });
    out.scroll = mine.slice(0, mine.length > SCROLL_MAX ? SCROLL_MAX - 1 : SCROLL_MAX).map(function (x) { return (x.e.all_day ? "" : short(x.s) + " ") + cut(x.e.title, 15); });
    if (mine.length > SCROLL_MAX) out.scroll.push("and " + (mine.length - SCROLL_MAX + 1) + " more");
    if (!mine.length) out.scroll = ["a clear day"];
    // The road: do-not-miss days after today, one place each, nearest first.
    var by = {}, keys = [];
    list.forEach(function (x) { if (!x.e.urgent || x.s.getTime() < tomorrow) return; var k = dayOf(x.s); if (!by[k]) { by[k] = []; keys.push(k); } by[k].push(x); });
    var use = keys.slice(0, ROAD.length - 1), spots = ROAD[use.length];
    out.road = use.map(function (k, i) {
      var d = new Date(+k), g = by[k];
      return { at: spots[i], text: MONTHS[d.getMonth()] + " " + d.getDate() + " " + cut(g[0].e.title, 26), more: g.length - 1 };
    });
    if (keys.length > use.length) out.notes.push((keys.length - use.length) + " more big " + (keys.length - use.length === 1 ? "day waits" : "days wait") + " further on.");
    (Array.isArray(page.data.problems) ? page.data.problems : []).forEach(function (p) { out.notes.push(String(p)); });
    var old = asOf(page.updated_at, nowMs); if (old) out.notes.push(old);
    return out;
  }

  var MARK = { up: "above usual", down: "below usual", level: "as usual" };
  function show(field, v) {
    if (v == null) return "no record";
    if (field === "sleep_minutes") return Math.floor(v / 60) + "h " + (v % 60 < 10 ? "0" : "") + (v % 60) + "m";
    if (field === "hrv_ms") return v + " ms";
    return field === "steps" ? String(v).replace(/\B(?=(\d{3})+$)/g, ",") : String(v);
  }
  // Every figure and mark is worked out by the collector (the same code as `hq health`); this only words it.
  function health(page, nowMs) {
    if (!page || !page.data || !Array.isArray(page.data.vitals)) return { empty: "The health page has not been brought over yet." };
    var d = page.data, get = function (f) { return d.vitals.filter(function (v) { return v.field === f; })[0] || {}; };
    var row = function (f, label) { var v = get(f); return { label: label, value: show(f, v.value), mark: v.value == null ? "" : MARK[v.mark] || "" }; };
    var week = function (f, list) {
      var max = Math.max.apply(null, [1].concat((list || []).map(function (r) { return r.value || 0; })));
      return (list || []).map(function (r) { var p = String(r.date).split("-"), day = new Date(+p[0], p[1] - 1, +p[2]).getDay();
        return { day: DAYS[day].charAt(0), text: show(f, r.value), part: r.value == null ? null : r.value / max }; });
    };
    var night = when(d.night, true), steps = get("steps").date ? when(get("steps").date, true) : null;
    return { movement: [row("steps", steps ? "Steps, " + DAYS[steps.getDay()] : "Steps")], steps: week("steps", d.steps),
      rest: [row("sleep_minutes", "Sleep"), row("readiness", "Readiness"), row("hrv_ms", "Pulse variation")], sleep: week("sleep_minutes", d.sleep),
      night: night ? "the night into " + DAYS[night.getDay()] + " the " + ordinal(night.getDate()) : "", note: asOf(page.updated_at, nowMs) };
  }

  var api = { calendar: calendar, health: health, cut: cut, SCROLL_MAX: SCROLL_MAX };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.HQInkPages = api;
})(typeof window !== "undefined" ? window : globalThis);
