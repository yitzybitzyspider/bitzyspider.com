// HQ ink view: every database call the page makes, and nothing else. The client is passed in, so a test can
// hand it a fake. Reads: today_deck, agent_status, runs, hq_pages. Writes: hq_swipe and hq_revise only (D-078, issue #140).
(function (root) {
  "use strict";
  var node = typeof module !== "undefined" && module.exports;
  var M = node ? require("./map.js") : root.HQInkMap, AUTH = node ? require("../auth.js") : root.HQAuth;
  var NOTE_MAX = 4000;   // hq_revise refuses a longer note, so the page cuts it first

  function fail(message, code) { var e = new Error(message); e.code = code; return e; }
  function must(r) { if (r && r.error) throw fail(r.error.message || String(r.error), r.error.code); return r || {}; }
  function idOf(card) { return card && typeof card === "object" ? card.id : card; }
  function isBatch(card) { return !!(card && typeof card === "object" && (card.batch || card.kind === "batch")); }
  function cleanNote(note) { return String(note == null ? "" : note).trim().slice(0, NOTE_MAX); }

  function Store(sb, clock) {
    clock = clock || function () { return new Date(); };
    return {
      deck: async function () { return must(await sb.from("today_deck").select("*")).data || []; },
      agents: async function () { return must(await sb.from("agent_status").select("*")).data || []; },
      runs: async function (name) {
        return must(await sb.from("runs").select("started_at,finished_at,error,cards_upserted").eq("source", name).order("started_at", { ascending: false }).limit(5)).data || [];
      },
      // One private page (D-101): calendar, health or health-picture. null when nothing has been brought over yet.
      page: async function (name) { return (must(await sb.from("hq_pages").select("data,updated_at").eq("name", name).limit(1)).data || [])[0] || null; },
      // Approve. A batch card has no approve here: its rows are chosen on the swipe deck (D-077 (8)).
      approve: async function (card) {
        if (isBatch(card)) throw fail("Choose rows on the deck", "BATCH");
        must(await sb.rpc("hq_swipe", { p_card: idOf(card), p_dir: "right", p_snooze_until: null, p_veto: [], p_edit: null }));
      },
      // Set aside until 06:00 tomorrow, device time.
      aside: async function (card) {
        must(await sb.rpc("hq_swipe", { p_card: idOf(card), p_dir: "up", p_snooze_until: M.asideTime(clock()), p_veto: [], p_edit: null }));
      },
      // Send back with a note. No note, no call.
      revise: async function (card, note) {
        var n = cleanNote(note);
        if (!n) throw fail("Write a note first", "EMPTY_NOTE");
        must(await sb.rpc("hq_revise", { p_card: idOf(card), p_note: n }));
      },
      live: function (onEvent) {
        var ch = sb.channel("hq-ink").on("postgres_changes", { event: "*", schema: "public", table: "runs" }, onEvent)
          .on("postgres_changes", { event: "*", schema: "public", table: "sources" }, onEvent).subscribe();
        return function () { sb.removeChannel(ch); };
      }
    };
  }

  // Sign-in happens on this page, which is /hq/ (issue #172). The gate reads the session on this device and asks
  // hq_is_owner, and decides as hq/auth.js route() does: no session is "signin"; not the owner is "denied", and that
  // session is dropped so nothing lingers on this device; a failed read is an error. Nothing else is read first.
  async function gate(sb) {
    var got = await sb.auth.getSession();
    if (got.error) return { error: got.error.message || "Could not read the session." };
    if (!got.data || !got.data.session) return { signin: "signin" };
    var own = await sb.rpc("hq_is_owner");
    if (own.error) return { error: own.error.message || "Could not check who you are." };
    if (own.data === true) return { ok: true };
    // Drop the session as hq/auth.js does; if the server cannot be reached, drop it on this device at least.
    var out = null; try { out = await sb.auth.signOut(); } catch (e) { out = { error: e }; }
    if (out && out.error) { try { await sb.auth.signOut({ scope: "local" }); } catch (e) { /* the denied line shows either way */ } }
    return { signin: "denied" };
  }
  // Google sign-in through hq/auth.js's fixed return address: always /hq/ on this origin (D-017).
  async function signIn(sb, loc) {
    var res = await sb.auth.signInWithOAuth({ provider: "google", options: { redirectTo: AUTH.redirectTarget(loc) } });
    if (res && res.error) throw fail(res.error.message || String(res.error));
  }

  // Sample data only with no database client, or on localhost with ?demo=1 (D-077 (10)).
  function wantsDemo(env) { return !env.client || !!(env.local && /[?&]demo=1(&|$)/.test(env.search || "")); }
  // env: client, local, search, demo (the sample api), clock, signin(view), fail(message), ready(api, mode, first), retry(again)
  // Signed out or not the owner, signin("signin" or "denied") is called and nothing is read; no state leaves the page.
  // A failed live load says so through fail(); it never falls back to sample data. With retry, the next poll tries
  // the whole boot again (gate included), so the page loads by itself once the network is back (issue #141).
  async function boot(env) {
    if (wantsDemo(env)) {
      var d = env.demo, first = await Promise.all([d.deck(), d.agents()]);
      return env.ready(d, "demo", { deck: first[0], agents: first[1] });
    }
    function failed(message) { env.fail(message); if (env.retry) env.retry(function () { return boot(env); }); }
    var g;
    try { g = await gate(env.client); } catch (e) { return failed((e && e.message) || String(e)); }
    if (g.signin) return env.signin(g.signin);
    if (g.error) return failed(g.error);
    var api = Store(env.client, env.clock), r;
    try { r = await Promise.all([api.deck(), api.agents()]); } catch (e) { return failed((e && e.message) || String(e)); }
    return env.ready(api, "live", { deck: r[0], agents: r[1] });
  }

  // One decision at a time. A second click while one is on its way makes no call.
  // Answers { ok } or { ok:false, line, handled } where handled means another device already decided this card.
  function Decider(api) {
    var busy = false;
    return {
      busy: function () { return busy; },
      decide: async function (card, verb, note) {
        if (busy) return { ok: false, busy: true };
        if (verb === "approve" && isBatch(card)) return { ok: false, line: "Choose rows on the deck" };
        if (verb === "back" && !cleanNote(note)) return { ok: false, line: "Write a note first" };
        busy = true;
        try {
          if (verb === "approve") await api.approve(card);
          else if (verb === "back") await api.revise(card, note);
          else if (verb === "aside") await api.aside(card);
          else throw fail("Unknown choice " + verb);
          return { ok: true };
        } catch (e) {
          if (e && e.code === "P0003") return { ok: false, handled: true, line: "That card was already handled" };
          return { ok: false, line: "Not saved: " + ((e && e.message) || String(e)) + ". Try again." };
        } finally { busy = false; }
      }
    };
  }

  var api = { NOTE_MAX: NOTE_MAX, Store: Store, gate: gate, signIn: signIn, wantsDemo: wantsDemo, boot: boot, Decider: Decider, must: must };
  if (node) module.exports = api;
  else root.HQInkStore = api;
})(typeof window !== "undefined" ? window : globalThis);
