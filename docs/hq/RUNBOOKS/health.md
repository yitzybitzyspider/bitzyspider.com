# Runbook: health feed (`hq health`, Oura)

What it is: Yitzy's sleep, readiness, HRV and steps pulled from Oura once a day into a small file on this Mac, and printed as a vitals line and a seven-day table. No page, no database rows, no cards. Code in the private repo `bitzy-hq-agents`, folder `collectors/health/`. Issue #151. Decisions D-090, D-091; findings F-047 to F-049.

## Where things live

| Thing | Where |
|-------|-------|
| Code and tests | `bitzy-hq-agents/collectors/health/`, `tests/test_health.py`, made-up Oura responses in `tests/fixtures/health/` |
| The record | `<data folder>/health/days.json`, one object per local date: `date, sleep_minutes, sleep_score, readiness, hrv_ms, steps, source, pulled_at`. Default data folder is `data/` in the checkout (gitignored), or `HQ_DATA_DIR`. Stays on this Mac: not in Supabase, not in the vault |
| Sign-in | `OURA_CLIENT_ID`, `OURA_CLIENT_SECRET`, `OURA_ACCESS_TOKEN`, `OURA_REFRESH_TOKEN` in the checkout's `.env` (gitignored, owner-only). Names only in `docs/SECRETS.md` |
| Schedule | `collectors/health/com.yitzy.hq-health.plist.template`, 09:30 local every day, through `~/Sites/launchd-runner/launchd-runner`. Logs in `~/Library/Logs/hq/health.out.log` and `health.err.log` |
| Agents view | agent `health`, kind collector, title "Health (Oura)", expected once a day, runs on mac (only when the Supabase keys are in `.env`) |
| Time zone | `HQ_TZ`, default `America/Los_Angeles` |

## Sign in (once, Yitzy only)

Oura retired personal access tokens in December 2025 (its API docs say they "are no longer available for use"), so the only way in is an OAuth application of HQ's own. There is no single-token shortcut.

1. Run the setup wizard in bitzyspider.com and go to the Oura stage:

   ```bash
   bash scripts/hq/setup-wizard.sh
   ```

2. It opens https://developer.ouraring.com/applications (Oura's new portal; the old cloud.ouraring.com page only edits apps made before October 2025). Choose Create New, with:
   - Name: `HQ health`
   - Contact email: yours. Website: `https://bitzyspider.com`. Privacy Policy: `https://bitzyspider.com/privacy.html`. Terms of Service: `https://bitzyspider.com/terms.html`
   - Redirect URI, exactly: `http://localhost:8766/callback` (not 8765: the CMG Review Hub holds that port on the Mac)
   - Scopes: tick them all. Copy the Client Secret straight into the wizard: if it ever lands in a chat or a screenshot, press Reset Secret on the application page first (F-051).
   - The sign-in names no scope, so Oura's consent page asks for everything the application allows (D-093). Tick the Oura API Agreement.
3. Paste the Client ID and Client Secret into the wizard (input hidden). They go into the agents repo's `.env` and nowhere else.
4. Say yes to "Sign in to Oura now?". Oura's own consent page opens; approve it. The callback on this Mac catches the approval and saves the token pair. Then it pulls the last 14 days and prints the vitals.

Without the wizard, after the two client values are in `.env`:

```bash
cd ~/Documents/GitHub/bitzy-hq-agents && .venv/bin/python -m collectors.health login
```

If the login stops at Oura with a redirect error, Oura did not accept the localhost address (its docs do not say whether it does). Register `http://127.0.0.1:8766/callback` instead, put `OURA_REDIRECT_URI=http://127.0.0.1:8766/callback` in `.env`, and run the login again.

## Run it

```bash
hq health
```

```bash
hq health --pull
```

`hq health` reads the file only. `--pull` asks Oura for the last 14 days first and upserts them by date; a second pull the same morning changes nothing but `pulled_at`. Reading the output:

- "Last night" is the latest date with a sleep, readiness or HRV value, so a morning before the ring has synced shows the night before; the table still ends today, with today as a gap until the ring syncs (open the Oura app, then `hq health --pull`). Sleep, readiness and HRV are that night's; steps are the day before, because the morning's own count is still partial at 09:30.
- Each number gets `up`, `down` or `level` against the median of the prior 30 days in the file; within 5 percent is level. With fewer than 7 earlier days holding that number, there is no mark, and a line says so.
- Sleep minutes and HRV come only from Oura's `long_sleep` periods, so a nap never counts as the night. A night split into two long sleeps sums the minutes and takes HRV from the longer part.
- A night with no ring data is a row of `·` (a gap), never zero.

## When it says to log in

The one failure it handles: if the token is missing, refused, and cannot be refreshed, the run prints `health: Oura sign-in is missing or was refused. Run: python -m collectors.health login ...` and exits non-zero. Run the login again (step 4 above or the command under it). Refresh tokens are single use: every refresh writes the new pair back to `.env` at once, so a copy of an old `.env` from a backup will not sign in.

## Load the schedule (loaded on the Mac 2026-12-28)

1. Fill `__HOME__` and `__REPO__` in `collectors/health/com.yitzy.hq-health.plist.template`, save it as `~/Library/LaunchAgents/com.yitzy.hq-health.plist`.
2. `mkdir -p ~/Library/Logs/hq && launchctl load ~/Library/LaunchAgents/com.yitzy.hq-health.plist`
3. Next morning, check `~/Library/Logs/hq/health.out.log` for `health: pulled 14 days` and the Agents view for `Health (Oura)`.
4. Change the Obsidian `Ops/Registry.md` row from "built, not yet loaded" to loaded.

## Moving it to the other computer

1. `python -m venv .venv && .venv/bin/pip install -e ".[dev]" && .venv/bin/python -m pytest tests/test_health.py -q` in the checkout there.
2. Copy `OURA_CLIENT_ID` and `OURA_CLIENT_SECRET` into that checkout's `.env` by hand (never through git), add the box's redirect URI to the Oura application if the login runs there, and run the login on the box. Do not copy the token pair: a refresh token works once, so two machines holding one pair spend each other's sign-in.
3. Unload the Mac job (`launchctl unload ~/Library/LaunchAgents/com.yitzy.hq-health.plist`) before loading the box's, so only one machine refreshes.
4. Copy `data/health/days.json` across if the history should come too; otherwise the box starts with 14 days and the marks appear after a week.
5. Update the Registry row with where it now runs.

## Not built yet

Apple Health (#152, extends `store.py` and `render.py`), the look in the ink view, where the record may live beyond this Mac, and any failure handling beyond the log-in line. All are decided with the production view (#151 settled choices).
