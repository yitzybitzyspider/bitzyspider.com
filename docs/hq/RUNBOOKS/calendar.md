# Runbook: unified calendar (`hq calendar`)

What it is: one list of the next 30 days across every calendar feed and the HQ cards that have a due date, with the things not to miss marked. Read only, on demand, not scheduled. Code in the private repo `bitzy-hq-agents`, folder `collectors/calendar/`. Issue #150, decisions D-082 to D-084, findings F-037 to F-039.

## Where things live

| Thing | Where |
|-------|-------|
| Code and tests | `bitzy-hq-agents/collectors/calendar/`, `tests/test_calendar.py`, fixtures in `tests/fixtures/calendar/` |
| Which calendars are read | every `CAL_<NAME>=<secret ICS address>` line in the file named by `HQ_CALENDARS_ENV` (set in the checkout's `.env`). On the Mac that is the haas-sync `calendars.env`, shared with the Obsidian agenda |
| Do-not-miss rules | the `RULES` dict at the top of `collectors/calendar/urgent.py`: the word list, `word_days`, `card_hours`, `place_hours` |
| Output | `<data folder>/calendar/upcoming.json` and `upcoming.md`, rewritten each run; default data folder is `data/` in the checkout (gitignored), or `HQ_DATA_DIR` |
| Time zone | `HQ_TZ`, default `America/Los_Angeles` |

## Run it

```bash
hq calendar
```

```bash
hq calendar --days 7 --urgent
```

`--urgent` prints only the do-not-miss lines; the files always hold the whole window. A feed that does not load is one line at the top ("Berkeley feed did not load (...)") and everything else still prints. Card due dates need `SUPABASE_URL` and `SUPABASE_SERVICE_KEY`; without them the cards line says so and the calendars still print.

## Add a calendar

1. In Google Calendar: Settings, the calendar, Integrate calendar, "Secret address in iCal format". Copy it.
2. Paste it as one new line `CAL_<NAME>=<address>` in the calendars file (any name: `CAL_PARTIFUL=...`). The name, title-cased, is how the calendar is labeled in the output.
3. Run `hq calendar`. Nothing else changes. The haas-sync agenda only reads the three names it knows, so an extra line does not disturb it.

The address is a secret: anyone holding it can read the calendar. It never goes into the public repo, a log, a card or a chat. If one leaks, reset it in the same Google settings page and paste the new one.

## What gets dropped or folded

- Dropped: cancelled events, events whose description carries `[AUTO-SYNC-BUSY]`, and events the calendar's owner declined. The owner is the calendar's name when Google names it by the address, otherwise the attendee on most of the feed's events (D-084).
- Folded into one line: the same title on the same day at the same time (an event on two calendars), the same title where one is all day, and an all-day entry with a timed entry sharing its first word ("Mckinsey Interview" all day folds into "McKinsey Interviews" 8 to 4). The timed one is kept and every calendar is listed. Same title at different times stays apart (three interview rounds are three lines, D-084).

## Moving it to the other computer

1. Copy the calendars file to the new machine (by hand, never through git), and set `HQ_CALENDARS_ENV` in that checkout's `.env` to its path.
2. `python -m venv .venv && .venv/bin/pip install -e ".[dev]" && .venv/bin/python -m pytest tests/test_calendar.py -q`.
3. `hq calendar` once and check the top of the output names no feed that did not load.

Nothing else carries state: there is no schedule and no database row for it yet.

## Not built yet

Scheduling, where the ink view reads the list from, and any failure handling beyond the one line per feed are decided with the production view (#150 settled choices).
