// HQ field view: the mapping from database rows to the scene, and its wiring to the database.  node tests/hq-field.js
"use strict";
const fs = require("fs"), path = require("path");
const repo = path.join(__dirname, ".."), dir = path.join(repo, "hq", "field");
const M = require("../hq/field/map.js"), SC = require("../hq/field/scene.js");
const S = require("./lib/schema.js").load(path.join(repo, "supabase", "migrations"));
let failed = 0;
const ok = (name, cond, extra) => { console.log((cond ? "pass " : "FAIL ") + name + (cond || extra === undefined ? "" : "  -> " + JSON.stringify(extra))); if (!cond) failed++; };
const read = f => fs.readFileSync(path.join(dir, f), "utf8");
const html = read("index.html"), app = read("app.js");

// ----- 1. agents become figures -----
const row = (name, kind, state, extra) => Object.assign({ name, title: name + " title", kind, state, on_demand: false }, extra || {});
ok("auditors watch, collectors work, workers and executors build", ["auditor", "collector", "worker", "executor", "mystery"].map(M.groupOf).join() === "watch,work,build,build,work");
const states = { running: "work", ok: "work", late: "help", failed: "hurt", hung: "hurt", never: "rest", off: "off", planned: "off" };
ok("every database state has a pose", Object.keys(states).every(s => M.sceneState({ state: s }) === states[s]), Object.keys(states).map(s => M.sceneState({ state: s })));
ok("a healthy on-demand agent rests until called", M.sceneState({ state: "ok", on_demand: true }) === "rest");
ok("an unknown state rests rather than crashing", M.sceneState({ state: "something-new" }) === "rest");
ok("only late, failed and hung agents ask for you", ["late", "failed", "hung"].every(s => M.needsYou({ state: s })) && ["ok", "running", "off", "never"].every(s => !M.needsYou({ state: s })));
const ags = M.agents([row("warden", "auditor", "ok"), row("email", "collector", "failed"), row("cmg", "collector", "late"), row("ghost", "collector", "planned"), row("reviser", "worker", "ok", { on_demand: true }), null, {}], { cmg: 1 });
ok("planned agents and broken rows are left out of the field", ags.length === 4 && !ags.some(a => a.id === "ghost"), ags.map(a => a.id));
ok("watchers come first, then workers, then builders", ags.map(a => a.group).join() === "watch,work,work,build");
ok("an ignored agent is flagged", ags.find(a => a.id === "cmg").ignored === true && ags.find(a => a.id === "email").ignored === false);
ok("a running agent moves faster than an idle one", M.agents([row("a", "collector", "running")])[0].tempo > M.agents([row("a", "collector", "ok")])[0].tempo);
const many = []; for (let i = 0; i < 14; i++) many.push("agent" + i);
const f10 = M.faces(many.slice(0, 10)), f14 = M.faces(many);
ok("up to ten agents each get their own face", new Set(Object.values(f10)).size === 10);
ok("past ten, everyone still has a face that exists", many.every(n => M.FACES.includes(f14[n])));
ok("an agent keeps the same face when others come and go", M.faces(["email", "cmg", "x"]).email === M.faces(["email", "y", "z", "cmg"]).email);
ok("every face and illustration file exists", M.FACES.every(f => fs.existsSync(path.join(dir, "assets", f))) && [...Array(12)].every((_, i) => fs.existsSync(path.join(dir, "assets", "art" + (i + 1) + ".jpg"))) && ["field.jpg", "back.jpg"].every(f => fs.existsSync(path.join(dir, "assets", f))));

// ----- 2. the scene places any number of agents -----
const big = []; ["watch", "work", "build"].forEach(g => { for (let i = 0; i < 12; i++) big.push({ id: g + i, group: g, state: "work" }); });
const figs = SC.layout(big);
ok("thirty-six agents all land inside the painting", figs.length === 36 && figs.every(f => f.x > 20 && f.x < SC.W - 20 && f.y > 200 && f.y < SC.H - 40), figs.filter(f => !(f.x > 20 && f.x < SC.W - 20 && f.y > 200 && f.y < SC.H - 40)).map(f => [f.id, f.x, f.y]));
ok("no two agents share a spot", new Set(figs.map(f => f.x + ":" + f.y)).size === figs.length);
ok("an unknown group still gets a place", SC.layout([{ id: "x", group: "nope", state: "work" }])[0].group === "work");
ok("hurt falls, late waves, resting and ignored sit", SC.mode({ state: "hurt", act: "dig" }) === "fall" && SC.mode({ state: "help", act: "dig" }) === "wave" && SC.mode({ state: "rest", act: "dig" }) === "sit" && SC.mode({ state: "work", act: "dig", ignored: true }) === "sit" && SC.mode({ state: "work", act: "dig" }) === "dig");
const fall = figs[0]; fall.state = "hurt"; let up = 0, down = 0;
for (let t = 0; t < 11; t += .1) { const r = SC.pose(fall, t).rot; if (r > 1.3) down++; if (r < .3) up++; }
ok("a hurt agent gets up and falls again", up > 5 && down > 20, { up, down });
ok("every pose is finite for every activity", figs.every(f => [0, 1.7, 33.3].every(t => Object.values(SC.pose(f, t)).every(v => typeof v !== "number" || isFinite(v)))));

// ----- 3. cards -----
const now = Date.parse("2026-11-28T12:00:00Z"), at = h => new Date(now + h * 3600e3).toISOString();
const cs = M.cards([
  { id: 1, kind: "approve", bucket: "startup", source: "email", title: "Reply", body_md: "> quoted line\n\nSecond paragraph.", proposed_action: { type: "email_reply", draft: { to: "a@b.example", subject: "Re", text: "Hi" } } },
  { id: 2, kind: "todo", bucket: "community", source: "cmg", title: "Register", due_at: at(5), raw: { todo_reason: "Needs your login." } },
  { id: 3, kind: "alert", bucket: "inputs", source: "warden", title: "Stale" },
  { id: 4, kind: "fyi", bucket: "not-a-bucket", title: "<img src=x onerror=alert(1)>", body_md: "**bold** [link](javascript:alert(1))" },
  { id: 5, kind: "batch", bucket: "community", proposed_action: { type: "contacts_update" }, raw: { rows: [{ id: "a", label: "Avi" }] }, due_at: at(72) },
  { kind: "approve", title: "no id" }, null
], now);
ok("rows without an id are dropped", cs.length === 5);
ok("an unknown bucket lands in everything else", cs[3].section === "other");
ok("the button says what approving does", cs.map(c => c.go).join("|") === "Send|Mark done|Got it|Got it|Update contacts", cs.map(c => c.go));
ok("alerts and anything due within a day are pressing", cs.map(c => c.urgent).join() === "false,true,true,false,false", cs.map(c => c.urgent));
ok("the draft, the reason and the batch rows come through", cs[0].draft.to === "a@b.example" && cs[1].reason === "Needs your login." && cs[4].rows.length === 1 && cs[1].draft === null);
ok("the short line is plain text with no markdown", cs[0].why === "quoted line" && cs[3].why === "bold link", [cs[0].why, cs[3].why]);
ok("a missing title does not crash", cs[4].title === "Untitled");
ok("every card gets one of the twelve illustrations", cs.every(c => c.art >= 1 && c.art <= 12));
const secs = M.sections(cs);
ok("only sections with cards are shown, pressing cards first", secs.map(s => s.key).join() === "startup,community,inputs,other" && secs[1].cards[0].id === 2, secs.map(s => s.key));
ok("due text reads plainly", M.due(at(-1), now).text === "Overdue" && M.due(at(.5), now).text === "Due within the hour" && M.due(at(30), now).text === "Due in 1 day" && M.due(null, now) === null && M.due("garbage", now) === null);
ok("the headline counts agents and cards", M.headline(ags, cs) === "1 working, 1 resting, 1 needs you. 5 cards on the table.", M.headline(ags, cs));
ok("an empty HQ still has a headline", M.headline([], []) === "0 working, 0 resting, 0 need you. 0 cards on the table.");

// ----- 4. the page and the database agree -----
const scripts = [...html.matchAll(/<script src="([^"]+)"/g)].map(m => m[1]);
ok("every script the page loads exists", scripts.length >= 8 && scripts.every(f => fs.existsSync(path.join(dir, f))), scripts.filter(f => !fs.existsSync(path.join(dir, f))));
ok("logic loads before the page script", scripts.indexOf("map.js") < scripts.indexOf("app.js") && scripts.indexOf("scene.js") < scripts.indexOf("app.js") && scripts.indexOf("../config.js") < scripts.indexOf("app.js"));
ok("the page stays out of search engines", /<meta name="robots" content="noindex, nofollow">/.test(html));
ok("the page carries no analytics tag (it shows private cards)", !/clarity/i.test(html + app));
const rpcs = [...app.matchAll(/sb\.rpc\("(\w+)"(?:,\s*\{([^}]*)\})?\)/g)].map(m => ({ name: m[1], keys: (m[2] || "").split(",").map(x => x.split(":")[0].trim()).filter(Boolean) }));
ok("the page calls the functions we expect", rpcs.map(r => r.name).sort().join() === "hq_is_owner,hq_revise,hq_swipe,hq_unswipe", rpcs.map(r => r.name));
rpcs.forEach(r => {
  const sig = S.functions[r.name]; if (!sig) return ok("function " + r.name + " exists in the migrations", false);
  const names = sig.map(p => p.name), unknown = r.keys.filter(k => !names.includes(k)), missing = sig.filter(p => !p.optional && !r.keys.includes(p.name)).map(p => p.name);
  ok(r.name + ": arguments match the SQL signature", unknown.length === 0 && missing.length === 0, { unknown, missing, sql: names });
  ok(r.name + ": the signed-in browser may run it, anonymous may not", S.exec[r.name].has("authenticated") && !S.exec[r.name].has("anon"), [...S.exec[r.name]]);
});
const froms = [...app.matchAll(/sb\.from\("(\w+)"\)\.select\("([^"]*)"/g)].map(m => ({ t: m[1], cols: m[2] }));
ok("the page reads the deck, the agents and the runs", froms.map(f => f.t).sort().join() === "agent_status,runs,today_deck", froms.map(f => f.t));
froms.forEach(f => {
  const known = S.tables[f.t] || (S.views.includes(f.t) ? [] : null), cols = f.cols === "*" ? [] : f.cols.split(",").map(x => x.trim());
  ok("select from " + f.t + " uses columns that exist", !!known && (f.cols === "*" || cols.every(c => known.includes(c))), { cols, known });
});
ok("the page writes nothing except through those functions", !/\.(insert|update|upsert|delete)\(/.test(app));
ok("sign-in is left to /hq/: this page never starts an OAuth flow", !/signInWithOAuth|signInWith/.test(app));
ok("example data only without a database client, or on localhost with ?demo=1", /!window\.supabase \|\| !window\.HQ_CONFIG \|\| \(local && wantsDemo\)/.test(app));
ok("text from the database is escaped before it reaches the page", !/innerHTML\s*=\s*[^;]*\b(c|a|r)\.(title|name|body|why|reason|last_error)\b(?![^;]*esc\()/.test(app.replace(/esc\([^)]*\)/g, "esc()")));

console.log(failed ? failed + " FAILED" : "all pass");
process.exit(failed ? 1 : 0);
