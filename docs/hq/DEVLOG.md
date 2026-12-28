# HQ dev log (append only)

See LOGS.md for the rules. One entry per session or PR.

## 2026-11-09 Planning session and issue creation  (author: Claude Code with Yitzy, refs: docs/hq/PLAN.md, D-001..D-026)

Ran a grilling session over three rounds to settle the design of the /hq dashboard. Wrote PLAN.md (25 decisions, schema sketch, four milestones). Created the labels (`area:*`, `ready`, `in-progress`, `blocked`, `needs-human-merge`, `agent:*`), four milestones, and the issue set on GitHub. Seeded these logs. Nothing built yet; no Supabase project exists yet.

Verified: labels and milestones visible with `gh label list` and the milestones API. Not verified: nothing runs.

Left for next session: the first M0 issues (schema, auth, PWA shell) are `ready`.

## 2026-11-09 Issues created  (author: Claude Code, refs: #67 to #94)

Created 28 issues: 13 in M0 Foundation, 4 in M1, 6 in M2, 5 in M3. Index in docs/hq/ISSUES.md. The logs issue (#67) is first on purpose: Yitzy asked for the decisions, dev, and findings logs to be the first deliverable, and for everything created to be recorded in them. Dependency links resolved after creation because issue numbers were unknown beforehand (see F-004). Committed PLAN.md, the four logs, LOGS.md and ISSUES.md to main.

## 2026-11-09 M0 started: Supabase project created  (author: Claude Code, refs: #67, #68, D-002)

Claimed #67 and #68. Created the Supabase project `bitzy-hq` (ref `rdtvwvylmkxpdbbnsmuu`, region us-west-1, personal org, quoted cost $0 per month) through the Supabase MCP. No schema applied yet. Paused before writing any code (PR template, devlog CI check, migration) because Yitzy wants to switch models for hand-written code. Proposed #75 (private agents repo scaffold) as its own session.

## 2026-11-09 #67 logs enforcement  (author: Claude Code on Fable 5.2, refs: #67, D-026)

Added `scripts/hq/check_logs.sh` (old log content must be an exact prefix of the new; HQ paths `hq/`, `supabase/`, `scripts/hq/`, `docs/hq/` require a DEVLOG append), `scripts/hq/test_check_logs.sh` (seven fault-injection cases in a throwaway repo), the `HQ logs` workflow that runs both on every PR to main, and a PR template with the HQ checklist. Added `merge=union` for `docs/hq/*.md` in `.gitattributes`.

Verified: self-test passes locally, all seven cases. Left: branch protection requiring this check is part of #78. The CLAUDE.md pointer was already committed with the planning docs.

## 2026-11-09 Private agents repo scaffolded  (author: Claude Code, refs: #75, D-005, D-009, D-025)

Created the private repo https://github.com/yitzybitzyspider/bitzy-hq-agents on the personal account and scaffolded it: README with the layout (hq_heartbeat/, collectors/, executors/, warden/, data/ as the gitignored Markdown store), the two workflow templates (`collector-on-box.yml` on `[self-hosted, box]`, `hosted-cron.yml` on ubuntu-latest), `docs/SECRETS.md` naming `SUPABASE_URL`, `SUPABASE_SERVICE_KEY` and `HEALTHCHECKS_PING_URL` by name only, `.env.example`, a `docs/DEVLOG.md` that points back here as the primary log, a `pyproject.toml` with an empty `hq_heartbeat` package (implementation is #73), and a pytest smoke test.

Verified: `gh repo view --json visibility` shows PRIVATE; `gh workflow list` shows both templates; `pytest` passes 3 tests. Not verified: no workflow has run, no runner labeled `box` is registered yet.

Left for next session: #73 (heartbeat implementation) and registering the box runner.

## 2026-11-09 #68 core schema applied  (author: Claude Code on Fable 5.2, refs: #68, D-002, D-003, D-004, D-017, D-024)

Wrote and applied `supabase/migrations/0001_core.sql` to `bitzy-hq`: `cards`, `actions`, `runs`, `sources`, `hq_settings`, the `hq_is_owner()` check, RLS on every table, column-level grants so the browser can only change a card's status, snooze and changed flag, and a stub `today_deck` view (security invoker). The owner email is a settings row set with the service role, so it is neither in this public repo nor changeable from the browser. Added `supabase/tests/rls_core.sql` and `docs/hq/RUNBOOKS/supabase.md`.

Verified: `rls_core.sql` returned `rls_core ok` against the live project (anon denied, a signed-in stranger sees zero rows and cannot write, the owner can swipe and file a pending action but cannot retitle a card, insert a card, forge a finished action, or change the owner). Six REST probes with only the publishable key all returned 401. Security advisor shows one notice, the intended `hq_is_owner` definer function. Tables are empty.

Left: Google sign-in is not configured (#69), so nobody can sign in yet. Scoring weights and the inputs cap are #72. The service key has not been copied into `bitzy-hq-agents` secrets; that is a manual step for Yitzy or the box wizard (#76).

## 2026-11-09 #72 scoring, inputs cap, collector upsert  (author: Claude Code on Fable 5.2, refs: #72, D-007, D-024)

Wrote and applied `supabase/migrations/0002_scoring.sql`: `hq_urgency` (overdue 3, within a day 2.5, three days 2, a week 1.5, otherwise 1), `hq_score` (bucket weight x urgency + the card's boost), default weights 5/4/3/2/1 and an inputs cap of 5 as rows in `hq_settings`, and the real `today_deck` view (alerts and plan pinned, then live score, inputs limited to the cap). Added `cards.fingerprint` and `hq_upsert_card(jsonb)`, the single write path for collectors: same fingerprint is a quiet refresh, a new fingerprint bumps `changed_at` and brings a cleared card back once with `changed = true`; snoozed cards stay snoozed. The upsert is executable by the service role only.

Verified: `supabase/tests/scoring.sql` returned `scoring ok` on the live project (pinning, order, cap of 5 keeping the urgent inputs, cap and weights read from settings, resurfacing rules, no duplicates, browser cannot call the upsert). It ran inside a rolled-back transaction.

Left: the cap is "visible at once", not "per calendar day"; see OQ-007. The test deletes cards inside its transaction, so run it only where a brief lock on `cards` is fine.

## 2026-11-09 #69 sign-in gate for /hq  (author: Claude Code on Fable 5.2, refs: #69, D-001, D-017, D-027)

Added `hq/index.html` (one Google button when signed out; checking, denied, error and a placeholder deck view that shows the count from `today_deck`), `hq/auth.js` (the decision logic as a pure `route()` plus a thin `boot()`), `hq/config.js` (project URL and publishable key), a vendored pinned `supabase-js` 2.45.4 so the page loads no third-party script, `tests/hq-auth.js`, a `Disallow: /hq/` line in robots.txt, and `docs/hq/RUNBOOKS/google-signin.md`. The page carries no Clarity tag and is noindex.

Verified: `node tests/hq-auth.js` passes 22 checks (signed out never touches the database, stranger is denied and signed out even if a late sign-out event arrives, a truthy non-boolean owner answer is denied, owner check failure shows an error and never the deck, redirect target ignores the query string). `node tests/clarity.js` still passes. Loaded http://localhost:4319/hq/ in the preview: only the sign-in section is visible, button is 52px tall, no console errors.

Not verified: a real Google sign-in. The provider is not enabled on the project yet (the authorize endpoint answers "provider is not enabled"); enabling it needs Yitzy's Google OAuth client, steps in the runbook. The 30-day session criterion rests on Supabase defaults and is unchecked until then.

## 2026-11-09 #71 swipe deck  (author: Claude Code on Fable 5.2, refs: #71, D-004, D-022, D-025, D-028)

Database: `supabase/migrations/0003_swipe.sql`, applied to `bitzy-hq`. `hq_swipe(card, dir, snooze_until, veto)` does a whole gesture in one transaction as the caller (security invoker): status change plus, when the card carries a proposed action, exactly one `actions` row with the batch veto list in its payload. A second swipe on the same card is refused, so a double tap or a retry can never file two actions. `hq_unswipe` puts back a dismissed, snoozed or done card, and refuses once an action exists.

Front end: `hq/md.js` (escape-first Markdown; links limited to http, https, mailto), `hq/deck.js` (pure logic and an optimistic controller with rollback and undo), `hq/deck-ui.js` (card stack, pointer drag with approve, dismiss and snooze stamps, three buttons, arrow keys, Enter to expand, z to undo, batch rows with per-row veto, toast, empty state with cleared count and next expected collector run, reload on return to the tab), and `hq/demo.js` (fixture cards and an in-memory API that can only switch on from a local host with `?demo=1`).

Verified: `supabase/tests/swipe.sql` returned `swipe ok` on the live project. `node tests/hq-deck.js` passes 57 checks, including 14 hostile Markdown inputs and the demo host gate. `tests/hq-auth.js`, `tests/clarity.js` and `tests/smoke.js` still pass. In the preview at 375x812 with the demo deck: drag right approved, drag up snoozed to 06:00 local next day, undo restored the card, the Dismiss and Approve buttons and the left arrow key worked, an action card showed no Undo, the batch card expanded on tap and carried the unchecked row as veto, the hostile card rendered as text with nothing executed, the empty state appeared with the cleared count, a failed write put the card back with an error toast, no console errors, no horizontal scroll, all tap targets 44px or taller.

Not verified: the deck against real signed-in data, which waits on Google sign-in (#69), and real touch on a phone (the preview drives pointer events with a mouse).

## 2026-11-09 Revise loop: send back with notes, edit in place, to-do cards, reviser agent  (author: Claude Code on Fable 5.2, refs: #101, #102, #103, D-034 to D-042)

Yitzy tried the demo deck and changed the card model: cards arrive with the work done, a card an agent could not do is a to-do with the reason, and he can send any card back with a note for an agent to rewrite. 80/20 ranking parked (#103).

Database, applied to `bitzy-hq`: `0004_revise.sql` (status `revising`, kind `todo`, append-only `revisions` table, `hq_revise`, `hq_swipe` with draft edits, `hq_unswipe` for a revising card, `hq_return_revised` and `hq_to_todo` for the service role, `hq_upsert_card` leaves a revising draft alone) and `0005_return_body.sql` (body-only returns for cards with no draft).

Deck: the draft is shown as the artifact (To, Subject, body) with context below; Edit in place; a fourth action Revise (button, down-swipe, R key) opening a notes sheet; Revised badge with the note and what changed; to-do cards with the reason and a Done button; refresh when idle so returned cards appear. Demo mode simulates the reviser. Contract for collectors in `docs/hq/CARD-CONTRACT.md`, linked from seven collector issues.

Reviser agent in `bitzy-hq-agents` (PR 1 there): one Claude call per revising card, strict JSON, returns the card or makes it a to-do.

Verified: `supabase/tests/revise.sql` returned `revise ok` on the live project and the body-only cases returned ok; `swipe.sql` behavior is covered again inside it. `node tests/hq-deck.js` passes 72 checks. Preview at 375x812 with the demo deck: Revise button and down-drag open the sheet, Send is disabled until there is text, the card leaves and returns on top marked Revised with the note, Undo pulls it back, Edit changes the draft and the approval carries only the changed field, a to-do shows its reason and a Done button, a retried to-do returns as an approvable draft, hostile strings in draft fields and notes render as text, no console errors, no horizontal scroll. Reviser: 35 pytest cases with the real Anthropic SDK pointed at a local stand-in server, covering the request shape, refusal, cut-off answers, retries, rate limits, undo during a rewrite, and a card with no note.

Not verified: a real Claude call and a real service-role write (no API key or service key exists in the agents repo yet), the database webhook that should wake the reviser (#87), and anything signed in (#69). Until the secrets and webhook exist, a card sent back in production waits in `revising`; Undo brings it back.

## 2026-11-09 #70 installable PWA with offline deck, and the setup wizard  (author: Claude Code on Fable 5.2, refs: #70, #69, #102, D-008, D-043)

PWA: `hq/manifest.webmanifest` (standalone, scope /hq/), four generated icons (red ring, white core, on black; one maskable), `hq/sw.js` (network first for same-origin files under /hq/, cache as the offline fallback, never touches other origins), `hq/offline.js` (last synced deck in localStorage, dropped after a week, wiped on sign-out and on denial), a stale banner on the deck, and the Apple home-screen meta tags. The deck controller falls back to the stored deck when a load fails and marks it stale.

Wizard: `scripts/hq/setup-wizard.sh`, built from the wizard template, walks the steps only Yitzy can do: Google OAuth client, Supabase provider and redirect URLs, a real sign-in check, then the Supabase service key and an Anthropic key typed with hidden input straight into GitHub Actions secrets on the private agents repo, then one manual reviser run. It writes nothing secret to this repo.

Verified: `node tests/hq-deck.js` passes 82 checks (offline fallback, stale mark cleared on reconnect, week-old deck dropped, corrupt or refused storage tolerated). `node tests/hq-auth.js` passes, including that every file the service worker pre-caches exists, every script the page loads is pre-cached, and the manifest's icons exist. In the preview: the service worker activated with scope /hq/, cached all 14 shell files, and with the demo's load failing the deck showed the stored cards under the offline banner with no console errors. The demo keeps its stored deck in memory, so real storage stayed empty. The wizard passes `bash -n`, and the three secret names it sets match the three the reviser workflow reads. https://bitzyspider.com/hq/ answers 200 with the sign-in page.

Not verified: Add to Home Screen on a real iPhone or Android phone, a Lighthouse run, and the wizard end to end (it opens browsers and waits for a person, so it was traced, not run).

## 2026-11-09 Code-first test layers and CI  (author: Claude Code on Fable 5.2, refs: D-044, F-011, F-012)

Yitzy asked for tests that default to what code can check, leaving visual inspection to him. Added: `tests/hq-ui.js` (the real deck UI driven in a fake DOM, `tests/lib/fakedom.js`), `tests/hq-wiring.js` with `tests/lib/schema.js` (page, migrations, card contract and agents repo checked against each other by reading the sources), `scripts/hq/test-db.sh` with `supabase/tests/bootstrap.sql` (empty Postgres, all migrations, all SQL suites, privilege audits), `scripts/hq/test.sh` (one command, one verdict), the `HQ tests` workflow (code job and clean-database job on every pull request), and `docs/hq/TESTING.md` (what each layer proves, how to add to it, and the list left for eyes).

Verified: `scripts/hq/test.sh` passes locally, 5 suites and 226 checks. Mutation checks: five deliberate breaks of `deck-ui.js` and six of the wiring were each caught, then restored. The clean-database job cannot run on this Mac (no Postgres or Docker); its result is whatever CI reports on this pull request.

Not covered by code, by design: looks, feel, real devices, real accounts, live services. Listed in TESTING.md.

## 2026-11-09 Clean-database job result and live fingerprint match  (author: Claude Code on Fable 5.2, refs: F-012)

The `HQ tests` workflow ran on the tests pull request. Clean database: all five migrations applied to an empty Postgres 17, `rls_core`, `scoring`, `swipe` and `revise` passed, no rows left behind, every table has row security, anon holds nothing, agent-only functions closed to the browser. Code job: 5 suites pass (the agents cross-check is skipped in CI because that private repo is not checked out there; it runs locally).

Compared the md5 of every function body from the clean build with the live `bitzy-hq` project: all ten match (`hq_is_owner`, `hq_return_revised`, `hq_revise`, `hq_score`, `hq_swipe`, `hq_to_todo`, `hq_touch`, `hq_unswipe`, `hq_upsert_card`, `hq_urgency`). The hand-applied migrations are the committed files.

## 2026-11-09 Reviser agent merged  (author: Claude Code on Fable 5.2, refs: #102)

Yitzy approved and the reviser pull request in `bitzy-hq-agents` was merged with its pytest check green. The `reviser` workflow is now on the default branch: it runs on `hq-revise` dispatch, by hand, and every six hours, and exits quietly until the three secrets exist. Issue #102 stays open until a live rewrite is seen after the setup wizard and the webhook (#87).

## 2026-11-09 #87 wake trigger (database side)  (author: Claude Code on Fable 5.2, refs: #87, #102, D-023, D-045)

Added `supabase/migrations/0006_wake.sql`: a `wakes` log table, `hq_wake(event)`, and triggers on `revisions` (owner notes only) and `actions` (pending only) that send a GitHub `repository_dispatch` to the agents repo through pg_net, with the token read from Supabase Vault. A wake can never fail a swipe: missing extension, missing token and network errors are recorded in `wakes` and swallowed. Bursts inside 20 seconds are one wake. Added `supabase/tests/wake.sql`, which stands in for pg_net and the vault, and extended the wiring suite (wake functions callable by no role, the event name matches the reviser workflow, the token is never logged).

Working agreement from Yitzy, same day: stop asking for go-aheads; build, merge on green, and bring him in only for visual checks and for secrets only he holds.

## 2026-11-09 #87 applied live, wizard stage added  (author: Claude Code on Fable 5.2, refs: #87, D-045)

Applied `0006_wake.sql` to `bitzy-hq`. Clean-database CI on the pull request: all five SQL suites pass including `wake` (no pg_net, no token, a correct dispatch, debounce, network down, visibility). Live check inside a rolled-back transaction: pg_net 0.20.4 and the vault are present, a note and a pending action each recorded `no_token` and sent nothing, and the browser role cannot call `hq_wake`. The three wake function fingerprints on the live project match the clean build.

Added a wake stage to `scripts/hq/setup-wizard.sh` (create a one-repo token, the script tests it against GitHub and expects 204, then Yitzy stores it in Vault) and `docs/hq/RUNBOOKS/wake.md`.

Not verified: a real dispatch from the live database, which needs the token in Vault. #87 stays open for that and for the executor workflow that will listen for `hq-action`.

## 2026-11-09 #74 warden as a scheduled database function  (author: Claude Code on Fable 5.2, refs: #74, D-015, D-047, OQ-009)

Added `supabase/migrations/0007_warden.sql`: `hq_warden()` runs eight deterministic checks (stale source, registered but never reported, last run failed, run never finished, three runs with zero cards, a card flood, approved actions not carried out, cards stuck in revising, wake signals failing) and writes each finding as a pinned alert card. A dismissed alert stays quiet for the day and returns the next day if still true; an alert whose problem went away expires; one that recurs the same day comes back. Thresholds are a settings row. It is scheduled on pg_cron every 30 minutes and records its own runs. Added `supabase/tests/warden.sql` with a fixed clock.

The check for stalled in-progress issues is not here: it needs the GitHub API and belongs to the daily reasoning pass (#93).

## 2026-11-09 Warden applied live, then fixed forward  (author: Claude Code on Fable 5.2, refs: #74, #87, F-013)

Applied `0007_warden.sql` to `bitzy-hq`; `hq_warden()` ran and found nothing, and its fingerprint matches the clean build. The post-apply check showed no job in `cron.job`: the pg_cron guard used `to_regproc`, which is null for overloaded names. Added `0008_guards.sql`: `hq_has_function` (catalog lookup), `hq_wake` re-created to use it, and `hq_schedule_warden()` so scheduling is a function that can be tested and re-run. The wake and warden suites now include overloaded stand-ins, and the wiring suite rejects `to_regproc` in any live function.

## 2026-11-09 Guards fix applied live; warden scheduled  (author: Claude Code on Fable 5.2, refs: #74, F-013)

Applied `0008_guards.sql` to `bitzy-hq`. Verified on the live project: `cron.job` holds `hq-warden` on `*/30 * * * *`, active; the guard now sees both pg_net and pg_cron; the warden has one run on record with zero findings; `hq_wake`, `hq_has_function` and `hq_schedule_warden` fingerprints match the clean build. CI: `wake` and `warden` suites pass with overloaded stand-ins.

Not verified: a scheduled (not hand-run) warden tick. The first one lands at the next half hour and will show as a second `warden` row in `runs`.

## 2026-11-09 #73 heartbeat library  (author: Claude Code on Fable 5.2, refs: #73, #74, D-015, D-025)

In `bitzy-hq-agents`: `hq_heartbeat.run(source, expected_interval, runs_on)` and the shared `Supabase` client. A job wrapped in it registers its source, opens a `runs` row before doing any work, closes it with the card count or the error, moves `last_ok_at` only on success, pings Healthchecks.io when a URL is set, and skips itself when the source is disabled in the database. These are exactly the rows the warden reads. The reviser now runs inside it. `r.upsert_card` is the one write path for cards; `r.save_md` keeps raw pulls as Markdown inside the data folder.

Verified: 47 pytest cases in the agents repo, including that the run row exists before work starts, a job's own error is never replaced by a bookkeeping failure, a success that cannot be recorded turns the job red, Ctrl-C is recorded, and a hostile file name cannot escape the data folder. The site's wiring suite now reads the shared client and checks every column it writes and every agent function it calls against the migrations.

Not verified: a real run against the live project (no service key in the agents repo yet).

## 2026-11-09 #77 hq command line and #78 protocol  (author: Claude Code on Fable 5.2, refs: #77, #78, D-012, D-016, D-046)

In `bitzy-hq-agents`: the `hq` command (`add`, `list`, `approve`, `dismiss`, `export-md`) on the shared Supabase client, and the `hq-add` Claude skill that wraps `hq add`, linked into `~/.claude/skills`. Filing the same words twice updates one card (the key is a slug plus a short hash of the text). Due dates accept today, tomorrow, +Nd and ISO forms, and anything else is refused, not guessed.

Here: `docs/hq/PROTOCOL.md` (claim, build, test, log, merge on green; when to bring Yitzy in; hard rules), an HQ issue template with a "For Yitzy's eyes" section, and a wizard step that writes the two Supabase values to the agents repo's gitignored `.env` so the command works on this Mac. The wiring suite now reads `cli/hq.py`: every function it calls, column it selects, bucket it offers and kind it files is checked against the migrations.

Not done from #78's original list, on purpose: branch protection and a reviewer-agent workflow. D-046 replaced the human-merge rule with "merge on green", and requiring checks on main would block the direct pushes other sessions make to the public site. CI on every pull request is the gate.

Verified: 71 pytest cases in the agents repo (24 for the command line); `scripts/hq/test.sh` passes with 248 checks. Not verified: the command against the live project, which needs the service key from the wizard.

## 2026-11-09 Warden's first scheduled tick confirmed  (author: Claude Code on Fable 5.2, refs: #74, D-047)

At 23:30:00 UTC pg_cron ran `hq-warden` on its own: `cron.job_run_details` shows `succeeded`, and `runs` has a second `warden` row (host `database`, zero findings) after the hand-run one at 23:11. The supervisor is live and independent of the box, GitHub and any secret. Appended a status snapshot to `ISSUES.md`: 11 issues done, 1 in progress, 5 blocked, 14 ready.

What is left before real cards flow is on Yitzy's side and is one script: `scripts/hq/setup-wizard.sh` (Google sign-in, service key, Anthropic key, wake token). After it, the collectors in M1 can be built and verified against the live project.

## 2026-11-09 Blocked issues routed to Grok, Instinct and Muse  (author: Claude Code, refs: D-048, OQ-001, #69, #76, #84, #87, #89, #91)

Surfaced why each blocked issue is blocked and who can clear it. Yitzy confirmed the three agents' capabilities, recorded as D-048, closing OQ-001. Created labels `agent:grok` and `agent:instinct`, relabeled #84 and #89 to Grok (#84 moved to in-progress), added Instinct to #69, #76 and #87, and left a routing comment on each plus #91 for Muse. #94 and #103 stay blocked by design (dependency chain, and parked by D-038).

Verified: labels and comments visible on GitHub. Not verified: no agent has picked anything up yet.

Left: Yitzy runs the setup wizard; Grok's #84 unblocks #85 and #86; Instinct's #76 unblocks the executor listener in #87.

## 2026-11-09 Beeper live; #113 Beeper chat dump CLI filed  (author: Claude Code, refs: #113, #84, #85, D-025)

Yitzy reports Beeper Desktop is set up and working. Filed #113: a read-only CLI in bitzy-hq-agents that every 30 minutes pulls every message from an allowlisted set of Haas chats through the Beeper Desktop API and writes append-only, deduped Markdown per chat plus an index, into data/ and a copy into the Obsidian vault. It is the raw input for the #85 collector and feeds findings back to #84; comments left on both. Host (Mac via launchd-runner, or the box) is left for a decision entry when the work starts. Added #113 to ISSUES.md.

## 2026-11-09 #113 beeper_dump built; live run waits on a token decision  (author: Claude Code, refs: #113, D-049, F-014, bitzy-hq-agents PR 4)

Built `collectors.beeper_dump` in bitzy-hq-agents (PR 4 there): a client that can only GET, the allowlist `chats.md` seeded from Beeper Desktop with 45 Haas groups ticked and 23 likely ones listed but off, append-only Markdown per chat with a heading per day, dedupe by sort key and message id, `INDEX.md`, a mirror folder for the vault, a read-scope login, a launchd template for the Mac and a workflow for the box with its cron commented out.

Yitzy said mid-build that this is being built on the Mac and will move to the other computer later, and to keep code, decisions, findings and dev logs stored. So: no machine paths in code, every machine-specific value is a setting, and because chat ids belong to one Beeper installation (F-014) the allowlist and the saved position also match by network plus exact title. The move itself is written up in `RUNBOOKS/beeper-dump.md`. D-049 records the shape and the host.

Verified: 18 new tests, 87 passing in the agents repo, covering dedupe across runs, overlapping pages, day headings in local time, same-title chats, one broken chat not stopping the rest, every request being a GET, refusal of a writing token, and a simulated move to another computer. The API shape was read from the spec Beeper serves locally.

Not verified: no live run. Yitzy approved the login, Beeper granted `read write` on a `read` request, and the tool refused to save the token. So nothing has been dumped, nothing is scheduled, and the Ops Registry row is not written yet. Real message text has not been seen by the renderer, so rich-text formatting may need a pass after the first run.

Left: Yitzy decides the write-scope question (runbook), then first live run, launchd load, Registry row, and a check of the vault copy. This PR also carries the two earlier log PRs (D-048 routing, #113 index) merged together so the logs do not conflict.

## 2026-11-09 #113 beeper_dump live on the Mac; #115 agents view filed  (author: Claude Code on Fable 5.2, refs: #113, #115, D-050, F-015, bitzy-hq-agents PR 4)

Yitzy accepted the write-capable Beeper token (D-050) and approved the login. A three-day trial run into a scratch folder showed message text arrives as HTML, so the renderer gained a rich-text to Markdown pass and system notices (joins, leaves) stopped being attributed to a person (F-015). Then the full first run: 13,129 messages across all 45 ticked chats in about two minutes, written to `data/beeper/` and mirrored to the vault at `Sync/HQ/Beeper/` (46 notes, state file not mirrored).

Scheduled: `com.yitzy.hq-beeper-dump` loaded in launchd, every 30 minutes, through launchd-runner. Row added to the vault's `Ops/Registry.md` and a title in `~/Sites/ops-dashboard/refresh.py`.

Verified: a second run by hand added 0 messages and the Markdown line count was identical before and after (21,470). The launchd-started run exited 0 with an empty error log and wrote to the vault. 89 tests pass in the agents repo, CI green on PR 4. No HTML tags, entities or raw mention links remain in the trial output.

Not verified: the run is not recorded in HQ `runs` and the warden cannot see it, because Supabase settings are not on the Mac yet (setup wizard). So #113 stays open on that one criterion. The move to the other computer is tested only in simulation. Token renewal in 30 days has not happened yet.

Also filed #115 from Yitzy's request during this session: an Agents view on /hq showing every collector, worker, executor and auditor with live state, plus what waits on him. Not started.

## 2026-11-10 #115 Agents view  (author: Claude Code on Fable 5.2, refs: #115, D-051, D-015, D-047)

What changed. Migration `0009_agents.sql`: `kind` and `title` on `sources` (backfilled; defaulted from the name by a trigger when an agent does not say), the function `hq_agent_status(now)` and the view `agent_status` with the seven derived states, and `runs` and `sources` added to the Realtime publication where one exists. Page: an Agents view on /hq (`hq/agents.js` for logic, `hq/agents-ui.js` for rendering) reached from a new Agents button on the deck bar, whose dot is red when an agent needs a look and pulses when one is running. The view shows warden alerts on top, four "waiting on you" counts with the first five items, then every agent under Collectors, Workers, Executors and Auditors, with planned agents greyed and linked to their issues. Sign out moved to the foot of this view. Demo mode (`/hq/?demo=1` on localhost) has sample agents of every kind and a fake run that starts and finishes every 7 seconds; `&nolive=1` shows the polling fallback. Version label 0.2.0 at the foot of the view; service worker cache is now `hq-shell-v2`. In `bitzy-hq-agents`: `hq agent-ping`, and `kind` and `title` on `hq_heartbeat.run` (beeper and the reviser send theirs). `PROTOCOL.md` tells outside agents to ping.

Verified. `scripts/hq/test.sh` passes with 6 suites and 333 checks, including the new `tests/hq-agents.js` (67 checks: wording, grouping, counts, the controller dropping a stale answer, the real UI on the real markup, the live path, the polling fallback, failure and empty states, demo data). The wiring suite gained checks that the page's kinds, states and columns are exactly the database's, that planned agents point at indexed issues, and that agent-ping writes only columns that exist. Eleven deliberate breaks were each caught: done actions counted as pending, to-dos dropped, a stale answer kept, a failed refresh blanking the rows, a title written as HTML, no debounce, polling ignoring Realtime, a renamed state, kind and column in the SQL, a hook removed from the page. In the agents repo, 115 pytest cases pass (26 new) and four breaks of the ping were caught. In a browser at phone width in demo mode: the view renders, a run starting and finishing changes the row without a reload, hostile text shows as text, the Deck button returns to the deck, no console errors.

Not verified here. The SQL suite `supabase/tests/agents.sql` (each state from seeded runs with a fixed clock, thresholds read from settings, anon and stranger see nothing, the browser cannot write) runs only in CI: this Mac has no Postgres. Realtime against the live project, the look on a real phone, and the view with a real signed-in session (sign-in is still blocked on #69) are untested. While this pull request was being built, the wiring suite turned out to read the agents repo from a stale local branch named `cli` before `HEAD`; it now reads `HEAD` first.

## 2026-11-10 #90 resume applier, first half  (author: Claude Code on Fable 5.2, refs: #90, #94, D-013, D-019, D-052, D-053, F-016)

What changed. In `bitzy-hq-agents` (pull request 7 there): a new `applier` package. `python -m applier prepare --url <posting>` fetches the posting (Ashby, Greenhouse and Lever public APIs, then the page's own job data, then page text; GET only), loads the Resume System folder, drafts bullets and a cover note, runs the fact guard (D-053), renders the one-page Word file with a renderer that no longer depends on the folder it is started from, runs the Resume System's own `validate.py`, trims bullets until the page estimate fits, and files one card inside `hq_heartbeat` as the worker `applier` (D-052). Three drafters: the `claude` command line with tools off, the approved bullet pool with no model, and a draft file written by a Claude Code session from `python -m applier brief`. Without Supabase settings the card is saved next to the resume and `python -m applier push` sends it later. Here: this entry, D-052, D-053, F-016 and `RUNBOOKS/applier.md`.

What was broken before. Nothing on the Mac could produce a resume: the `docx` package was not installed, the one-page renderer looked for the profile in the wrong folder and wrote to a folder that did not exist, and there was no command at all, only instructions for a chat to follow (F-016).

Verified. 32 new pytest cases in the agents repo (147 in the suite) against a made-up person; the guard's number check and the card's missing action type were each broken on purpose and caught. One real public posting (a product manager MBA internship) was run end to end on the Mac: the Word file was written, `validate.py` passed with one bullet trimmed, and on the live project the card is `new` with kind `approve`, a draft and no action type, and `sources` has `applier` as kind `worker` with one finished run of one card.

Not verified, not done. The `claude` drafter with a working login (its login on the Mac had expired; only the fallback and a stand-in were exercised). Page fit is an arithmetic estimate, not a render: the card tells Yitzy to open the file before submitting. No PDF. No title overrides. A note on the deck rewrites the card text through the reviser but does not rebuild the Word file. Still open on #90: the `job_pipeline` view, stage changes after `drafted`, and the collectors that find openings.

## 2026-11-10 #90 applier merged and running from main  (author: Claude Code on Fable 5.2, refs: #90, #118, D-046, bitzy-hq-agents PR 7)

Yitzy said to merge without asking (D-046 stands for this work too). Merged bitzy-hq-agents pull request 7 and #118 here, both squash, both green. The main agents checkout on the Mac was fast-forwarded, the Word renderer package installed there (`npm install --prefix applier`), and verified from it: 147 pytest cases pass, a dry run of a real posting with the pool drafter wrote its files with no card, and `python -m applier push` reports nothing waiting. The session's worktrees and branches were removed. The applier has a row in the vault's Ops Registry.

Still true from the earlier entry: the `claude` drafter has not run with a working login, page fit is an estimate, and the rest of #90 (pipeline view, stages after `drafted`, the collectors that find openings) is not built. #90 stays open and `ready` for that half.

## 2026-11-10 #88 CMG Bears scout reading again, on request through regular Chrome, cards in HQ  (author: Claude Code on Fable 5.2, refs: #88, D-054, F-017, D-014, D-019, bitzy-hq-agents PR 6)

What broke. The scout's 12twenty session expired on 2026-09-26 and every later sign-in attempt died on Cloudflare. Today that was pinned down: no browser driven by a script gets through, signed in or not (F-017). Yitzy pointed at his own Chrome with the Claude extension, and a read there, at his request, worked.

What changed. In the scout folder (not in git): `cmg snippet events|postings` prints a read-only script that takes the list the page already holds in memory, keeps what the filter config asks for and logs one checksummed line per item; `cmg ingest` checks and files those lines with the same schema guard, calendar check and state as the old scan, or takes `--needs-login`; every item gets a `last_seen` stamp; the Playwright commands refuse to start unless asked by name; the overnight check only notifies; no machine paths, and the lock and notifications no longer assume a Mac. In `bitzy-hq-agents` (PR 6): `collectors/cmg` with `begin` (GO or STOP plus the page scripts), `finish` (files the lines, writes cards, wraps it in `hq_heartbeat.run("cmg", ..., kind="collector", title="CMG Bears scout")`), `refresh` and `cards`; cards per the contract (an event still open for sign-up is a to-do with `raw.todo_reason`, a posting is an fyi in inputs, an expired sign-in is the to-do `cmg:login`, long dashes in employer titles are stripped, items the portal stopped listing make no card); the on-request procedure in `collectors/cmg/TASK.md`. Here: runbooks `RUNBOOKS/cmg.md` and `RUNBOOKS/cmg-relogin.md`.

What was built and taken out again. First a launchd schedule through launchd-runner around the Playwright scan: loaded for an hour, retired when Playwright turned out to be blocked. Then a scheduled Claude task driving Yitzy's Chrome four times a day, with a random skip and wait: drafted, its creation refused by the permission classifier, and on reflection the refusal was right (D-054), so the scheduled mode, the waits and the skips were removed from the code and a test now asserts they are gone. Two single page loads with a Playwright-driven regular Chrome were also made early on to see where the check bites; that line of work is closed.

Verified. Live on the Mac at 11:00 PT, by this session at Yitzy's request: both pages opened in regular Chrome, the scripts read 50 events and 60 postings, 3 events and 22 postings were kept and filed, and one posting line was dropped by its checksum (the backslash case, since fixed). `collectors.cmg refresh` wrote 25 cards to the live project: `sources` has `cmg` as collector "CMG Bears scout" on mac, a `runs` row finished with `cards_upserted` 25 and no error, `agent_status` says ok and on demand, and the three events show as to-do cards in community with their reason. Tests: 151 pass in the agents repo (36 for the bridge) and 26 in the scout, where the real page script is run by node against a stand-in page and its output fed to `ingest`, including the real September fixtures giving the same result as the old scan. Deliberate breaks, each caught: in the bridge, a scout command outside the two allowed, a failure swallowed, an empty events page accepted, stale items carded; in the scout, checksum ignored, schema guard off, sign-in flag not cleared, quotes not swapped.

Not done, and why. There is no schedule, by decision (D-054), so two things the task asked for are not met: "runs on a schedule" and the launchd and ops-dashboard registration (the Registry row now says scans are on request). #88's "runs on the box 4x daily" is not met either. Not verified: a scan requested in a fresh session following `TASK.md`; the backslash fix on a live page (proven in the node test only); the sign-in card on a phone; anything on the box.

Open in the scout's own findings: the events list shows only its first 50 entries and the script never pages (about five weeks ahead today). The scout folder is still not under version control.

## 2026-11-10 Router and ticket skills  (author: Claude Code on Opus 5.5, refs: D-055)

What changed. Issue template gains Touches, Must not touch, Settled choices and Edge cases. PROTOCOL describes the router. New `queued` label. The `router` and `ticket` skills are in bitzy-hq-agents under `skills/`.

Verified. Log and test suite as CI runs them. The first real run through the router is recorded in its own issue's entry.

Not verified at the time of this entry: a full run of a worker session from start to finish.

## 2026-11-10 #123 hq board  (author: Claude Code on Opus 5.5, worker session under the router, refs: #123, D-055, bitzy-hq-agents PR for hq/123-board)

What changed. `hq board` in `bitzy-hq-agents` prints which open issues labeled `queued` can start and which are waiting and on what; `--all` adds `ready`. `depends_on` and `board_lines` in `cli/hq.py` are pure and take the list `gh issue list` returns. The command skips the Supabase check in `main`, so it runs with no keys. The other subcommands are unchanged.

Choices the issue left open. Lines come out in issue number order. A "Depends on" section only counts when it is a real heading, so one quoted in a code block is ignored. An issue with both `blocked` and open dependencies says `(blocked)`.

Verified. `pytest -q` in the agents repo: 210 passed, 3 skipped. Each acceptance criterion and edge case has a case in `tests/test_cli.py`, and two run the real command in a separate process with no keys in the environment, one with a stand-in `gh` and one with no `gh` on PATH. The tests caught a real bug during the build: a number repeated on one line was listed twice. Three deliberate breaks each failed the suite and were restored: comments not stripped, open dependencies dropped, the Supabase check put back. Live against the real issue list with no keys set: `hq board` printed `board: nothing queued` because no issue is labeled `queued` yet, and `--all` listed the `ready` issues, with #83 waiting on #82 and #92 on #87 and #81, all three confirmed open with `gh issue view`.

Not verified. A live `run` or `wait` line for an issue actually labeled `queued`: none existed, so the `queued` path is proven only against test data.

Worth knowing. Every `#number` inside the section counts, including in prose. #113's section reads "#73 (done). Informs #84 and #85.", so it would wait on #84 and #85 if it were ever queued. New tickets should list only real dependencies there.

## 2026-11-28 #89 Gmail triage collector  (author: Claude Code on Opus 5.5, worker session under the router, refs: #89, D-056 to D-060, F-018, bitzy-hq-agents PR #12)

What changed. New `collectors/gmail_triage/` in bitzy-hq-agents: `auth` (installed-app OAuth asking only `gmail.readonly`, token written owner-only, any wider scope refused at sign-in and before every run), a Gmail wrapper with only `list_threads` and `get_thread`, a Haiku sorter, an Opus 5.5 reply drafter, cards per the card contract with key `gmail:<threadId>`, a heartbeat-wrapped `run` as agent `gmail-triage`, `run.sh` and a launchd template for 08:00, 13:00 and 19:00. README setup section and an Ops Registry row (built, not loaded). `pyproject.toml` gains the two Google libraries.

Verified. Locally in the worktree: `tests/test_gmail_triage.py` 28 passed, then the full suite 238 passed, 3 skipped (run twice, same result). Every edge case in the issue has a test with fixture threads and fake Gmail, models and store; the fake store copies `hq_upsert_card`'s D-024 rule. 22 deliberate breaks, one at a time, each failed the suite and was restored, among them: a wider token scope accepted, the address guard off, the fingerprint counting Yitzy's own replies, threads fetched lazily so a Gmail 429 half-files the page, 429 not retried, a write method added to the client. The real Google path was exercised once with a fake token: it reached Google and failed loudly as `GmailError`.

Not verified. No live Gmail at all: the OAuth sign-in is Yitzy's, so no live run, no live cards, the plist is not loaded and the `haas-email-triage` disabled note is not written. CI did not run: GitHub Actions on bitzy-hq-agents still refuses to start jobs over billing, so PR #12 is open and not merged. Model prompts were never run against real email; draft quality is unknown until Yitzy reads the first cards.

## 2026-11-28 #82 Morning plan card  (author: Claude Code on Opus 5.5, worker session under the router, refs: #82, D-061, D-062, F-019, bitzy-hq-agents branch hq/82-morning-plan)

What changed. New `planner/` in bitzy-hq-agents: `calendar` (installed-app OAuth asking only `calendar.readonly`, owner-only token, wider scopes refused before any network call), `context` (reads `today_deck`, yesterday's cleared cards and the existing plan card), `prompt` (system prompt from `prompt.md`, strict schema, answer check, Markdown render), `llm` (reuses gmail_triage's Anthropic wrapper with `claude-opus-5-5` at medium effort), `run` (heartbeat-wrapped as agent `planner`, one card write at the end), `run.sh` and a 06:30 launchd plist template. One `plan:<YYYY-MM-DD>` card per local day; a refusal or two malformed answers file a to-do under the same key. README section and an Obsidian `Ops/Registry.md` row added.

Verified. Locally in the worktree with the issue's command: `tests/test_planner.py` 26 passed, then the full suite 264 passed, 3 skipped. Every test case and edge case in the issue has a test with a fake store that copies `hq_upsert_card`'s in-place rule, a fake calendar and a fake model; extra cases cover a malformed-then-good answer, more than three outcomes, plan cards never feeding the plan, declined and cancelled events, query shapes, and the plist and `run.sh` (no machine paths). 17 deliberate breaks, one per listed test, each failed its test and was restored; two first attempts survived and led to a stronger test and a stronger break (F-019).

Not verified. No live run: the Calendar sign-in is Yitzy's, the plist is not loaded, and the prompt has never seen the real deck, so whether the three outcomes are the right ones is unknown until the first 06:30 card. `today_deck` and the cleared-cards query were checked only for their request shape, not against live Supabase. CI did not run: GitHub Actions is billing-blocked, so the PRs are open and not merged. `scripts/hq/test.sh` ends `HQ TESTS FAIL` on this branch and on main alike: the only failure is the dash check, tripped by a literal em dash already merged in F-018 (#125); log rules forbid editing it, so it needs Yitzy's call. `check_logs.sh` passes.

## 2026-11-28 #83 Phone notifications  (author: Claude Code on Opus 5.5, worker session under the router, refs: #83, D-064, D-065, F-020)

What changed. Migration `0010_push.sql`: `push_subscriptions` (owner RLS on select, insert and delete, no update), `push_log` (card key, channel, status, short detail, no content columns), `hq_push()` which calls the edge function through pg_net with a 5 second timeout and logs every attempt, the `cards_push` insert trigger for plan cards and warden alerts, and `hq_push_config()` for the function. New edge function `supabase/functions/hq-push/` (`push.ts` logic with injected dependencies, `index.ts` wiring to PostgREST with the service role): web push with VAPID to every subscription, a 404 or 410 deletes the row, ntfy when nothing was delivered. New `hq/push.js` and a "Turn on notifications" button in the Agents view foot; `hq/sw.js` gained push and notificationclick handlers (shell cache v3); `hq/config.js` carries the VAPID public key. New suites `supabase/tests/push.sql`, `supabase/functions/hq-push/test.ts`, `tests/hq-push.js`, wired into `scripts/hq/test.sh` and `scripts/hq/test-db.sh`.

Verified. On a local Postgres 17 built from nothing by `scripts/hq/test-db.sh`: every suite passes including `push`, no rows left, every table under RLS, anon holds nothing, the push functions are closed to the browser. `deno test supabase/functions/hq-push`: 5 passed, and the web push test decrypts each payload with the phone's keys and verifies the VAPID signature. `node tests/hq-push.js`: 17 checks. Every named test case was broken on purpose and seen to fail (a mutated migration per SQL case, a mutated `push.ts` per Deno case, mutated `push.js` and `sw.js` for the client cases); the update case first survived its break and was tightened (F-020).

Not verified. Nothing touched the live project: the migration is not applied, the function is not deployed and no Vault or function secret is set; those are Yitzy's commands in the pull request. No real push service or ntfy server was called, and no iPhone has shown a notification. pg_net and Vault were stand-ins. CI did not run (GitHub Actions billing). The wiring suite still fails on the dash in F-018, which is on main already (F-020).

## 2026-11-28 #83 Push outcome correction  (author: Claude Code on Opus 5.5, worker session under the router, refs: #83, D-066)

What changed. `0010_push.sql` (not yet applied anywhere, so edited in the same pull request): the trigger logs `queued` instead of `sent`, the daily guard counts `queued`, and a new view `push_stuck` shows queued calls with no outcome after 5 minutes. `supabase/tests/push.sql` gained `function_timeout_visible`.

Verified. The new case failed before the migration change, then passed. Three deliberate breaks each failed it: dropping the outcome check, dropping `security_invoker` (a stranger could read the view), and a trigger that says `sent`. `scripts/hq/test.sh` with a clean database: every suite passes except the dash check on F-018 that main already fails.

Not verified. Same as the entry above: nothing applied live, no real push service.

## 2026-11-28 #83 Dash check exempts quotes in logs  (author: Claude Code on Opus 5.5, worker session under the router, refs: #83, D-067, F-020)

What changed. `tests/hq-wiring.js`: the dash check strips double-quoted spans (straight or curly) before testing the three append-only logs only, with three new cases. Verified: the quoted-dash case failed before the change and passed after; the outside-quotes and non-log cases stay strict; `scripts/hq/test.sh` ends `HQ TESTS PASS` with no database. Not verified: nothing beyond the suite.

## 2026-11-28 #128 Stacks home grid  (author: Claude Code on Opus 5.5, worker session under the router, refs: #128, D-068, F-021)

What changed. HQ now opens on a grid of ten stack tiles (All, Today's plan, Alerts, Email, To do, Startup, Hackathon, Community, Input, Other), each with its count and the age of its oldest card; empty tiles are grey and cannot be tapped. Tapping one opens the existing swipe deck filtered to that stack under a bar with a back arrow, the stack name and its count; the open stack is kept in `#stack=<id>`. `hq/deck.js` gained `STACKS`, `stackOf`, `isStack`, `ageLabel` (moved from the UI, same format as the card "Created" line), `stackSummary`, and `Deck.setStack`/`visible`; `top()` now returns the open stack's first card, and swipe and revise remove the card by identity instead of the head of the list. `hq/deck-ui.js` renders the grid, the open bar and "Stack clear"; `hq/index.html` has the markup and tile styles; version 0.3.0.

Verified. `node tests/hq-deck.js` and `node tests/hq-ui.js` pass with every test case and edge case in the issue named as written. A mutation script made 16 deliberate breaks across `stackOf` precedence, the bucket fallback, the NaN guard, swipe by identity, the unknown stack fallback, greyed tiles, the double tap guard, the stack filter, back, hash parsing, opening from the hash, "Stack clear", "Nothing waiting", keys on the grid and the grid redraw; each failed at least one test and was restored. The double tap break first survived (F-021). `scripts/hq/test.sh` result is in the pull request.

Not verified. No real browser or iPhone: the tile look on the Home Screen app is for Yitzy's eyes. The phone back button was checked only through a fake `hashchange`, not a real history stack. Push taps still open `/hq/` on the grid (D-068).

## 2026-11-28 #129 Per-stack command box  (author: Claude Code on Opus 5.5, worker session under the router, refs: #129, D-069, F-022)

What changed. Migration `0011_commands.sql`: `actions.card_id` nullable for type `command` only, a shape check on command payloads, a partial index on pending commands. New SQL suite `supabase/tests/commands.sql` in `test-db.sh`. `hq/deck.js`: `stackOf` rule 0 (`raw.stack` wins), `commandCheck`, `commandCounter`, `commandPayload`, `commandRow`, `Deck.command` with one in-flight guard, `canCommand`, `pendingCommands`, pending commands read on load. `hq/deck-ui.js` and `hq/index.html`: the box at the bottom of an open stack (not grid, not All), pending commands with a "working" chip, an error line that keeps the text, a counter past 800. `CARD-CONTRACT.md` rule 6. Version 0.4.0.

Verified. `scripts/hq/test.sh` against a local Postgres 17 clean database: `HQ TESTS PASS: 8 suites, 397 checks`, clean database 13 checks including `commands`. Every named case in the issue is in the suites. Deliberate breaks, each restored: 7 in the deck and UI (one in-flight guard, rule 0, length check, clearing text on failure, empty check, wrong stack in payload, pending read on load), each failed its case; 3 in the migration (keeping `not null`, a 100000 limit, granting insert to anon), each failed the database suite. The first payload check had a NULL hole the suite caught (F-022).

Not verified. Not applied to the live project yet (router applies after merge). No real iPhone keyboard: typing in the stack on the Home Screen app is for Yitzy's eyes. The executor that answers commands is the separate bitzy-hq-agents pull request.

## 2026-11-28 #129 Stack command executor  (author: Claude Code on Opus 5.5, worker session under the router, refs: #129, D-070, F-023)

What changed. bitzy-hq-agents gained `executors/command/`: it claims pending `command` rows (and stale claims after 15 minutes), reads the referenced cards and skips deleted ones, asks Opus 5.5 at high effort for steps from the fixed list (archive in HQ, Gmail draft, collector rerun, answer, refuse), files one result card `command:<id>` with `raw.stack`, the stack's bucket when it is a bucket stack, and `raw.usage`, then marks the row done or failed. A launchd template runs it every 2 minutes.

Verified. `.venv/bin/python -m pytest` in the agents repo: 286 passed, 3 skipped, including every case named in the issue. 13 deliberate breaks (archive outside the list, drafts on foreign threads, the scope to-do, unknown collector names, swallowing a timeout, deleted ids, cost, bucket, refusal text, dashes, the conditional claim, stale claims, archiving non-open cards) each failed a test. The real Gmail draft path was built and called once with a fake token and reached Google (`RefreshError`), so the library wiring is real.

Not verified. No live run against production: there is no compose token yet (Yitzy runs `python -m executors.command auth`), the launchd job is not installed, and no real command has gone through Opus. Agents CI is blocked by billing; pytest ran locally.

## 2026-11-28 #79 Nightly Obsidian export  (author: Claude Code on Opus 5.5, worker session, refs: #79, D-071, F-024)

What changed. bitzy-hq-agents PR 15: new `exporter/` writes `<vault>/HQ/<date>.md` (decisions taken, warden findings, all cards touched that local day) and refreshes `<vault>/HQ/Logs/` with the four logs from public main, inside `hq_heartbeat.run` as `obsidian-export`. Plist `com.yitzy.hq-export` loaded on the Mac at 23:30 through launchd-runner; `HQ_VAULT_DIR` added to the Mac's `.env`; row added to the Ops Registry. Issue #79 body completed with Touches, Settled choices, test cases.

Verified. `pytest -q` locally: 302 passed, 3 skipped, 16 new cases. Two deliberate breaks each failed a test (the second only after F-024's fix). Live: `--date yesterday` twice against the real vault, second run `0 written, 5 unchanged`, diff empty. `launchctl kickstart` of the loaded job: exit 0, `HQ/2026-11-28.md` written.

Not verified. A real 23:30 firing (first one tonight). Agents Actions CI (blocked by billing). How the note reads in Obsidian is for Yitzy's eyes.

## 2026-11-28 #81 Birthdays collector  (author: Claude Code on Opus 5.5, worker session under the router, refs: #81, D-072, F-025)

What changed. Finished the #81 ticket (Touches, Settled choices, Acceptance criteria, Edge cases, named Test cases, Logs, Models) with pre-approved worker picks (D-072). bitzy-hq-agents gained `collectors/birthdays/` (merged as bitzy-hq-agents#16): People API read-only plus the `CAL_PERSONAL` iCal feed, deduped by person, one birthday card per person in the next 7 days with a template draft for the later Beeper executor, and one batch card per day proposing Contacts birthdays the calendar knows. A launchd template runs it daily at 07:00.

Verified. `.venv/bin/python -m pytest tests -q` in the agents repo: 328 passed, 3 skipped, including 26 new cases in `tests/test_birthdays.py`. Two deliberate breaks (window `<` to `<=`, matching ambiguous calendar names) each failed their case and were restored. A test holds the People client to `connections` only, so no Contacts write exists.

Not verified. No live run: no Contacts token yet (Yitzy runs `.venv/bin/python -m collectors.birthdays auth`) and `CAL_PERSONAL` is not in the agents `.env`. The real feed was not parsed, so real summary formats are covered only by fixtures. The launchd job is not installed. Agents CI is blocked by billing; pytest ran locally.

## 2026-11-28 Warden reasoning pass  (author: Claude Code on Opus 5.5, worker session, refs: #93, D-073, F-026)

What changed. Finished the #93 ticket (Touches, Must not touch, Settled choices, Acceptance criteria, Edge cases, named Test cases, Test command, Logs, Models) with pre-approved worker picks (D-073). bitzy-hq-agents gained `warden/` (`python -m warden run [--dry-run] [--fixture f]`): it reads open warden alert cards, FINDINGS.md and open issues, asks Opus 5.5 at medium effort through a strict schema, and files at most three `Warden repair:` issues per local day labeled `ready`, `agent:claude-code`, `area:warden`, each with Acceptance criteria, Test command, the alert keys with card ids, a deck link and a marker line. It appends a summary to its own `<HQ_DATA_DIR>/warden_reasoning/DEVLOG.md` and registers as agent `warden-reasoning` (auditor). A launchd template runs it daily at 07:00.

Verified. In the agents repo `pytest -q`: 346 passed, 3 skipped, including 18 cases in `tests/test_warden_reasoning.py`. Deliberate breaks (gh allowlist off, daily cap off, worker-session filter off) failed their cases and were restored. `python -m warden run --dry-run --fixture tests/fixtures/warden/inputs.json` prints two would-file issues and creates nothing. A live read with a stubbed model reached Supabase and GitHub: 2 open warden alerts, 16 open issues, FINDINGS read, 0 filed today.

Not verified. No live model call and no live filing: there is no `ANTHROPIC_API_KEY` in the agents `.env` on the Mac, so the scheduled run will fail at the model until one is added. The "one live run reviewed by Yitzy" is his. The launchd job is not installed. Agents CI is blocked by billing; pytest ran locally.

## 2026-11-28 #90 Job pipeline  (author: Claude Code on Opus 5.5, worker session under the router, refs: #90, D-074, F-027)

What changed. Ticket finished first (Touches, Settled choices, named test cases) with worker picks pre-approved by Yitzy. Migration `0012_job_pipeline.sql`: `hq_job_stage_rank`, `hq_set_job_stage` (forward only, closed from any, history in `raw.stage_history`), trigger `cards_keep_job_stage` so a re-file cannot move a stage back, view `job_pipeline` over every staged card in any status. New SQL suite `supabase/tests/jobs.sql` in `test-db.sh`. bitzy-hq-agents: `hq jobs` (pipeline by stage) and `hq job-stage <key> <stage>`, CMG posting cards now carry `raw.stage = 'found'`, `tests/test_jobs.py` and one CMG case.

Verified. Clean database suite on a local Postgres 17: every suite passes including `jobs`, no rows left, anon holds nothing. Deliberate breaks, each restored: dropping the backward check, disabling the trigger, leaving the view readable by anon, hiding done cards from the view; each failed the database suite. Agents repo `pytest`: 337 passed; breaks to the CMG stage, the refusal exit code, the stage choice list and the deadline line each failed their case.

Not verified. Not applied to the live project: the router applies the migration after merge. No deck control for applied yet (follow-up). No Handshake or LinkedIn collector (deferred, D-074). Version 0.4.1.

## 2026-11-28 haas-sync Supabase sink  (author: Claude Code on Opus 5.5, worker session, refs: #80, D-075, F-028)

What changed. Finished the #80 ticket (Touches, Must not touch, Settled choices, Acceptance criteria, Edge cases, named Test cases, Test command, Logs, Models) with pre-approved worker picks (D-075). bitzy-hq-agents gained `collectors/haas_sync` (PR 19): `push` files open `canvas:`/`manual:` Task Board lines as cards, `migrate-manual` is the one-off move (dry run unless `--apply`). `~/Sites/haas-sync/sync.py` (not a git repo; backup `sync.py.bak-2026-11-28`) gained `run_sink()` after the board write in `sync` and `add`, and `.env` has `HQ_AGENTS_DIR`. Obsidian Registry haas-sync row says it writes two sinks.

Verified. `pytest -q` in the agents repo: 369 passed, 3 skipped, including 17 cases in `tests/test_haas_sync_sink.py`. Deliberate breaks (owned keys filed, column in the fingerprint, Done filed, stale cutoff off) failed 7 cases, then restored. Live: `migrate-manual --apply` twice filed 0 cards both times (F-028), report in `data/haas-sync/`; `sync.py sync` printed "sink: 16 cards upserted", runs row 1142 has cards_upserted 16 and no error, 16 cards with bucket inputs, kind do, status new. With `SUPABASE_URL` pointed at a closed port, sync.py printed "sink FAILED: URLError", exited 0, and the board's shasum was identical before and after.

Not verified. A launchd-started run (the hook ran from a shell, not under launchd-runner). How the 16 Canvas cards look on the deck. Agents CI is blocked by billing; pytest was run locally and the PR merged without CI per Yitzy's standing ruling.

## 2026-11-28 Facebook birthdays via Muse  (author: Claude Code on Opus 5.5, worker session, refs: #91, D-076)

What changed. Settled #91's open choices (D-076, issue comment). bitzy-hq-agents gained (PR 20) `collectors/fb_birthdays`: `ingest` saves Muse's Markdown table as a raw pull, parses name, birthday and relationship, matches against Google Contacts with the #81 reader, and files one `kind=batch` card `fb-enrich:<date>` with per-row veto. `TASK.md` is Muse's read-only procedure. No Contacts writes.

Verified. `pytest` in the agents repo: 400 passed, 3 skipped, including 31 cases in `tests/test_fb_birthdays.py` (fixture table to exact batch card, raw pull saved before parse, conflicts never overwritten, ambiguous and unmatched names, date formats and Feb 29, Markdown stripped, row cap, duplicate names, reordered input keeps the fingerprint, People client still read-only, failed parse writes no card and fails the run). Deliberate break (propose a birthday even when Contacts has one) failed 4 cases, then restored. CLI `ingest --dry-run` exits 1 with the "no Contacts token" message.

Not verified. The live run: no Muse run against Facebook has happened, and the Contacts token from #81 is not on this Mac yet (`python -m collectors.birthdays auth` is still Yitzy's one step), so no real card was filed. How the batch card looks on the deck. Agents CI is blocked by billing; pytest was run locally and the PR merged without CI per Yitzy's standing ruling.

## 2026-11-28 23:10  Field view  (author: Claude Code on Fable 5.2, scoping session with Yitzy, refs: D-077, F-030)

What changed. New page `hq/field/` (index.html, field.css, map.js, scene.js, app.js, demo.js, 24 images, about 1.1 MB): the field, the table and one page per agent, over the same data and the same write calls as the deck (D-077). `scene.js` draws one moving ink figure per agent, drifting mist, needles on a breeze, a builders' frame and the card stacks on the table. `map.js` holds the pure mapping from rows to scene and cards. The deck footer links to the field view and the field links back. Version 0.5.0. New suite `tests/hq-field.js` (52 checks) wired into `scripts/hq/test.sh`. Design record in `docs/hq/FIELD-DESIGN.md`.

Verified. `scripts/hq/test.sh`: 9 suites, 449 checks, all pass. Deliberate breaks, each restored: a wrong argument name on `hq_revise` failed the signature check; mapping `failed` to working failed three checks. In a local browser with `?demo=1`, at desktop and phone width: the scene animates with no console errors, a card opens, Send removes it and moves to the next, Undo brings it back, an agent page shows its runs.

Not verified. Nothing against the live database: no signed-in session was available to the build, so the real deck, real agents, a real approve and the realtime channel are unexercised. Yitzy's first signed-in visit is that test. Swipe by dragging was not exercised by hand. Safari and iOS were not opened. The clean-database suite did not run locally (no PGHOST); CI runs it.

## 2026-11-29 12:20  Ink HQ on live data  (author: Claude Code on Opus 5.5, worker session, refs: #140, D-078, F-031, F-032, F-033)

What changed. New page `hq/ink/` (index.html, app.js, map.js, store.js, demo.js, 43 images, 7.4 MB in all): the prototype's field, table and album page, now on `today_deck`, `agent_status` and `runs`. The drawing code is the prototype's, unchanged; placement moved to `map.js` with a new overflow grid (F-033). `map.js` holds personas, states, decks, card faces, sentences, run dots, the set-aside time, the next card and the refresh merge; `store.js` holds every database call, the `/hq/` gate, the boot path and a one-decision-at-a-time guard. Decisions wait for the database: the card leaves only after the call succeeds, `P0003` closes the sheet with "That card was already handled" and opens the next card, a refresh keeps the open card where it lies. Card text reaches the page only as text. New suite `tests/hq-ink.js` (117 checks) wired into `scripts/hq/test.sh` as "ink view". Choices the issue left open are D-078.

Verified. `scripts/hq/test.sh`: 10 suites, 566 checks, HQ TESTS PASS (clean database skipped locally, no PGHOST). `node tests/clarity.js`: 45 checks pass. Deliberate breaks: 32 mutations of map.js, store.js and app.js, run one at a time by a script that restores each file; all 50 listed checks (every row of the persona, state and card face tables included) were seen failing at least once, and every mutation failed at least one check. Two mutations first passed and exposed holes in the suite, now closed (F-032). In headless Chrome on localhost with `?demo=1`, driven over the DevTools protocol with no console errors: the field, the table, an open card with a draft, a batch card (no Approve, "Choose rows on the deck" link), two album pages; approve with a double click removed one card and opened the next; an empty note showed "Write a note first" and made no call; send back and set aside removed the card; a failed write kept the card open with "Not saved: Failed to fetch. Try again." and the retry went through; a `P0003` showed the handled line and opened the next card; a refresh kept the open card in place; a card decided elsewhere closed with the handled line and the next card opened; 40 agents and 60 cards drew with no figure on the table and hostile titles shown as text.

Not verified. Nothing against the live database: no signed-in session was available, so the real deck and agents, a real approve, send back and set aside, the Realtime channel and the redirect against real Supabase auth were exercised only through a fake client. Yitzy's first signed-in visit is that test. Safari, iOS and phone widths were not opened. The clean-database suite runs in CI only.

## 2026-11-29 12:45  Ink HQ chain test  (author: Claude Code on Opus 5.5, worker session, refs: #141, D-078, D-079, F-034)

What changed. New suite `tests/hq-ink-chain.js` ("ink chain" in `scripts/hq/test.sh`): one scenario from signed out to a clear table, through a fake Supabase client (cards, agents and runs in memory, following the real `hq_swipe` and `hq_revise` rules, a channel that can push a change) and a fake clock that also runs the page's timers. Faults injected along the way: signed out, signed in but not the owner, network down on the first load, a dropped deck read, an approve that fails once on the network, a card handled on another device (`P0003`), a Realtime change while a card is open, an agent turning failed. Every step asserts what the page would show and the exact calls made. Fix found by the test (F-034): `hq/ink/store.js` `boot` takes a `retry` and `hq/ink/app.js` passes one, so a failed first load tries again on the next poll. Choices the issue left open are D-079.

Verified. `scripts/hq/test.sh`: 11 suites, 587 checks, HQ TESTS PASS ("ink chain" 21 checks; clean database skipped locally, no PGHOST). Deliberate breaks: 20 mutations of `store.js`, `map.js` and `app.js`, run one at a time by a script that restored each file and counted a missing "all pass" line as a failure (F-032); every mutation failed at least one check and each of the 12 named chain cases was seen failing (2 to 8 times each). Removing the new retry, which is the code as #140 left it, fails chain 02. The ink page's own copy of the sign-in gate (an independent check of #140 noted it repeats `hq/auth.js` instead of reusing it) now runs beside `hq/auth.js` on the same four session states (signed out, not the owner, the owner, owner check fails) and must agree with it, so the copy cannot drift unnoticed.

Not verified. The chain runs a DOM-free model of `app.js`; the model is pinned to the page's code by pattern checks, not by running the page, so drawing, animation timing and clicks are not exercised here (#140's headless Chrome run covered those with sample data). Nothing ran against the live database or real Supabase auth. The retry was not seen in a browser.

## 2026-11-29 14:10  Ink HQ chain test drives the page's own flow  (author: Claude Code on Opus 5.5, worker session, refs: #141 reopened, PR #143, D-080, F-035, F-036)

What changed. The router reopened #141: the chain test from PR #143 drove a copy of the page's flow written in the test, which settled choice 2 ruled out. New `hq/ink/flow.js` holds that flow for real (D-080, replacing D-079 (1)): state, apply and refresh around the open card, decide with the failed-write and handled-elsewhere paths, what opens next, ready, and boot with the retry. `hq/ink/app.js` now builds one flow, passes it drawing hooks, timers and the clock, and keeps only drawing, animation and event wiring; `index.html` loads `flow.js` after `store.js`. `tests/hq-ink-chain.js` drives `flow.js` with a recorder for the drawing; the `Page()` copy and the pattern checks on `app.js` are removed. Each chain step is guarded, so a throw fails that step's named case and the chain finishes. One new chain check: the page is told to draw a decision in order (busy, leave while the card is still on the table, left, settle, then the next card shown). In `tests/hq-ink.js`, three checks that matched the moved code in `app.js` now match it in `flow.js`, the script list has eight files, and the no-DOM check covers `flow.js` (no DOM, timers or real clock). No change to what the page draws, how it moves or what it writes.

Verified. `scripts/hq/test.sh`: HQ TESTS PASS, 11 suites, 587 checks ("ink chain" 21: the pattern check on app.js went, the draw-order check came; "ink view" 117; clean database skipped locally, no PGHOST). Deliberate breaks of the real files (22 in all, one at a time, each file restored, every run finished with its final line), with the chain cases that printed FAIL: flow no retry after a failed first load: 02 to 12 (later steps reported as FAIL, no crash); store `failed()` without the retry: 02 to 12, same; store sample data after a failed load: 02 to 12; gate skips the session check: 01, 12; gate takes any answer as the owner: 01, 02, 03, 06, 10, 12; flow treats a failed write as saved: 04 to 12; flow handled-elsewhere path not taken: 07; handled elsewhere opens nothing next: 07; next card not opened after a decision: 04 to 12; no refresh after a decision: 04; refresh merges without the open card: 06; no Realtime: 02, 06, 12; no minute poll: 10; card taken off before its exit is drawn: 04 (missed at first, F-036); late agent rests: 03; failed agent rests: 10; next card never in another deck: 05 to 12; set aside on the UTC day: 08, 12; P0003 not recognised: 07; batch approve allowed: 08; note not trimmed: 05, 12; approve sends up: 04 to 12. Each of the 12 cases was seen failing (2 to 12 times). In the browser pane on localhost with `?demo=1` (the real page, `app.js` on `flow.js`): the table drew 11 face-up cards in four decks, a card opened with its sheet, approve removed it and opened the next, an empty send-back note showed "Write a note first" with no change, send back with a note and set aside each removed the card and opened the next, an album page drew its seal, plate, first line and five run dots, the field drew 18 figures; no console errors.

Not verified. Nothing against the live database or real Supabase auth. The browser check used sample data, so P0003, a failed write and a failed first load were exercised only through the chain test. Safari, iOS and phone widths were not opened.

## 2026-11-29 14:32  Ink HQ table: deck names fit the gap, sample note moved to the margin  (author: Claude Code on Fable 5.2, fast lane in the router session, refs: #140)

What changed. On the ink table a long deck name ("Community", "Hackathon") ran into the next deck, and the sample-data note sat behind the fourth deck. `hq/ink/app.js` gains `fitNames()`: after each table layout the four deck names share one size, shrunk so the widest stops 12px short of the next deck or the paper's edge (floor 11px, then an ellipsis). `hq/ink/index.html`: on the table the sample note runs down the right margin and hides while a card is open. Nothing else moved; no change to data, flow or writes.

Verified. `scripts/hq/test.sh`: HQ TESTS PASS, 11 suites, 587 checks (clean database skipped locally, no PGHOST). Headless Chrome on localhost with `?demo=1&still&view=table`: before, "Community" overlapped deck four; after, all four names read 13.2px with a clear gap, and the note sits in the right margin clear of cards and names. The field view's note is unchanged.

Not verified. Real signed-in data, Safari, iOS and phone widths. No new test: the fit is layout, checked by eye in the screenshots.

## 2026-11-29 14:50  Ink HQ table: decks with cards on the left, empty decks on the right  (author: Claude Code on Fable 5.2, fast lane in the router session, refs: #140, D-081)

What changed. New pure `M.tableOrder(decks)` in `hq/ink/map.js` gives each deck its column: decks with cards first in their usual order, empty decks after. `hq/ink/app.js` works it out once in `buildTable()` and places decks, cards and names by it (`colOf`); the deal still runs left to right. A deck with no cards shows its name and "clear" inside its empty outline (`.dname.in` in `index.html`). No change to data, flow, what opens next or what is written.

Verified. `scripts/hq/test.sh`: HQ TESTS PASS, 11 suites, 595 checks (8 new "table order" checks in `tests/hq-ink.js`; clean database skipped locally, no PGHOST). Deliberate break: `tableOrder` putting empty decks first failed 4 of the new checks by name; restored, all pass. Headless Chrome on localhost in sample mode: with every deck holding cards the table is unchanged; with a scratch copy whose sample data had Startup and Community empty, Hackathon and Inputs took the two left columns with their cards under them and the two empty decks sat right with their names inside the outlines.

Not verified. Real signed-in data. A deck emptying or refilling during a visit was not watched in a browser (by D-081 (2) it stays put until the table is reopened). Safari, iOS and phone widths.

## 2026-12-28 09:00  Unified calendar feed: every calendar plus card due dates, do-not-miss marked  (author: Claude Code on Opus 5.5, worker session, refs: #150, bitzy-hq-agents PR (calendar), D-082, D-083, D-084, F-037, F-038, F-039)

What changed. bitzy-hq-agents gains `collectors/calendar/` (`feeds.py` reads the `CAL_` lines and card rows, `merge.py` expands and folds, `urgent.py` holds the rules dict, `render.py` writes JSON and Markdown, `__main__.py`, `run.sh`) and one subcommand, `hq calendar [--days N] [--urgent]`. `pyproject.toml` adds `icalendar` and `recurring-ical-events`; `.env.example` and the README gain a calendar section. Here: `docs/hq/RUNBOOKS/calendar.md`. `HQ_CALENDARS_ENV` was added to the Mac checkout's `.env`. Read only: one GET per feed, one GET on cards. Nothing writes to any calendar or to the database.

Verified. `pytest tests/test_calendar.py`: 15 passed (the 14 listed cases plus same-title-at-different-times and empty-address). Full `pytest`: 415 passed, 3 skipped. Deliberate break: making `merge.same` ignore the all-day and first-word rule failed `test_all_day_and_timed_duplicate_become_one` by name; restored, all pass. Live `hq calendar` on the Mac, 2026-12-28 08:50: exit 0, 11 entries (10 events, 1 card), 7 marked do not miss, among them McKinsey Interviews (Jan 5), the three Bain rounds and Bain arrival (Jan 7), and the Jan 3 and Jan 8 flights; the McKinsey day shows once; `upcoming.json`, `upcoming.md` and the printout were searched for the feed host, `basic.ics` and the private token pattern, 0 matches each.

Not verified. The Berkeley feed: its line in `calendars.env` is empty (F-037), so the live run read two feeds, not three, and printed "Berkeley feed did not load (no address in the calendars file)." The live window held 14 raw occurrences (12 Personal, 2 Prospect) and none was busy, cancelled or declined, so those three drops are proven by fixtures only. The owner rule found an owner on both live feeds (on Personal the top attendee is on 788 of 791 events with attendees). Whether the marks are the right ones is Yitzy's call (#150 "For Yitzy's eyes"). Not scheduled, no page.

## 2026-12-28 08:50  Past-due Inputs cards leave the deck  (author: Claude Code on Opus 5.5, worker session, refs: #147, D-085, D-086, F-040, F-041)

What changed. New migration `supabase/migrations/0013_past_due.sql`: a `past_due` row in `hq_settings` (`{"at_deadline_key_prefixes": ["cmg:posting:"], "grace_hours": 48}`); `hq_past_due_config()`, the setting checked (null when missing or malformed); `hq_past_due(card, at)`, the one predicate both layers use; `today_deck` replaced so a card that qualifies is left out before the Inputs rank is computed, with a new last column `overdue`; `hq_expire_past_due(at)`, which sets those cards to `expired` and returns the count, or raises a notice and returns 0 when the setting is missing or malformed; `hq_schedule_past_due()`, which puts it on pg_cron as `hq-past-due` every 30 minutes and returns `no_pg_cron` where there is no cron. New suite `supabase/tests/past_due.sql` with all 17 cases from the issue, every failure message starting with its case name; `scripts/hq/test-db.sh` runs it, adds the two new closed functions to the agent-only check, and checks the notice. No change to `hq/`, `hq_urgency`, `hq_score`, `bucket_weights`, `inputs_cap`, `hq_warden` or migrations 0001 to 0012.

Verified. `scripts/hq/test.sh`: HQ TESTS PASS, 11 suites, 595 checks (clean database skipped locally, no PGHOST). The clean-database job was also run locally against a fresh Homebrew Postgres 17 cluster: every migration applied (0013 printed `hq-past-due: no_pg_cron`), all 11 SQL suites passed including `past_due`, and the five checks after them passed (no rows left, row security on, anon holds nothing, agent-only functions closed to the browser, missing setting raises the notice). Deliberate break: 20 breaks, each on a fresh database and each restored, one per case plus the notice, the setting being read and the `overdue` flag; every one failed by the case it targets. Breaking D-024 in `0004_revise.sql` (a same-fingerprint refresh reviving an expired card) also failed the `scoring` and `warden` suites. An independent reviewer read the migration against the issue.

Not verified. The live project: the migration is not applied (heavy lane, a person merges, PROTOCOL step 8). Not checked there: that it applies, that the `hq-past-due` cron job is scheduled and runs, that function fingerprints match CI's, and that no Inputs card on `today_deck` is more than 48 hours past due. For Yitzy's eyes after the live apply: open /hq, Inputs shows five cards and none is past its deadline. The UI does not show `overdue` yet (a later issue).

## 2026-12-28 09:00  Past-due: fixes from the independent review  (author: Claude Code on Opus 5.5, worker session, refs: #147, PR #153, D-087, F-042)

What changed. The independent reviewer found nothing blocking and four things to fix, all fixed in `0013_past_due.sql` before any live apply. (1) `grace_hours` is capped at 87600, because a huge value made the deck fail to load (F-042). (2) The predicate now gets the checked setting from its caller, read once per query rather than once per card. (3) The deck calls the predicate only for unpinned, dated Inputs cards. (4) The notice no longer spells out default values. In the suite, the malformed loop gained `1e10` and `87601`, a check that `87600` itself is accepted, and a handler that reports any error as `setting_malformed`. `test-db.sh` now checks the notice for a malformed setting as well as a missing one (D-087).

Verified. `scripts/hq/test.sh`: HQ TESTS PASS, 11 suites, 595 checks. Clean database run locally on fresh Postgres 17: all suites pass, plus six checks after them (the new one is the malformed notice). The whole deliberate-break sweep was run again against the new code, 22 breaks in all, including removing the cap and calling the predicate for every bucket; each failed by its case name and each was restored. Deck timing on that local database as the owner, 2,000 live cards: about 79 ms before 0013, 325 ms with the first version, 132 ms now. The first push's CI run was green, and its function fingerprints matched the local build.

Not verified. Same as the entry above: nothing is applied to the live project. Points from the review for the live apply: confirm `pg_get_viewdef('today_deck')` and the live `cards` columns match a clean build before applying (the `create or replace view` fails if they differ), then confirm `select * from cron.job where jobname = 'hq-past-due'` and compare function fingerprints with CI's.

## 2026-12-28 12:00  Message to-dos  (author: Claude Code on Opus 5.5, worker session, refs: #148, D-088, D-089, F-043, F-044, F-045)

What changed. bitzy-hq-agents gained `collectors/beeper_todos/` (`run.py`, `select.py`, `classify.py`, `cards.py`, `state.py`, `run.sh`, `__main__.py`, `com.yitzy.hq-beeper-todos.plist.template`): every 30 minutes, new posts in the ticked chats of `chats.md` and new messages in unmuted one-to-one chats in Beeper's primary inbox (Slack, WhatsApp, iMessage) become to-do cards, `source=beeper-todos`, `bucket=inputs`, no `proposed_action`: asks keyed `chat:ask:<hash>`, waiting-on-you chats keyed `chat:<network>:<chat id>` with a suggested reply in the body. Haiku sorts, Opus writes the reply; both through `gmail_triage/llm.py`. Reads go through the `beeper_dump` client and token; the client gained one GET (`search_chats`). Choices the issue left open are D-089. The heartbeat records agent `beeper-todos`, collector, "Message to-dos", 30 minutes, Mac. `tests/test_exporter.py` fixed with one line (F-043). README section and `docs/SECRETS.md` names. Here: runbook `RUNBOOKS/beeper-todos.md` with a "moving to the other computer" section, the planned agent in `hq/agents.js` renamed from `beeper-replies` to `beeper-todos`, two new setup-wizard stages (Anthropic key into the agents `.env`, Beeper login). Outside the repos: a Registry row in the vault's `Sync/Ops/Registry.md` marked "Built 2026-12-28, not yet loaded", and a META entry `com.yitzy.hq-beeper-todos` in `~/Sites/ops-dashboard/refresh.py` (it compiles).

Verified. `pytest tests/test_beeper_todos.py`: 45 passed. `pytest` in the agents repo: 445 passed, 3 skipped. Beeper and Claude are real local HTTP stand-ins: the real Beeper client and the real Anthropic SDK talk to them over a socket, fed from `tests/fixtures/beeper_todos/` (10 chats, 27 messages); Supabase is the in-memory store with the D-024 rule. All 29 test cases the issue lists are in the suite, plus 16 more (exact cards from the fixture, a second run with no new messages files nothing and makes no model call, a reply message or a reaction message from Yitzy, an archived ticked chat, Beeper timing out, a write-scope token, a refusal, a reply model that fails then declines, three bad answers filing a to-do, 401 after a good run leaving positions, reruns reading only newer messages, a cross-post in a later run, key and verdict parsing, no machine paths in the schedule files, the command line without Supabase). Every request the stand-in Beeper saw in the GET test was a GET, and the stand-in answers anything else with 405 and logs it. Deliberate breaks: 38 mutations, one at a time, each restored, then 8 more after closing four holes the first run found (F-044); every one of the 29 listed cases was seen failing at least once, and every mutation in the second run failed at least one case. The exporter fix: with a stand-in `.env` that sets `HQ_VAULT_DIR`, the old test fails with the `register_source` error and the new one passes; nothing was written to the stand-in vault. `scripts/hq/test.sh`: HQ TESTS PASS, 11 suites, 595 checks (clean database skipped locally, no PGHOST); the wiring suite first failed because #148 was not in `docs/hq/ISSUES.md`, now indexed. `plutil -lint` passes on the plist template.

Not verified. The live run on the Mac: the Beeper token is refused (401) until Yitzy logs in again, and `ANTHROPIC_API_KEY` is not in the agents `.env`, so no real chat was read, no real card filed, and `today_deck` and `agent_status` were not checked for `beeper-todos`. The launchd job was not loaded. Real Beeper field values (network names, how Slack reactions and Slackbot appear, `isNetworkBot`) come from Beeper's published spec at `localhost:23373/v1/spec`, read without a token, not from real messages. The new wizard stages were not run. How the cards read on the deck, and whether "anything with an action" is too noisy, are Yitzy's to judge after the first live run.

## 2026-12-28 09:10  Past-due migration 0013 applied live  (author: Claude Code on Opus 5.5, worker session, writing down what the router session observed, refs: #147, PR #153, D-085, D-086, D-087, F-046)

What changed. Yitzy told the router "Apply it live", and the router applied `supabase/migrations/0013_past_due.sql` to the live bitzy-hq project as migration `0013_past_due`, using the file's exact text from main at 78758e4. Nothing else was changed. This worker applied nothing; everything below is as the router observed it.

Verified (by the router). Before the apply: the live `cards` columns equalled the first 19 `today_deck` columns; none of the four new functions existed; `hq_job_stage_rank`, `hq_has_function` and `hq_score` were present; there was no `past_due` setting; cron held only `hq-warden`. After the apply: cron holds `hq-past-due` every 30 minutes, active; `today_deck` ends with `live_score, pinned, inputs_rank, overdue`; the `past_due` setting row is present; `anon` can execute none of the four new functions and `authenticated` cannot execute `hq_expire_past_due`. On the deck, 0 Inputs cards are more than 48 hours past due and 0 postings are past their deadline. 18 cards qualified before the apply; they are hidden now and become `expired` on the first tick. Inputs on the deck are now 5 live cards with due dates from Dec 31 to Jan 30, email to-dos among them. Function fingerprints: 27 of 28 match CI run 52311205829 for 78758e4, all four new functions included. The one that differs, `hq_push`, predates this change (F-046).

Not verified. The first `hq-past-due` tick, and the 18 cards actually turning `expired`, had not run yet when the router looked. Yitzy has not yet looked at /hq; the check for his eyes is: Inputs shows five cards and none is past its deadline.

## 2026-12-28 14:00  Health feed: Oura into a local daily record  (author: Claude Code on Opus 5.5, worker session, refs: #151, bitzy-hq-agents PR #23, D-090, D-091, F-047, F-048, F-049)

What changed. bitzy-hq-agents gains `collectors/health/`: `oura_auth.py` (OAuth2 sign-in on a local callback with PKCE, single-use refresh that writes the new pair to `.env` owner-only before using it), `oura.py` (four read-only v2 collections, paged), `store.py` (`data/health/days.json`, one row per local date, upsert by date, fields in one tuple so #152 can add some), `render.py` (vitals line with up, down or level against the 30-day median, seven-day table with gaps), `__main__.py` (`login`, `pull`, `show`), `run.sh` and the 09:30 plist template. `hq health [--pull]` in `cli/hq.py`. `.env.example`, `docs/SECRETS.md` (names only) and a README section. Here: the runbook `RUNBOOKS/health.md` with a moving section, and an Oura stage in `scripts/hq/setup-wizard.sh` (now 11 stages) that takes the Client ID and Secret from hidden input and can run the login and a first pull. Outside the repos: a row for `com.yitzy.hq-health` in the Obsidian `Ops/Registry.md`, marked built, not yet loaded. First step was the docs check: Oura's API document says personal access tokens are no longer available, so there is no single-token path (F-047); the v2 facts come from the API document the docs page links (F-048).

Verified. `pytest tests/test_health.py`: 18 passed, against a local stand-in Oura server on 127.0.0.1 that pages five at a time, answers up to and including `end_date`, refuses unknown bearer tokens and spends each refresh token once. The eleven listed cases plus one for the login callback. Whole agents suite: 433 passed, 3 skipped. Deliberate break: with the `long_sleep` filter removed from `store.py`, `test_nap_not_counted_as_night` failed (494 minutes instead of 429, both naps counted), 1 failed and 16 passed; restored, all pass. The token case checks every printed line, captured stdout and stderr, `days.json` and the fixtures for the fake access, refresh and client secret values, before and after a refresh. `plutil -lint` passes on the plist template; `bash -n` on the wizard.

Not verified. The live pull: Yitzy has not registered the Oura application or signed in, so no real Oura answer has been seen, and whether Oura accepts the `http://localhost:8765/callback` redirect is unknown until that login (the runbook gives the 127.0.0.1 fallback). The plist is not loaded, so neither launchd at 09:30 nor the `health` run on the Agents view has happened. The wizard stage was not walked by a person. Whether these four numbers are the ones he wants is his to say after the first pull.

## 2026-12-28 16:00  Health feed: Oura's new portal, terms page  (author: Claude Code on Opus 5.5, worker session, refs: #151, PR #157, D-092, F-050)

What changed. The runbook `RUNBOOKS/health.md` and the wizard's Oura stage now send Yitzy to Oura's new developer portal and list every field its form asks for (F-050). New `terms.html` (HQ and its apps are for Yitzy's use only, no warranties on his behalf or Oura's), and an HQ health section on `privacy.html`, because the Oura application needs both links. Yitzy registered the HQ health application in his own browser with these fields filled by the worker and the agreement ticked by him (D-092).

Verified. `scripts/hq/test.sh` (result in the pull request), `bash -n` on the wizard. The application form was filled and Create Application clicked; whether Oura accepted it is his to see, because the page that follows shows the client secret and the worker did not read it.

Not verified. The sign-in, the localhost redirect, whether Oura wants `extapi:`-prefixed scope names, and the first pull.

## 2026-12-28 16:30  Health feed: every scope at sign-in  (author: Claude Code on Opus 5.5, worker session, refs: #151, bitzy-hq-agents PR #24, D-093, F-051)

What changed. bitzy-hq-agents: the Oura sign-in names no scope, so Oura asks for everything the application allows, and it goes to the authorize address the developer portal shows (D-093). Here: the runbook and the wizard say to tick every scope. Yitzy created the HQ health application; its secret was shown in a chat screenshot, so he is resetting it before use (F-051).

Verified. `pytest tests/test_health.py` 18 passed and `pytest` 478 passed, 3 skipped on the agents branch; the login case now asserts no scope is sent. `scripts/hq/test.sh` here (result in the pull request).

Not verified. Whether Oura's consent page accepts a blank scope from a portal application and grants all twelve, and the first sign-in and pull.

## 2026-12-28 18:00  Beeper feed: warn before the sign-in lapses, say what is wrong, recover where it can  (author: Claude Code on Opus 5.5, worker session, refs: #165, D-094, D-095, F-052, F-053, F-054, F-055, F-056, F-057)

What changed. bitzy-hq-agents: `login` saves `BEEPER_TOKEN_EXPIRES_AT`, points at the Beeper Desktop app (not the browser), says to pick the longest expiry, waits 15 minutes, and keeps a write-scope token when `BEEPER_ALLOW_WRITE_TOKEN=1` is in `.env`. A new `health_card.py` keeps one to-do card, `beeper:signin`: an early warning from 5 days before expiry, "has lapsed" on a 401, "Beeper Desktop is not running" after one failed start attempt, and a line for a chat that timed out three runs in a row. The first good run marks it done. The client names a 401, a closed port and a timeout as their own errors. On macOS a closed port gets one `open -ga "Beeper Desktop"` and up to 30 seconds. A timed-out chat is retried once with 90 seconds, and a slow chat alone no longer fails a run. The token checks moved inside the heartbeat (F-053). The first live run then turned up F-057, fixed in the same pull request. Here: the runbook (the card, the one step, login items, new failure lines) and the wizard's Beeper stage (approve in the app, flag written before the login, no `--allow-write-token`).

Verified. `pytest tests/test_beeper_dump.py && pytest` on the agents branch: 42 passed, then 502 passed and 3 skipped. Every listed case and both new edge cases were broken on purpose and seen to fail: 21 mutations, 21 failures, files restored after each. `scripts/hq/test.sh` here: HQ TESTS PASS, 11 suites, 595 checks (clean database skipped locally, CI runs it). Live on the Mac, the branch code with the real `.env` and data folder, recorded through the heartbeat: two runs. Both passed the real token's check and printed a normal run line, "0 new messages across 0 of 57 chats, 1 files mirrored, 1 chats failed", exit 0. The first showed F-057 ("title matches 0 chats"). The second, after the fix, retried Consortium 28 with 90 seconds, skipped it as a timeout, and counted it in `.health.json` (runs 1). The real `.env` now has `BEEPER_TOKEN_EXPIRES_AT=2027-01-27T16:57:16Z`. The token saved that morning had no expiry recorded, so this is its save time plus 30 days (D-095 point 11).

Not verified. A real 401 card, a real early warning (due from 2027-01-22) and a real start of Beeper Desktop through `open`. No card was due on the live runs, so the deck was not checked. The scheduled job still runs the main checkout's older code until that checkout is updated, so the slow-chat count moves only on runs of the new code. A real login through the new messages was not run (not allowed in this task), so the exact text of Beeper's approval dialog and whether it offers an "Expires in" choice are still unseen.

For Yitzy's eyes. Add Beeper Desktop to System Settings, General, Login Items. At the next sign-in, if Beeper's approval dialog shows an "Expires in" choice, pick the longest. Separately, the "beeper" entry in Claude Code's settings that keeps asking for authentication can never connect (F-056); it is not the HQ feed.
