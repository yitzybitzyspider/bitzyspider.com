# HQ findings and lessons learned (append only)

See LOGS.md for the rules. One entry per finding, with the rule that follows.

## 2026-11-09 Planning session  (author: Claude Code, refs: PLAN.md)

F-001 The CMG Bears scout has not run since 2026-09-26: the 12twenty session expired and re-login is blocked by Cloudflare on the Mac. Rule: login-bound scrapers need a persistent browser profile on an always-on box, and a re-login runbook, not a Mac launchd job.

F-002 The `haas-email-triage` Claude task is switched off and last wrote state on 2026-09-03. Rule: a scheduled task's "last run" field is not proof it works; the warden must check output, not schedules.

F-003 haas-sync already has the right pattern for card identity: stable keys like `canvas:<id>`, `cmg:<id>`, `manual:<slug>` on every Kanban line. Rule: HQ card keys extend this pattern rather than invent a new one.

F-004 bitzyspider.com has 66 merged PRs, so GitHub issue numbers do not start at 1. Rule: never hardcode issue numbers in docs before creation; create, then link.

F-005 Nothing anywhere reads Slack or WhatsApp today, and Ed Discussion threads are pasted by hand. Rule: treat chat sources as greenfield and put the Beeper research issue before any collector.

F-006 A naive "unresolved placeholder" check that looks for any "(" fails on ordinary prose. Rule: match the exact placeholder pattern, never a bare delimiter.

## 2026-11-09  (author: Claude Code on Fable 5.2, refs: #67)

F-007 Parallel agents all append to the end of the same DEVLOG.md, so their PRs conflict with each other at the tail. `merge=union` in `.gitattributes` resolves this for local merges, but GitHub's merge button does not honor it. Rule for now: rebase onto main right before merge. If this bites more than twice, switch to one file per entry under `docs/hq/devlog/` (needs a decision; see OQ-006).

## 2026-11-09  (author: Claude Code on Fable 5.2, refs: #69, #99, F-007)

F-008 `merge=union` on the logs is worse than a conflict: it merges silently and can place the branch's entry before main's newer entry, which breaks the append-only rule and was caught only by the CI check. Rule: no union driver. After merging main into a branch, run `scripts/hq/rebase_logs.sh <branch-tip>`, which rebuilds each log as main's file plus this branch's additions.

## 2026-11-09  (author: Claude Code on Fable 5.2, refs: #101, #102)

F-009 `bitzy-hq-agents` is private, so GitHub-hosted workflow runs spend billed minutes. A five-minute cron alone would use about four times the free monthly allowance. Rule: hosted workflows are event-driven with a sparse backstop; anything frequent runs on the box's self-hosted runner.

F-010 The first deck treated a card as a reminder plus an optional action. Yitzy's first real use showed the unit is the finished artifact and the three verbs are approve, send back with a note, dismiss. Rule: show the thing that will be sent, not a description of it, and always give a way to answer back.

F-011 A test suite with a held promise that is never released makes node exit silently with no failure line. Rule: every test run must end by printing its own "all pass" line, and the runner checks for that line, not for the absence of FAIL.

## 2026-11-09  (author: Claude Code on Fable 5.2)

F-012 Migrations were applied to the live project by pasting SQL into a tool call, so nothing proved the committed files matched what ran. Rule: the clean-database CI job builds from the files alone and prints a fingerprint of every function body; after any hand-applied migration, compare it with the live project.

## 2026-11-09  (author: Claude Code on Fable 5.2, refs: #74, #87)

F-013 `to_regproc('schema.name')` returns null when the name has more than one overload. The guard "is pg_cron here?" used it, `cron.schedule` has two overloads, and so the warden applied cleanly on the live project and was never scheduled. Nothing failed; a check after applying ("is the job in cron.job?") is what caught it. Rules: guard on the catalog (`hq_has_function`), never on `to_regproc`; the wiring suite now rejects `to_regproc` in any live function; test stand-ins for extensions carry a second overload; and after applying any migration, verify its effect on the live project, not just that it ran.

## 2026-11-09  (author: Claude Code, refs: #113, #84, D-049)

F-014 Beeper Desktop, three things that bit or will bite. (1) Its local API publishes its own spec without a token at `http://localhost:23373/v1/spec`; read that before guessing endpoints. (2) Asking for the `read` scope does not get a read-only token: the consent page forwards `read`, Yitzy approved in the app, and the token came back with `read write`. Rule: never trust the requested scope, read the granted one; `beeper_dump` checks it at login and at every run and refuses a writing token unless `BEEPER_ALLOW_WRITE_TOKEN=1` is set on purpose. Whether the in-app approval offers a read-only choice is not known yet. (3) Chat ids belong to one installation: the short numeric ids and the `!room:beeper.local` ids come from this Mac's local bridges, so an allowlist or a saved position keyed only by id breaks on another computer. Rule: keep the id for speed, fall back to network plus exact title, and refuse when a title matches more than one chat. Tokens are per machine too: log in again on the new host.

## 2026-11-09  (author: Claude Code on Fable 5.2, refs: #113, D-050)

F-015 Two more from the first live Beeper run. (1) Message text is a small subset of HTML, not plain text: `<br>`, `<a>` for links and for mentions (a `matrix.to` link whose label is the person's name), lists, bold. Fixture tests written from the spec alone missed this; the fix was a trial run into a scratch folder before the real one. Rule: for any collector, do a small live trial and read the output before the first full pull. (2) A Beeper token expires after 30 days and there is no refresh grant. Rule: the Ops Registry row and the runbook name the renewal date and the one command; a 401 is the signal.

## 2026-11-10  (author: Claude Code on Fable 5.2, refs: #90, D-052)

F-016 Three things from getting the resume applier to run on the Mac. (1) The Resume System was never a program: it is a rules document, two data files and renderers that a Claude chat drove by hand, and the copy on the Mac could not render at all (no `docx` package, renderers that only worked from one working folder, no LibreOffice). Rule: "get X running" starts with running X, not reading it. (2) The copy on the Mac is older than the one the last two real builds used: a profile under `builds/` carries corrections Yitzy made in October that the top-level `profile.js` does not, and the page calibration the last build settled on was never copied back. Rule: when two copies of a source of truth disagree, use the one the last finished build used, say so on the card, and make the choice a setting. (3) The `claude` command line cannot be assumed to be logged in: on this Mac its login had expired, and started from inside another Claude session it inherits that session's variables and fails the same way. Rule: any agent that shells out to a model strips the parent session's variables, treats "cannot authenticate" as "not reachable" and has a path that works without a model.

## 2026-11-10  (author: Claude Code on Fable 5.2, refs: #88, D-054)

F-017 Four things from getting CMG Bears read again. (1) Cloudflare stops every script-driven browser on 12twenty, not only headless ones. Measured: Playwright's "Chrome for Testing" never got past "Just a moment..." (2026-11-03); regular Chrome driven by Playwright with no window got a 403 on the first page; the same with a window reached CalNet, and after a correct sign-in was still stopped. Yitzy's everyday Chrome loaded both lists at once. Rule: when a site sits behind a bot check, do not iterate on browser flags, and do not automate around it through the person's own browser either; what is left is the person asking for a read in their own browser, or no page at all. (2) Getting data out of a page in the Chrome extension has hard limits: the JavaScript tool cuts a return value at about 1,000 characters, the console tool carries about 17 KB, a download started by the script never reached disk, a request from the page to a local server hung, and URLs with query strings come back with the query blanked. Rule: log to the console, send `?`, `=` and `&` as tokens. (3) An agent copying text from one tool result into another command is a lossy channel. A whole page as one 6 KB line failed its checksum; one line per item worked except the one line that carried a backslash escape. Rule: anything an agent must copy travels as short lines, each with its own checksum, plain ASCII, no backslashes, and the receiver drops a bad line instead of trusting it. (4) A single-page app often already holds the data the script wants: 12twenty keeps each list in its AngularJS scope, so reading it costs no request and no click. Rule: before intercepting or replaying requests, look at what the page has in memory.

## 2026-11-28  (author: Claude Code on Opus 5.5, refs: #89)

F-018 Two from building the Gmail triage collector. (1) Python source written through a shell heredoc came out with literal em dash characters where the text said `"—"`: the escape was turned into the character on the way in. The code still worked, so tests did not notice; a deliberate-break script that searched for the escaped text did. Rule: after writing source through a heredoc, check for raw U+2013 and U+2014 (`grep -n $'\xe2\x80\x94'`) and keep escapes in code. (2) A worktree's `.venv` built before `pyproject.toml` gained the Google libraries ran the whole suite green without them, because the collector imports Google only when it builds the real client. Rule: when a change adds a dependency, reinstall and import the real path once (here: `client.build` with a fake token, which reached Google and came back as a loud `GmailError`), not only the tests that use fakes.

## 2026-11-28  (author: Claude Code on Opus 5.5, refs: #82)

F-019 Two from building the morning planner. (1) Issue #82 asks for model id, token counts and cost "in the runs row", but `public.runs` has only `cards_upserted`, `error` and `host`, and the issue forbids schema changes. Usage now lives in the log line, the saved run file and the plan card's `raw.usage`. Rule: before writing an acceptance criterion that names a column, check the migration that defines it; if the column is missing, the issue either allows the migration or names another home. (2) Two of the first deliberate breaks survived: a fake Supabase that is down for every call cannot show "no partial write", because the write fails too, and escaping only one of `<` or `>` still neutralises a closing tag. Rule: a fault-injection fake must fail only the step under test (reads down, writes up), and a break must remove the whole guard, not half of it.

## 2026-11-28  (author: Claude Code on Opus 5.5, refs: #83)

F-020 Three from building phone notifications. (1) A warden alert's card is inserted once, ever: its key has no date and the warden re-raises it next day through `hq_upsert_card`, which updates. So "fire on insert" buzzes the first time a problem appears and never again for the same problem. Rule: before keying a notification on insert, check whether the writer upserts on a stable key. (2) The first break of the update case passed: the once-per-day guard hid the extra call, so a trigger that also fired on updates looked silent. Rule: when a guard can absorb a mistake, assert the attempt did not happen (the log row count), not only that nothing went out. (3) `main` already fails the wiring suite's dash check on F-018, which quotes the character it warns about, and append-only rules forbid fixing that line. Rule: a log line describes a forbidden character by name, never by example.

## 2026-11-28  (author: Claude Code on Opus 5.5, refs: #128)

F-021 The first break of the double tap guard survived: the tile handler had two guards (skip when already open, skip the hash write when it already matched), and removing either left the other doing the job, so the test could never fail. The redundant one was removed. Rule: when a break survives, look for a second guard covering the same case; keep one guard per rule so its test can fail.

## 2026-11-28  (author: Claude Code on Opus 5.5, refs: #129)

F-022 Two from the command box migration. (1) The issue asked to widen the `actions` type check, but `actions.type` never had one, and `card_id` was `not null`, which a stack-level command cannot meet. Rule: before writing "widen X", read the migration that defines X. (2) The first payload check let a row with no `stack` through: `jsonb_typeof(null)` is NULL and a NULL check passes. The suite caught it. Rule: wrap a jsonb shape check in `coalesce(..., false)`.

## 2026-11-28  (author: Claude Code on Opus 5.5, refs: #129)

F-023 Two from the command executor. (1) #129 says to claim rows "with the existing claim pattern" and to rerun "through the existing rerun path", and to let a crashed claim expire "through the existing stale-claim path". None of the three existed in either repo; `claimed_at` was written by nothing. Rule: before an issue says "existing X", grep for X and name the file; if it is missing, the issue says to build it. (2) F-018 happened again: a regex written as escapes in a heredoc landed as raw dash characters. The grep from F-018 caught it before any test ran. Rule stands: grep for raw U+2013 and U+2014 after every heredoc.

## 2026-11-28  (author: Claude Code on Opus 5.5, refs: #79)

F-024 The deliberate break on #79 showed a blind test: removing the heading escape left the suite green, because the test looked for `#` at the start of a line while bodies are quoted under `> `, and `> # x` is still a heading in Markdown. Rule: a test for "cannot inject structure" must match the structure as the renderer sees it (prefixes included), and it only counts once the break makes it fail.

## 2026-11-28  (author: Claude Code on Opus 5.5, refs: #81)

F-025 Two from the birthdays collector. (1) #81 named "the CAL_PERSONAL feed" but no HQ doc or code defined it; it lives in `~/Sites/haas-sync/calendars.env` as an iCal address. Rule: when an issue names a variable, grep the sibling projects too, and the ticket says where it lives. (2) A backslash escape typed into a quoted heredoc landed one backslash short and only showed as a SyntaxWarning. Rule: run new Python tests with `-W error::SyntaxWarning` once.

## 2026-11-28  (author: Claude Code on Opus 5.5, refs: #93)

F-026 Worker sessions that report through `hq agent-ping` (D-051) register as sources too, and the warden raises `warden:never:ticket-NN` alerts for them; on 2026-11-28 those were the only two open warden alerts. A reasoning pass fed them would file repair issues for chat sessions. Rule: the reasoning pass ignores alerts whose agent name starts with `ticket-`; anything that turns alerts into work must first ask whether the source is a real agent.

## 2026-11-28  (author: Claude Code on Opus 5.5, refs: #90)

F-027 `hq_upsert_card` replaces `cards.raw` whenever the payload carries `raw`, so any state kept in `raw` (a job stage, its history) is wiped by the next re-file from a collector or the applier. Rule: state that someone other than the filing agent changes must be protected by the database (here a trigger), or live outside `raw`; never trust a collector to copy it forward.

## 2026-11-28  (author: Claude Code on Opus 5.5, refs: #80)

F-028 The "manual card migration" in #80 had nothing to move: all 11 `manual:` cards on the Task Board were either checked, in Done, or Haas quizzes from September and October still open. Filing them as written would have put four stale quiz reminders on the deck. Rule: before migrating real data, dry run it against the live source and read the list; an item that is long past is not work to move.

## 2026-11-28  (author: Claude Code on Opus 5.5, refs: #91)

F-029 A duplicate name in an agent-written table decides which row wins, so the same data in a different order can give a different card (caught when a reordered-input fingerprint test failed). Rule: any parser of agent-written tables states its duplicate policy (here: first row wins) and tests it, and fingerprint tests use inputs without duplicates.

## 2026-11-28 23:10  (author: Claude Code on Fable 5.2, refs: D-077)

F-030 Two things bit while building the field view. (a) A Markdown link whose address contains parentheses, such as `[x](javascript:alert(1))`, left a stray `)` in the plain-text summary line because the link pattern stopped at the first closing parenthesis. The hostile-title fixture from `demo.js` caught it. Rule: any plain-text reduction of card Markdown gets the hostile fixtures run through it, not only the HTML renderer. (b) Canva's image generator returns only 200 pixel previews through its connector; the full-size image comes out by wrapping one image in a one-page design and exporting that page. Wrapping several images in one design let the layout step merge and crop them. Rule: one image per design when exporting generated art.

## 2026-11-29 12:20  (author: Claude Code on Opus 5.5, refs: #140, D-078)

F-031 Headless Chrome's one-shot `--screenshot` (with `--virtual-time-budget` or `--timeout`) gave blank or half-loaded pages for the ink view, and Python's `http.server` reset parallel asset requests so the scripts never ran. Neither said so. Rule: check a page through a driver that reports console and network errors (a small Chrome DevTools Protocol script did it), serve it with a server that takes parallel requests, and treat a blank screenshot as a harness failure until the console says otherwise.

## 2026-11-29 12:20  (author: Claude Code on Opus 5.5, refs: #140, D-078)

F-032 Breaking the ink code on purpose, one mutation at a time, caught two holes in its own new suite: the "card text never becomes HTML" check matched `innerHTML =` but not `innerHTML +=`, and a double-click test awaited a promise that never settled, so node exited quietly mid-suite instead of failing. Rule: a deliberate-break run counts a missing final "all pass" line as a failure (as F-011 does for suites), and a static HTML-injection check covers `+=`, `outerHTML` and `insertAdjacentHTML`.

## 2026-11-29 12:20  (author: Claude Code on Opus 5.5, refs: #140, D-078)

F-033 The prototype placed overflow figures by offsetting from the zone's own spots, which is fine for the 22 sample agents but put the late (stuck) zone's 40th agent inside the card table. Rule: any placement code gets a scale test per state (all late, all failed, all running, all resting, mixed), not only a mixed list.

## 2026-11-29 12:45  (author: Claude Code on Opus 5.5, refs: #141, D-079)

F-034 After a failed first load the ink page never tried again. The minute poll and the Realtime channel are set up only once a load succeeds, so a page opened with the network down stayed on "Could not load HQ" until Yitzy pressed Try again. #140's suite checked that a failed load says so and shows no sample data, but stopped there. The chain test caught it by moving the clock past the next poll. Rule: a test of a failed load keeps the clock running past the next poll and asserts the page recovers on its own, not only that it showed the error.

## 2026-11-29 14:10  (author: Claude Code on Opus 5.5, refs: #141, D-080)

F-035 The first chain test (PR #143) drove a copy of the page's flow, and the copy already differed from the page in a way no check saw: it held the open card as the number id, while the page holds the card's text key. Behavior happened to match because `map.find` compares as text, but the copy's passing said nothing about the page. Moving the flow into `flow.js` and driving that file turned the difference up at once. Rule: a test drives the file the page runs; a copy of page logic in a test is not evidence about the page, however closely it is pinned by pattern checks.

## 2026-11-29 14:10  (author: Claude Code on Opus 5.5, refs: #141, D-080)

F-036 Breaking `flow.js` so the card is taken off the table before its exit is drawn first passed the chain test: the recorder logged that the leave hook ran, not what the table held when it ran. Recording the count at that moment caught it. Rule: a recording fake records the state each hook sees when it is called, not only that the call happened and in what order.

## 2026-12-28 09:00  (author: Claude Code on Opus 5.5, refs: #150, D-082)

F-037 The Berkeley line in the haas-sync `calendars.env` is `CAL_BERKELEY=` with nothing after it; only Personal and Prospect hold an address. The issue was written as if all three did. The haas-sync agenda silently skips a line without an address, so nothing showed the gap. Rule: a configured feed with no address is reported as not loading, by name, every run (D-084 (5)), and Yitzy pastes the Berkeley secret address into that line.

## 2026-12-28 09:00  (author: Claude Code on Opus 5.5, refs: #150, D-083)

F-038 The settled 7-day word window and the acceptance criterion disagreed on the day of the build: on 2026-12-28 the interviews and the Jan 8 flight the criterion names were 8 to 11 days out, so the settled rule would not have marked them. Rule: when an issue names real dated examples, compute them against the build date before trusting a numeric threshold; the examples win and the number is recorded as changed.

## 2026-12-28 09:00  (author: Claude Code on Opus 5.5, refs: #150, D-084)

F-039 The live Personal calendar holds three Bain interview rounds on Jan 7 with the identical title at 08:30, 09:10 and 09:50, plus an all-day "Bain Interview". The settled merge rule (same title, same day) would have folded the three rounds into one line. Rule: a duplicate test for calendar entries compares start times, not only titles and days.

## 2026-12-28 08:50  (author: Claude Code on Opus 5.5, refs: #147, D-085)

F-040 On 2026-12-12 the Inputs deck showed a job posting and a survey that were due 2026-12-09 while about 18 live cards, new message and email to-dos among them, were hidden behind them. `hq_urgency` scores overdue highest, and `today_deck` keeps only `inputs_cap` (5) Inputs cards, so the cards that could no longer be acted on took every slot. Ranking by urgency alone is right in an uncapped list and wrong in a capped one. Rule: a capped list ranks by what can still be done; anything past its limit leaves the list before the cap is applied, not after.

## 2026-12-28 08:50  (author: Claude Code on Opus 5.5, refs: #147)

F-041 A test assertion written as `if public.hq_expire_past_due(t) <> 1 or (select status from public.cards ...) <> 'expired'` failed although the function had worked: the status subquery runs as part of the same statement, so it reads the rows as they were before the function's update. Rule: in a SQL suite, call the function that writes in its own statement, store its result, and check the rows in the next statement.

## 2026-12-28 09:00  (author: Claude Code on Opus 5.5, refs: #147, PR #153, D-087)

F-042 The independent review found that `{"grace_hours": 1e10}` passed the setting check (a number, not negative) and then broke the deck: adding that many hours to a date overflows the interval, so `select * from today_deck` raised an error and /hq would have loaded empty. The setting was "checked", but only for type and sign. Rule: a setting the browser can edit is bounded on both sides so that no accepted value can make a read fail; and the test for "malformed" includes values that are well formed but too large.

## 2026-12-28 12:00  (author: Claude Code on Opus 5.5, refs: #148, D-089)

F-043 `tests/test_exporter.py::test_missing_vault_dir_refuses` failed only in the main checkout on the Mac. `exporter.run.main` loads the checkout's real `.env`, which sets `HQ_VAULT_DIR`, so after the test removed the variable the real vault came back, the check passed, and the run reached the heartbeat with a fake store that lacks `register_source`. The issue guessed a missing method on the fake. Adding it would have made the test export its fake cards into the real Obsidian vault. Fixed by pointing the module's `REPO` at a temp folder in the test; with a stand-in `.env` that sets `HQ_VAULT_DIR`, the old test fails and the new one passes. Rule: a test that calls a `main()` which reads a `.env` pins where that file is read from; a test that fails on one machine only is reading that machine's settings, and the first fix to try is to make it hermetic, not to make the fake fit.

## 2026-12-28 12:00  (author: Claude Code on Opus 5.5, refs: #148, D-089)

F-044 The first deliberate-break run (38 mutations of `beeper_todos`) left four unnoticed, and all four were holes in the tests, not in the code. Three defenses have a second layer that the test also passed through: tags are stripped before the data-block tag is defused, so a raw `</chat_messages>` never reached the defuse; a chat whose activity is not newer than its position is not read at all, so ignoring the position changed nothing a test looked at; Beeper's own `type=single` filter and the code's type check each kept groups out alone. The fourth: the length test compared against `classify.MAX_CHARS`, the constant the mutation changed. Closed with an escaped closing tag, a rerun that carries new messages, a break of both type layers at once, and the limit written as a number; the reruns failed as they should. Rule: where a defense has two layers, each layer gets a case the other does not cover; a limit test asserts the number, never the constant under test.

## 2026-12-28 12:00  (author: Claude Code on Opus 5.5, refs: #148, D-089)

F-045 A cross-post with extra spaces was sorted as chatter by the stand-in model when its channel happened to be read first, because the stand-in matched rule text letter for letter; the copy in the other channel was then skipped as already sorted, so no card. Two lessons. A stand-in model must read text the way a model does (whitespace collapsed), or it reports bugs that are not there. And with verdicts kept by text hash, the first copy read decides for every copy, so a cross-post is judged once on whichever copy comes first. Rule: stand-ins normalize the way the real service does; any cache of model verdicts says in its decision which copy decides.

## 2026-12-28 09:10  (author: Claude Code on Opus 5.5, from the router's fingerprint comparison, refs: #147, PR #153)

F-046 When migration 0013 was applied live, the router compared the live function fingerprints with CI run 52311205829 (78758e4): 27 of 28 match. The one that differs is `hq_push`: live a179a0f30a83df62f78463c4009062ab, clean build 2067ad5d1c0c20ebf339c49d1eded814. 0013 does not touch `hq_push`, so it did not cause this; the cause is unexplained. The live body was probably changed outside the migrations, or a migration that defines it was applied in a different form. `hq_push` was left as it is. Rule: compare every fingerprint at every live apply, not only the new ones, and write down any old difference as its own finding rather than letting it pass as noise. Explaining or fixing this one is open work: diff the live `prosrc` with `0010_push.sql` and fix forward with a new migration if the live body is wrong.


## 2026-12-28 13:00  (author: Claude Code on Opus 5.5, worker session, refs: #151)

F-047 What Oura's own docs say about sign-in, read 2026-12-28 from https://cloud.ouraring.com/docs/authentication, /docs/error-handling and the API document https://cloud.ouraring.com/v2/static/json/openapi-1.44.json. Personal access tokens: the document says they "were deprecated in December 2025 and are no longer available for use", and every docs page labels them Deprecated. OAuth2: authorize `https://cloud.ouraring.com/oauth/authorize` (a newer universal-link `https://developer.ouraring.com/authorize` is also offered), token `https://api.ouraring.com/oauth/token`, scopes include `daily` (sleep, activity and readiness summaries), `heartrate` and `personal`. The refresh token is single use, invalidated once used. The client may send its id and secret in the form or as HTTP Basic. PKCE with S256 is recommended. `redirect_uri` must match a registered one exactly; nothing says whether an http localhost address is accepted, so the first live login is the test. Every request needs a non-empty User-Agent or may get 403. Limit: 5,000 requests in 5 minutes. The server-flow page gives no access token lifetime. Rule: a token flow that rotates single-use refresh tokens writes the new pair to disk before using it, and only one machine holds it.

F-048 Oura's v2 reference page is rendered by script, so a fetch of https://cloud.ouraring.com/v2/docs as text came back empty and a guessed older document (openapi-1.27.json) is 404. The page's HTML names the current document, openapi-1.44.json, which holds the facts: `/v2/usercollection/daily_sleep` and `/daily_readiness` (`day`, `score`), `/v2/usercollection/sleep` (`day`, `type` one of deleted, sleep, long_sleep, late_nap, rest, `total_sleep_duration` in seconds, `average_hrv`), `/v2/usercollection/daily_activity` (`day`, `steps`). All four take `start_date`, `end_date` (a date or a date-time), `next_token` and `fields`, and answer `{data, next_token}`. Whether `end_date` is inclusive is not stated. Rule: read Oura's facts from the API document the page's HTML links, not from the rendered page, and ask one day past a window when a range end is unspecified.

F-049 Writing the CLI case, I guessed last night's sleep mark as up; the code said level and was right: 433 minutes against a median of 426.5 is 1.5 percent over. Rule: work an expected mark out from the fixture's numbers before writing it into a test, never from the fixture's general shape.

## 2026-12-28 16:00  (author: Claude Code on Opus 5.5, worker session, refs: #151, PR #157)

F-050 Oura applications are no longer created at cloud.ouraring.com/oauth/applications: that page now says new applications must be made in the new developer portal, https://developer.ouraring.com/applications (it still edits older ones). The portal form requires a contact email, website, privacy policy URL, terms of service URL and at least one redirect URI, lists twelve scopes under names like `extapi:daily`, and starts with every scope ticked. Whether the authorize URL wants `daily` or `extapi:daily` is not stated; the feed sends `daily heartrate personal` as the API document names them, and the first live login is the test. Also, no Oura MCP server could be found in public (none in the API document, 404 at the obvious paths); only third-party servers exist. Rule: read the developer portal itself, not only the API docs, before writing setup steps for a service.

## 2026-12-28 16:30  (author: Claude Code on Opus 5.5, worker session, refs: #151)

F-051 Oura's developer portal shows the new Client Secret in plain text in a popup right after Create Application, and its application page offers a Reset Secret button (old secret invalid, tokens already issued keep working). A screenshot of that popup was pasted into a Claude chat, so the secret passed through a conversation and its saved transcript. Rule: a secret that reaches a chat, a log or a screenshot is reset before first use, and the setup steps say to paste it only into the wizard's hidden prompt.

## 2026-12-28 09:30  (author: Claude Code on Opus 5.5, refs: #158, D-095)

F-052 The issue's edge case "six problems on one agent" cannot happen through the warden: `never` needs `last_ok_at` to be null and `stale` needs it set, so one agent has at most five problems (failing, hung, stale, quiet and spike can all hold at once). The suite proves five through the warden and six through the card builder on its own. Rule: before writing an edge case that combines checks, read the checks' conditions and confirm they can hold together; test an unreachable shape on the pure part, and say so.

## 2026-12-28 09:30  (author: Claude Code on Opus 5.5, refs: #158)

F-053 Only `stale`, `never` and `quiet` look at `sources.enabled`. `failing`, `hung` and `spike` read `runs` alone, so an agent switched off in HQ whose last run failed, hung or spiked still gets a warden card, before 0014 and after it. #158 kept the checks exactly as they were, so this stays, and its test switches off a stale and quiet agent only. Rule: "a switched-off agent gets no card" is true for three of the six checks; whether the other three should go quiet too is open work for a later issue, not a side change.

## 2026-12-28 09:30  (author: Claude Code on Opus 5.5, refs: #158, D-064)

F-054 The push debounce is one per card key per Pacific day, and 0014 gives every agent a new key. On the first tick after the live apply, each agent with a problem gets a new `warden:agent:<name>` card, and each insert pushes once, even though the old per-check cards already pushed that day. That includes a card that starts dismissed because its problems were dismissed earlier that day (D-095 item 14): the trigger fires on every insert of a warden alert, whatever its status. After that, one push per agent card, since a card that gains a problem is an update and the trigger fires on insert only. Rule: a change to a card's key shape re-buzzes once per new key; say so before the live apply.

## 2026-12-28 09:30  (author: Claude Code on Opus 5.5, refs: #158)

F-055 Two things that made new SQL cases fail for reasons that were not the code under test. Inserting an `actions` row fires a wake, and with no pg_net the wake is logged `no_pg_net`, which the warden then reports as its own `warden:wake:no_pg_net` alert, so a case that seeds an action and counts warden cards must clear `wakes` after the insert (the old flow already did). And a SQL comparison with a missing row is null, which never raises: five new cases passed against the old warden until their checks used `is distinct from`. Rule: in a SQL suite, compare with `is distinct from` whenever the row might be missing, and run every new case against the old code before trusting a pass.

## 2026-12-28 18:00  (author: Claude Code on Opus 5.5, worker session, refs: #165, D-096, D-097)

F-056 Beeper's sign-in is not on the web page. `login` opens Beeper's authorize page in the browser, but that page only says "Continue in the app": the approval is a dialog inside the Beeper Desktop app. The old message said to approve "in the page that just opened", and the old 5 minute wait often ran out while Yitzy looked at the browser, so the re-login on 2026-12-28 took five tries. Rule: a sign-in message names the exact window where the click happens, and the timeout message repeats it.

F-057 For the 19 dark days (2026-12-09 to 12-28) HQ recorded no failed Beeper runs at all, only a late one. `beeper_dump run` asked Beeper for the token's scope before entering the heartbeat block, so the 401 ended the process before a `runs` row existed; the warden could only see that the source had gone quiet. Rule: every check that can stop a collector runs inside `hq_heartbeat.run`, so the failure and its message reach the Agents view.

F-058 A read timeout in the Beeper client was never wrapped. `urlopen(timeout=30)` raises a plain `TimeoutError` while reading the body, not a `URLError`, so the slow iMessage chat showed as `TimeoutError: timed out` and could not be told apart from a code bug. Rule: an HTTP client catches `TimeoutError` and `ConnectionRefusedError` itself, next to `URLError`, and names them.

F-059 The `.env` modification time is not a token's save time. At 09:47 the token line was the last line of the agents `.env` and the file was last written at 08:57:16, which dated the Beeper login. Minutes later another session's Oura login had appended two lines, and the same check would have dated the token wrong. Rule: a login writes the facts it needs later (here `BEEPER_TOKEN_EXPIRES_AT`) at the moment it saves the token. Never work them out afterwards from file times.

F-060 Claude Code's own `beeper` connector, set in `~/.claude.json` as `http://127.0.0.1:23373/v0/mcp`, can never sign in: Claude Code refuses any sign-in page that is not https ("Refused to open sign-in URL for beeper: must be https"), and Beeper Desktop serves its sign-in over plain http on localhost. The Claude app's own "Beeper Desktop" connector works, and the HQ collector does not use either one. Yitzy saw that dialog on 2026-12-28 and took it for the feed failing again. Rule: when "Beeper is failing", first check which of the three it is: the HQ collector (agents `.env` token, logs in `~/Library/Logs/hq/`), the app's connector, or the `~/.claude.json` entry.

F-061 The first live run of the new retry showed a second bug behind the slow chat. `dump.resolve` asks Beeper for the chat by id and, if that fails for any reason, walks the whole chat list to match by title. It marked the title list as built before walking it, so when the walk timed out halfway the retry found an empty list and reported "Consortium 28: title matches 0 chats". That turned a slow chat into what looked like a renamed one and kept it off the slow-chat count. Fixed: the list is kept only after a full walk, and a failure whose cause is a timeout counts as a timeout. Rule: a cache is stored only after the thing it caches finished; a partial result is thrown away, never kept as "empty". Also measured on that run: Beeper Desktop took more than 90 seconds to answer `GET /v1/chats` (the full list) and more than 30 to answer the single-chat lookup for Consortium 28, so that one iMessage group is slow at every step, not only its messages.

## 2026-12-28 19:00  (author: Claude Code on Opus 5.5, worker session, refs: #165, F-061)

F-062 The new `beeper_dump` run tests passed in the worktree and wrote into the real Obsidian vault when run from the main checkout. `cli.main` loads the checkout's `.env`, and on the Mac that file sets `HQ_BEEPER_MIRROR` to the vault's `Sync/HQ/Beeper`. The tests gave the dump a temporary data folder but no mirror setting, so the mirror came from the real `.env`, and two vault files (the Haas MBA Class of 2028 chat and `INDEX.md`) were overwritten with a few lines of test messages at 10:19. Three tests failed there, which is how it showed. Both files were restored byte for byte from the data folder, which the tests never touched. The worktree has no `.env`, so CI and the worktree could not catch it. Rule: a test that calls a command's `main` stubs its env loading and blanks every setting that points at a real folder, and the suite is also run once from the checkout that holds the real `.env` before it is called done.

## 2026-12-28 20:00  (author: Claude Code on Opus 5.5, worker session, refs: #165, D-097, F-059, #173)

F-063 Correction to D-097 point 11 and the 2026-12-28 18:00 dev log entry for #165: the agents `.env` save time 08:57:16 was Eastern, not Pacific. The Mac was on `America/New_York` that day, so the hand-set `BEEPER_TOKEN_EXPIRES_AT=2027-01-27T16:57:16Z` was 3 hours late (the token was saved at 13:57:16 UTC). Nothing acted on that value. Yitzy signed in again with the new `login` the same day, and it wrote Beeper's own value, `2027-01-27T15:24:46Z`, from `expires_in` (30 days, scope `read write`, kept with no flag because `BEEPER_ALLOW_WRITE_TOKEN=1` is in `.env`). Whether Beeper's approval dialog offers an "Expires in" choice was not observed; the runbook keeps the line saying to pick the longest one if it shows. Rule: never name a zone for a local clock time without reading the machine's zone first (`readlink /etc/localtime`), and his Mac moves between zones (#173).

## 2026-12-28 10:45  (author: Claude Code on Opus 5.5, worker session, refs: #172, D-099, D-100)

F-064 The issue asked for "the existing 'not yours' wording from `hq/auth.js`", but `hq/auth.js` holds no words at all: it only names views. The sentence ("This page belongs to one person, and that account is not it. You have been signed out.") lived in the old page's markup, which is now `hq/classic/index.html`. The ink page copies it from there, and a test reads the old page's denied section and fails if the two ever differ. Rule: when an issue quotes wording "from" a file, grep for the words first and pin the copy to wherever they actually live.

F-065 Served by `python3 -m http.server`, headless Chrome got `ERR_SOCKET_NOT_CONNECTED` on some of the old page's script loads, so the old deck looked broken on main before anything was changed. A small Node static server loaded every file. Rule: for local page checks use a server that answers many requests at once, and read a missing-script error as the server's fault until the same page fails on that server too.

F-066 Two headless screenshots of the same build of the field (`?demo=1&still`) differ by about four thousand pixels, because the figures keep moving even with `still`. A pixel diff of the field cannot prove "nothing changed". The table and an open card are still: the new `/hq/` and the old `/hq/ink/` matched there pixel for pixel. Rule: prove an unchanged look on the views that do not move, and judge the field against its own run-to-run noise (main against main, new against main).

F-067 The manifest locks the installed app to `orientation: portrait`, which suited the old swipe deck, but the ink page is a 1600 by 900 landscape stage scaled to fit. On an Android phone the installed app will open the field small and upright; iOS ignores the setting. #172 did not settle it, so it is unchanged and flagged for Yitzy's phone check. Rule: when a page replaces another under the same manifest, read every manifest field against the new page, not only the ones the issue names.

## 2026-12-28 13:52  (author: Claude Code on Opus 5.6, side session with Yitzy, refs: D-101)

F-068 An element with a CSS `filter` is its own layer, so `mix-blend-mode: multiply` on a picture inside it blends with nothing and the picture shows its paper as a pale square. The health symbols did this inside a filtered heading. Rule: keep blended pictures outside filtered elements, and give every scene a paper background of its own so there is something to blend with before its picture arrives.
