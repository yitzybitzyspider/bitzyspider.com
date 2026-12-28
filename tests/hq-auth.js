// HQ sign-in gate: node tests/hq-auth.js
// Drives hq/auth.js against a fake Supabase client. The database-side allowlist is
// proven separately by supabase/tests/rls_core.sql.
"use strict";
const path = require("path"), fs = require("fs");
const A = require(path.join(__dirname, "..", "hq", "auth.js"));
let failed = 0;
const ok = (name, cond) => { console.log((cond ? "pass " : "FAIL ") + name); if (!cond) failed++; };

function fakes(opts) {
  const calls = { signOut: 0, oauth: null, rpc: 0 };
  let session = opts.session || null, listener = null;
  const sb = {
    auth: {
      getSession: async () => opts.sessionError ? { error: { message: "boom" } } : { data: { session }, error: null },
      signOut: async () => { calls.signOut++; session = null; if (listener) listener("SIGNED_OUT", null); return {}; },
      signInWithOAuth: async (a) => { calls.oauth = a; return opts.oauthError ? { error: { message: "Unsupported provider" } } : {}; },
      onAuthStateChange: (fn) => { listener = fn; }
    },
    rpc: async (name) => { calls.rpc++; calls.rpcName = name; return opts.rpcError ? { error: { message: "rpc down" } } : { data: opts.isOwner, error: null }; }
  };
  const seen = []; const handlers = {};
  const ui = { show: (v, s) => seen.push(v), onSignIn: (fn) => handlers.in = fn, onSignOut: (fn) => handlers.out = fn };
  return { sb, ui, calls, seen, handlers, last: () => seen[seen.length - 1] };
}
const loc = { origin: "https://bitzyspider.com", href: "https://bitzyspider.com/hq/?next=https://evil.example" };

(async () => {
  ok("route: no session shows sign-in", A.route({ session: null }) === "signin");
  ok("route: session, unknown owner is checking", A.route({ session: {}, isOwner: null }) === "checking");
  ok("route: owner sees deck", A.route({ session: {}, isOwner: true }) === "deck");
  ok("route: stranger is denied", A.route({ session: null, denied: true }) === "denied");
  ok("route: error wins", A.route({ session: {}, isOwner: true, error: "x" }) === "error");
  ok("redirect ignores query and stays on /hq/", A.redirectTarget(loc) === "https://bitzyspider.com/hq/");

  let f = fakes({});
  await A.boot(f.sb, f.ui, loc);
  ok("signed out: shows sign-in and never asks the database", f.last() === "signin" && f.calls.rpc === 0);
  await f.handlers.in();
  ok("sign-in uses Google and the fixed redirect", f.calls.oauth.provider === "google" && f.calls.oauth.options.redirectTo === "https://bitzyspider.com/hq/");

  f = fakes({ session: { user: { email: "stranger@x" } }, isOwner: false });
  await A.boot(f.sb, f.ui, loc);
  ok("stranger: denied, signed out, deck never shown", f.last() === "denied" && f.calls.signOut === 1 && !f.seen.includes("deck"));
  ok("stranger: asked hq_is_owner", f.calls.rpcName === "hq_is_owner");

  let st = await (async () => { const g = fakes({ session: { user: {} }, isOwner: false }); const s = await A.boot(g.sb, g.ui, loc); g.sb.auth.signOut(); await 0; return { s, g }; })();
  ok("stranger: a late SIGNED_OUT event does not replace the denied view", st.g.last() === "denied" && st.s.session === null);

  f = fakes({ session: { user: { email: "owner@x" } }, isOwner: true });
  await A.boot(f.sb, f.ui, loc);
  ok("owner: deck shown, not signed out", f.last() === "deck" && f.calls.signOut === 0);
  await f.handlers.out();
  ok("owner signs out: back to sign-in", f.last() === "signin" && f.calls.signOut === 1);

  f = fakes({ session: { user: {} }, isOwner: "true" });
  await A.boot(f.sb, f.ui, loc);
  ok("truthy non-boolean owner answer is denied", f.last() === "denied");

  f = fakes({ session: { user: {} }, rpcError: true });
  await A.boot(f.sb, f.ui, loc);
  ok("owner check failing shows error, not deck", f.last() === "error" && !f.seen.includes("deck"));

  f = fakes({ sessionError: true });
  await A.boot(f.sb, f.ui, loc);
  ok("session lookup failing shows error", f.last() === "error");

  f = fakes({ oauthError: true });
  await A.boot(f.sb, f.ui, loc); await f.handlers.in();
  ok("provider not enabled surfaces an error", f.last() === "error");

  const html = fs.readFileSync(path.join(__dirname, "..", "hq", "index.html"), "utf8");
  ok("page is noindex", /name="robots" content="noindex/.test(html));
  ok("page loads no third-party script", !/<script[^>]+src="https?:/.test(html));
  ok("page has no Clarity tag", !/clarity/i.test(html));
  ok("no service key or JWT secret in hq/", !/service_role|sb_secret_/.test(html + fs.readFileSync(path.join(__dirname, "..", "hq", "config.js"), "utf8")));
  const sw = fs.readFileSync(path.join(__dirname, "..", "hq", "sw.js"), "utf8");
  const shell = JSON.parse(sw.match(/var SHELL = (\[[\s\S]*?\]);/)[1]);
  ok("every file the service worker pre-caches exists", shell.every(f => f === "./" || fs.existsSync(path.join(__dirname, "..", "hq", f))));
  ok("every script the page loads is pre-cached", [...html.matchAll(/<script src="([^"]+)"/g)].every(m => shell.includes(m[1])));
  ok("service worker ignores other origins", /url\.origin !== self\.location\.origin/.test(sw) && !/supabase\.co/.test(sw));
  const man = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "hq", "manifest.webmanifest"), "utf8"));
  ok("manifest is installable", man.display === "standalone" && man.start_url === "/hq/" && man.scope === "/hq/" && man.icons.some(i => i.sizes === "192x192") && man.icons.some(i => i.sizes === "512x512") && man.icons.some(i => i.purpose === "maskable") && man.icons.every(i => fs.existsSync(path.join(__dirname, "..", "hq", i.src))));
  ok("manifest_colors_and_scope: the paper color, the same id, start_url and scope, the new description",
    man.background_color === "#e8e2d5" && man.theme_color === "#e8e2d5" && man.id === "/hq/" && man.start_url === "/hq/" && man.scope === "/hq/" && man.description === "Personal HQ");
  ok("manifest_colors_and_scope: the ink page links the manifest the installed app opens", /<link rel="manifest" href="manifest\.webmanifest">/.test(html));

  // classic_page_is_noindex_and_unlinked: the old deck sits at /hq/classic/, out of search, and the only link to it
  // anywhere on the site is the ink page's "Choose rows on the deck" action on a batch card (issue #172).
  const repo = path.join(__dirname, ".."), { execSync } = require("child_process");
  const classic = fs.readFileSync(path.join(repo, "hq", "classic", "index.html"), "utf8");
  const site = execSync("git ls-files", { cwd: repo, encoding: "utf8" }).split("\n")
    .filter(f => /\.(html|js|webmanifest|json|xml|txt)$/.test(f) && !/^(tests|docs|scripts|supabase|legacy|learn|node_modules)\//.test(f) && !/^hq\/classic\//.test(f) && fs.existsSync(path.join(repo, f)));
  const linking = site.filter(f => /classic\//.test(fs.readFileSync(path.join(repo, f), "utf8")));
  const inkLinks = [...html.matchAll(/<a [^>]*href="([^"]*classic[^"]*)"[^>]*>([^<]*)/g)].map(m => m[1] + " " + m[2]);
  ok("classic_page_is_noindex_and_unlinked: the old page is noindex", /<meta name="robots" content="noindex, nofollow">/.test(classic));
  ok("classic_page_is_noindex_and_unlinked: linked only from the batch card's action on the ink page",
    linking.join() === "hq/index.html" && JSON.stringify(inkLinks) === JSON.stringify(["classic/ Choose rows on the deck"]) && /<a class="act s1 rows" href="classic\/">/.test(html),
    { linking, inkLinks });
  ok("classic_page_is_noindex_and_unlinked: nothing on the site links to the removed /hq/field/", !site.some(f => /hq\/field\/|href="field\//.test(fs.readFileSync(path.join(repo, f), "utf8"))) && !fs.existsSync(path.join(repo, "hq", "field")));
  const robots = fs.readFileSync(path.join(__dirname, "..", "robots.txt"), "utf8");
  ok("robots.txt disallows /hq/", /Disallow: \/hq\//.test(robots));

  console.log(failed ? failed + " failed" : "all pass");
  process.exit(failed ? 1 : 0);
})();
