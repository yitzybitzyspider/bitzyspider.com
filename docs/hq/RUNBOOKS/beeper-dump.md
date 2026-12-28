# Runbook: Beeper chat dump (`collectors.beeper_dump`)

What it is: every 30 minutes, new messages from the ticked Haas chats are appended to Markdown, one file per chat. Read only. Code in the private repo `bitzy-hq-agents`, folder `collectors/beeper_dump/`. Decision D-049, finding F-014, issue #113; sign-in warnings and recovery #165.

## Where things live

| Thing | Where |
|-------|-------|
| Code, tests, schedule templates | `bitzy-hq-agents/collectors/beeper_dump/`, `tests/test_beeper_dump.py` |
| Which chats are read | `collectors/beeper_dump/chats.md` (tick a line to include it) |
| The Markdown | `<data folder>/beeper/<network>/<chat>.md` and `<data folder>/beeper/INDEX.md`; default data folder is `data/` in the checkout (gitignored) |
| Copy for reading on the phone | the folder in `HQ_BEEPER_MIRROR`, meant to be `<vault>/Sync/HQ/Beeper` |
| Where it stopped per chat | `<data folder>/beeper/.state.json` (never mirrored) |
| Token | `BEEPER_ACCESS_TOKEN` in the checkout's `.env` (gitignored), one per machine |
| When the token lapses | `BEEPER_TOKEN_EXPIRES_AT` next to it, written by `login` (not a secret) |
| Sign-in card bookkeeping and slow-chat counts | `<data folder>/beeper/.health.json` (never mirrored) |

## First setup on a machine

1. Beeper Desktop installed, signed in, running. Check: `curl http://localhost:23373/v1/info` answers. Add it to System Settings, General, Login Items, so it is running after a restart; the tool tries to start it once per run but never changes login items itself.
2. In the checkout: `python -m venv .venv && .venv/bin/pip install -e ".[dev]" && .venv/bin/python -m pytest -q`.
3. Add `BEEPER_ALLOW_WRITE_TOKEN=1` to `.env` (D-050), then run `.venv/bin/python -m collectors.beeper_dump login`. Switch to the Beeper Desktop app and approve the request named HQ beeper_dump there: the browser page only says "Continue in the app". If the dialog offers an "Expires in" choice, pick the longest one. The login waits 15 minutes.
4. Put machine settings in `.env`: `HQ_BEEPER_MIRROR=<vault>/Sync/HQ/Beeper`, optionally `HQ_DATA_DIR` and `HQ_TZ`.
5. `.venv/bin/python -m collectors.beeper_dump run` once by hand. The first run pulls everything Beeper has for each chat; add `--since-days 90` to limit it.
6. Schedule it (next section) and add the row in the vault's `Sync/Ops/Registry.md`.

## Schedule

- Mac: fill `__HOME__` and `__REPO__` in `com.yitzy.hq-beeper-dump.plist.template`, save as `~/Library/LaunchAgents/com.yitzy.hq-beeper-dump.plist`, `launchctl load` it. It starts through `~/Sites/launchd-runner/launchd-runner`, which holds the disk access the vault needs. Logs in `~/Library/Logs/hq/`.
- The box: uncomment the cron in `.github/workflows/beeper-dump.yml`, set the secret `BEEPER_ACCESS_TOKEN` and the variables `HQ_DATA_DIR` and `HQ_BEEPER_MIRROR`.
- Only one machine runs it at a time. Two would each keep their own copy.

## Moving it to the other computer

1. On the old machine: `launchctl unload ~/Library/LaunchAgents/com.yitzy.hq-beeper-dump.plist`. Mark the Registry row as moved.
2. Copy the data folder's `beeper/` directory (Markdown plus `.state.json`) to the new machine's data folder. Skipping this is allowed: the new machine then rebuilds from whatever history its own Beeper has.
3. On the new machine do "First setup" from step 1. The token does not travel; log in again there.
4. Chat ids differ between installations (F-014). Nothing needs editing: a line whose id is unknown is matched by network plus exact title, and the carried-over file continues with no doubled messages. A title that matches two chats is refused and named in the output; fix that line's id from `list-chats`.
5. After the first good run, optionally refresh the ids: `list-chats --groups-only` prints lines with the new machine's ids.

Not yet proven on real hardware: step 2 to 4 are covered by `test_moving_to_another_computer_keeps_one_file_and_no_doubles`, not by an actual move.

## The write-scope question (settled by D-050)

The tool asks Beeper for `read` only, and Beeper returns a token that can also write (F-014). Yitzy accepted that on 2026-11-09 (D-050). So on every machine:

- `BEEPER_ALLOW_WRITE_TOKEN=1` in that machine's `.env`, which `login` also reads, so no flag is needed (#165)
- elsewhere, `login --allow-write-token` still works

The code still cannot send: the client has no method other than GET and a test asserts it. If Beeper ever offers a read-only choice in its approval dialog, pick it, drop the flag and the setting.

## Token renewal

The token lasts 30 days (F-015). It lapsed on 2026-12-09 and nobody noticed for 19 days, so since #165 HQ says so itself, on one to-do card with key `beeper:signin`:

- From 5 days before `BEEPER_TOKEN_EXPIRES_AT`: "Beeper sign-in lapses <day>", due at the expiry time.
- On a 401: "Beeper sign-in has lapsed: messages are not being read", ranked higher. The run fails.
- If Beeper Desktop is not running: the run tries `open -ga "Beeper Desktop"` once, waits up to 30 seconds and carries on if it comes up; if not, the card says "Beeper Desktop is not running".
- A chat that times out three runs in a row (each run already retries it once with 90 seconds) is named on the card as "one chat keeps timing out: <title>". A slow chat alone never fails a run.
- The first good run after the fix marks the card done.

The fix is always one step: `.venv/bin/python -m collectors.beeper_dump login` in the agents checkout, then approve in the Beeper Desktop app (not the browser). Nothing is lost: the next run picks up where the last good one stopped. A token saved before #165 has no expiry recorded: then there is no warning, only the 401 card. The token in use was saved by `login` on 2026-12-28 with `BEEPER_TOKEN_EXPIRES_AT=2027-01-27T15:24:46Z`, straight from Beeper (granted `read write`, 30 days). Whether Beeper's approval dialog ever offers an "Expires in" choice has not been observed; if it shows one, pick the longest.

## State on 2026-11-09

Running on the Mac from launchd as `com.yitzy.hq-beeper-dump`, every 30 minutes. First run 13,129 messages across 45 chats in about two minutes; later runs take seconds. Mirror: vault `Sync/HQ/Beeper/`. Registered in `Sync/Ops/Registry.md`. Not yet recorded in HQ `runs`: that starts by itself once `SUPABASE_URL` and `SUPABASE_SERVICE_KEY` are in the checkout's `.env`.

## When it goes wrong

| Symptom | Cause and fix |
|---------|---------------|
| `Beeper Desktop is not running` | App closed. The run already tried to start it once. Open it, and add it to Login Items. |
| `Beeper Desktop is not reachable` | Something else answered or failed on the port. Restart Beeper Desktop. |
| `Beeper refused the token (401)` | Token expired or revoked. Run `login` again and approve in the Beeper Desktop app. |
| `login: no approval arrived within 15 minutes` | The approval dialog is in the Beeper Desktop app, not the browser. Run `login` again and switch to the app. |
| `<chat> timed out; trying once more with 90 seconds` | One large chat is slow. Nothing to do unless the card names it after three runs; then open that chat once in Beeper Desktop. |
| `the sign-in card was not updated` | Supabase not set or not answering. The dump itself was not affected. |
| `this token can write. Refusing to run` | See the section above. |
| `id ... not found here and the title matches 0 chats` | The chat was renamed or left. Update or untick its line in `chats.md`. |
| A chat's file looks short | First run used `--since-days`, or Beeper has not backfilled older history. `run --full` rebuilds everything. |
