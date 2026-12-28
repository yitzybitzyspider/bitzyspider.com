# Runbook: message to-dos (`collectors.beeper_todos`)

What it is: every 30 minutes, new chat messages that ask for something become to-do cards on the deck. It reads the ticked chats in `chats.md` and every unmuted one-to-one chat in Beeper's primary inbox on Slack, WhatsApp and iMessage. It never sends, edits, reacts, archives or marks anything read: the Beeper client can only GET, and approving a card sends nothing. Code in the private repo `bitzy-hq-agents`, folder `collectors/beeper_todos/`. Issue #148, decision D-088, finding F-043; reads through the `beeper_dump` client and token (D-050, F-014).

## Where things live

| Thing | Where |
|-------|-------|
| Code, tests, schedule template | `bitzy-hq-agents/collectors/beeper_todos/`, `tests/test_beeper_todos.py`, `tests/fixtures/beeper_todos/` |
| Which group chats and channels are read | `collectors/beeper_dump/chats.md` (the same ticked lines as the dump) |
| Which direct chats are read | Beeper's primary inbox, one-to-one, not muted, on Slack, WhatsApp or iMessage. Mute or archive a chat in Beeper to leave it out. |
| Where each chat was left | `<data folder>/beeper-todos/state.json` (positions and message ids; never message text) |
| Token | `BEEPER_ACCESS_TOKEN` in the checkout's `.env`, shared with the dump, plus `BEEPER_ALLOW_WRITE_TOKEN=1` (D-050) |
| Model key | `ANTHROPIC_API_KEY` in the checkout's `.env` |
| Logs | `~/Library/Logs/hq/beeper-todos.out.log`, `beeper-todos.err.log`; HQ agent `beeper-todos` on the Agents view (/hq/classic/) |

## First setup on a machine

1. Beeper Desktop installed, signed in, running. Check: `curl http://localhost:23373/v1/info` answers.
2. The agents checkout with its venv and `pytest` passing (see the beeper-dump runbook, steps 2 and 3).
3. Run `scripts/hq/setup-wizard.sh` in bitzyspider.com for the last two stages: the Anthropic key into the agents `.env`, and the Beeper login (it runs `.venv/bin/python -m collectors.beeper_dump login --allow-write-token`; approve in Beeper).
4. `.env` also needs `SUPABASE_URL` and `SUPABASE_SERVICE_KEY` (wizard stage "Supabase service key").
5. One run by hand from the checkout, then read the cards on the deck:

```bash
collectors/beeper_todos/run.sh
```

   The last line reads `beeper-todos: read N chats, N candidates, filed N, skipped N, model cost $N`. The first run reads the last 7 days of every chat; later runs only what is newer, at most 200 messages per chat.
6. Schedule it (next section) and mark its row in the vault's `Sync/Ops/Registry.md` as loaded.

## Schedule

Mac: fill `__HOME__` and `__REPO__` in `com.yitzy.hq-beeper-todos.plist.template`, save as `~/Library/LaunchAgents/com.yitzy.hq-beeper-todos.plist`, `launchctl load` it. It starts through `~/Sites/launchd-runner/launchd-runner`. Every 30 minutes and at login.

## What becomes a card

- **Ask:** a post in a ticked group or channel that asks anyone to do something, dated or not. Key `chat:ask:<hash of the text>`, so the same announcement in two channels is one card. A deadline that has passed is not filed. A deadline becomes 17:00 local that day.
- **Waiting on you:** a direct chat whose latest message is the other person's and needs a reply or an action. Key `chat:<network>:<chat id>`. The body has a suggested reply to copy into the chat yourself. A new message from them brings a cleared card back once. If you wrote or reacted after their last message, no card.
- Skipped without a model: your own messages, reactions, deleted or hidden messages, notices, bots (names ending "(bot)", Slackbot), messages with no words, muted direct chats, archived chats, networks other than the three.
- A card does not close itself when you answer in the chat; clear it on the deck.

## Moving it to the other computer

1. On the old machine: `launchctl unload ~/Library/LaunchAgents/com.yitzy.hq-beeper-todos.plist`. Mark the Registry row as moved.
2. Copying `beeper-todos/state.json` is optional. Without it the new machine reads the last 7 days again; ask cards keep their keys (they come from the text), so nothing doubles.
3. On the new machine do "First setup" from step 1. The Beeper token does not travel; log in again there.
4. Chat ids belong to one Beeper installation (F-014). Waiting-on-you keys carry the chat id, so after the move each waiting chat gets a new card and the old one stays on the deck until cleared. This was accepted in #148. Saved positions are keyed by chat id too, so a carried-over `state.json` simply does not match and the 7-day window applies.
5. `chats.md` lines whose id is unknown on the new machine are matched by network and exact title, as for the dump.

## When it goes wrong

| Symptom | Cause and fix |
|---------|---------------|
| `Beeper refused the token: run the login step again` | Token expired (they last 30 days, F-015) or revoked. Wizard stage "Beeper login", or the login command above. Nothing was filed and no position moved, so the next good run picks up everything. |
| `Beeper Desktop did not answer ... (not running, asleep or timed out)` | Open Beeper. Same: nothing filed, nothing lost. |
| `ANTHROPIC_API_KEY is not set` | Wizard stage "Anthropic API key for the agents on this Mac". The run stops before reading any chat. |
| `this Beeper token can write and BEEPER_ALLOW_WRITE_TOKEN=1 is not set` | Add `BEEPER_ALLOW_WRITE_TOKEN=1` to `.env` (D-050). The code still only GETs. |
| `Supabase did not take the cards for N chats` | Supabase down or the service key changed. Those chats are read again next run. |
| `N unusable answers left for the next run` | The sorter gave bad JSON or declined. That chat stops just before the message and tries again next run; after three runs in a row it files a to-do saying the sorter could not judge it. |
| Too many cards | "Anything with an action" (#148) may be noisy. The fix is the sorter's prompt in `classify.py`, in its own issue. |

## Not yet proven on real hardware

Built and tested on 2026-12-28 against stand-in Beeper and Claude servers only. No live run yet: the Beeper token is refused until Yitzy logs in again, and `ANTHROPIC_API_KEY` was not in the agents `.env`. The schedule is written, not loaded.
