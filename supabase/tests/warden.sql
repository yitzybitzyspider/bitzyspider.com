-- The warden against a seeded, fully controlled clock. Rolls back. Returns 'warden ok'.
-- One card per agent (#158): every per-agent problem lands on warden:agent:<name>.
-- PGOPTIONS='-c hq.only=<case>' runs one case alone (used to watch each case fail on a deliberate break).
begin;
select set_config('hq.now', '2026-11-09 20:00:00+00', true);
create temp table warden_cfg as select value from public.hq_settings where key = 'warden';

-- ---------- helpers (pg_temp, gone at rollback) ----------
create function pg_temp.run_case(p_name text) returns boolean language plpgsql as $$
begin
  if coalesce(nullif(current_setting('hq.only', true), ''), p_name) <> p_name then return false; end if;
  delete from public.actions; delete from public.revisions; delete from public.cards; delete from public.runs;
  delete from public.sources; delete from public.wakes; delete from public.push_log;
  update public.hq_settings set value = (select value from warden_cfg) where key = 'warden';
  return true;
end $$;
create function pg_temp.pt(p timestamptz) returns text language sql as $$ select to_char(p at time zone 'America/Los_Angeles', 'Dy HH12:MI AM') $$;
create function pg_temp.bullets(p text) returns int language sql as $$ select count(*)::int from regexp_split_to_table(p, E'\n') l where l like '- %' $$;
-- An enabled source, healthy unless a helper below makes it sick.
create function pg_temp.agent(p text, t timestamptz) returns void language sql as $$
  insert into public.sources(name, expected_interval, last_ok_at) values (p, '30 minutes', t - interval '5 minutes') on conflict (name) do nothing $$;
create function pg_temp.stale(p text, t timestamptz) returns void language sql as $$
  insert into public.sources(name, expected_interval, last_ok_at) values (p, '30 minutes', t - interval '3 hours')
  on conflict (name) do update set last_ok_at = excluded.last_ok_at, expected_interval = excluded.expected_interval $$;
create function pg_temp.never(p text) returns void language sql as $$
  insert into public.sources(name, expected_interval, last_ok_at) values (p, '30 minutes', null) on conflict (name) do update set last_ok_at = null $$;
create function pg_temp.quiet(p text, t timestamptz) returns void language sql as $$
  select pg_temp.agent(p, t);
  insert into public.runs(source, started_at, finished_at, cards_upserted)
    select p, t - (g || ' hours')::interval, t - (g || ' hours')::interval + interval '1 minute', 0 from generate_series(3, 5) g $$;
create function pg_temp.failing(p text, t timestamptz, cards int default 0) returns void language sql as $$
  select pg_temp.agent(p, t);
  insert into public.runs(source, started_at, finished_at, cards_upserted, error) values (p, t - interval '60 minutes', t - interval '59 minutes', cards, 'HTTP 401 token_revoked') $$;
create function pg_temp.hung(p text, t timestamptz) returns void language sql as $$
  select pg_temp.agent(p, t);
  insert into public.runs(source, started_at, finished_at) values (p, t - interval '45 minutes', null) $$;
-- A finished, error-free, empty run after everything else: clears failing (and hung, if it is the latest), keeps quiet.
create function pg_temp.good_run(p text, t timestamptz) returns void language sql as $$
  insert into public.runs(source, started_at, finished_at, cards_upserted) values (p, t - interval '2 minutes', t - interval '1 minute', 0) $$;
-- All five problems one agent can have at once (never and stale exclude each other):
-- stale source; 2 old empty runs + 3 quiet empty runs (history for spike); a failed run with 90 cards
-- (latest finished: failing + spike); a later run that never finished (hung).
create function pg_temp.five(p text, t timestamptz) returns void language sql as $$
  select pg_temp.stale(p, t);
  insert into public.runs(source, started_at, finished_at, cards_upserted) values (p, t - interval '30 hours', t - interval '30 hours' + interval '1 minute', 0), (p, t - interval '29 hours', t - interval '29 hours' + interval '1 minute', 0);
  select pg_temp.quiet(p, t);
  select pg_temp.failing(p, t, 90);
  select pg_temp.hung(p, t) $$;

-- ---------- the original flow, on the per-agent key shape ----------
do $$ declare t timestamptz := current_setting('hq.now')::timestamptz; n int; k text[]; c record; begin
  if not pg_temp.run_case('legacy_flow') then return; end if;
  -- A healthy system produces no alerts.
  insert into public.sources(name, expected_interval, runs_on, last_ok_at) values
    ('canvas', '30 minutes', 'box', t - interval '20 minutes'), ('cmg', '4 hours', 'box', t - interval '5 hours'),
    ('off', '5 minutes', 'box', t - interval '9 days');
  update public.sources set enabled = false where name = 'off';
  insert into public.runs(source, started_at, finished_at, cards_upserted) select 'canvas', t - (g || ' hours')::interval, t - (g || ' hours')::interval + interval '1 minute', 4 from generate_series(1, 6) g;
  n := public.hq_warden(t);
  if n <> 0 then raise exception 'healthy system raised % alerts: %', n, (select string_agg(key, ', ') from public.cards); end if;
  if (select count(*) from public.runs where source = 'warden') <> 1 or (select last_ok_at from public.sources where name = 'warden') <> t then raise exception 'warden did not record its own run'; end if;

  -- cmg is 5h into a 4h interval: inside the 1.5x grace. At 7h it is stale.
  update public.sources set last_ok_at = t - interval '7 hours' where name = 'cmg';
  -- gmail registered, never ran. slack failing. box-x hung. quiet finds nothing 3x. flood spikes.
  insert into public.sources(name, expected_interval, last_ok_at) values ('gmail', '15 minutes', null), ('slack', '15 minutes', t - interval '10 minutes'),
    ('quiet', '1 hour', t - interval '10 minutes'), ('flood', '1 hour', t - interval '10 minutes'), ('boxx', '1 hour', t - interval '10 minutes');
  insert into public.runs(source, started_at, finished_at, cards_upserted, error) values ('slack', t - interval '2 hours', t - interval '119 minutes', 3, null), ('slack', t - interval '10 minutes', t - interval '9 minutes', 0, 'HTTP 401 token_revoked');
  insert into public.runs(source, started_at, finished_at) values ('boxx', t - interval '45 minutes', null);
  insert into public.runs(source, started_at, finished_at, cards_upserted) select 'quiet', t - (g || ' hours')::interval, t - (g || ' hours')::interval + interval '1 minute', 0 from generate_series(1, 3) g;
  insert into public.runs(source, started_at, finished_at, cards_upserted) select 'flood', t - (g || ' hours')::interval, t - (g || ' hours')::interval + interval '1 minute', case when g = 1 then 90 else 5 end from generate_series(1, 7) g;
  -- an approved action nobody ran, a card stuck revising, wake trouble
  insert into public.cards(key, source, title, status, proposed_action) values ('w:act', 't', 'send it', 'approved', '{"type":"email_reply","draft":{"text":"x"}}'), ('w:rev', 't', 'Reply to Dana', 'revising', null), ('w:fresh', 't', 'just sent back', 'revising', null);
  insert into public.actions(card_id, type, created_at) select id, 'email_reply', t - interval '3 hours' from public.cards where key = 'w:act';
  alter table public.cards disable trigger cards_touch;
  update public.cards set updated_at = t - interval '40 minutes' where key = 'w:rev';
  update public.cards set updated_at = t - interval '2 minutes' where key = 'w:fresh';
  alter table public.cards enable trigger cards_touch;
  delete from public.wakes; insert into public.wakes(event, status, created_at) values ('hq-revise', 'no_token', t - interval '5 minutes'), ('hq-revise', 'sent', t - interval '4 minutes'), ('hq-revise', 'error', t - interval '3 hours');

  n := public.hq_warden(t);
  select array_agg(key order by key) into k from public.cards where source = 'warden' and status = 'new';
  if not (k @> array['warden:actions:pending','warden:agent:slack','warden:agent:boxx','warden:agent:gmail','warden:agent:quiet','warden:revising:stuck','warden:agent:flood','warden:agent:cmg','warden:wake:no_token'] and array_length(k, 1) = 9) then
    raise exception 'wrong alerts (% found): %', n, k; end if;
  if n <> 9 then raise exception 'warden returned % for 9 findings', n; end if;
  if exists (select 1 from public.cards where source = 'warden' and (kind <> 'alert' or bucket <> 'inputs' or body_md = '')) then raise exception 'alert cards malformed'; end if;
  select * into c from public.cards where key = 'warden:revising:stuck';
  if c.title <> '1 card is still waiting for a rewrite' or c.body_md not like '%Reply to Dana%' or c.body_md like '%just sent back%' then raise exception 'stuck-revising alert wrong: % / %', c.title, c.body_md; end if;
  if (select body_md from public.cards where key = 'warden:agent:slack') not like '%token_revoked%' then raise exception 'failure alert lost the error'; end if;
  if (select count(*) from public.today_deck where pinned) <> 9 then raise exception 'alerts are not pinned on the deck'; end if;

  -- Running again changes nothing: no duplicates, and a dismissed alert stays dismissed the same day.
  update public.cards set status = 'dismissed' where key = 'warden:agent:cmg';
  n := public.hq_warden(t + interval '1 minute');
  if (select count(*) from public.cards where source = 'warden') <> 9 then raise exception 'second run duplicated alerts'; end if;
  if (select status from public.cards where key = 'warden:agent:cmg') <> 'dismissed' then raise exception 'a dismissed alert came back the same day'; end if;
  -- The next day it returns, once, marked changed.
  n := public.hq_warden(t + interval '1 day');
  select * into c from public.cards where key = 'warden:agent:cmg';
  if c.status <> 'new' or not c.changed then raise exception 'a still-true alert did not return the next day'; end if;

  -- Fix three problems: their alerts expire, the rest stay.
  update public.sources set last_ok_at = t + interval '1 day' where name in ('cmg', 'gmail');
  update public.actions set status = 'done';
  n := public.hq_warden(t + interval '1 day');
  if (select count(*) from public.cards where source = 'warden' and status = 'expired' and key in ('warden:agent:cmg','warden:agent:gmail','warden:actions:pending')) <> 3 then raise exception 'resolved alerts did not expire'; end if;
  if (select status from public.cards where key = 'warden:agent:slack') <> 'new' then raise exception 'an unresolved alert was expired'; end if;
  if exists (select 1 from public.cards where source <> 'warden' and status = 'expired') then raise exception 'the warden expired a card that is not its own'; end if;

  -- The box dies: every box source goes stale and each gets its alert.
  update public.sources set last_ok_at = t - interval '3 days' where runs_on = 'box' and enabled;
  n := public.hq_warden(t + interval '1 day');
  if (select count(*) from public.cards where key like 'warden:agent:%' and status = 'new' and title like '% has not reported since %') < 5 then raise exception 'a dead box did not raise stale alerts for its sources'; end if;
  if (select status from public.cards where key = 'warden:agent:cmg') <> 'new' then raise exception 'a problem that was fixed and came back the same day stayed hidden'; end if;
  if exists (select 1 from public.cards where key = 'warden:agent:off') then raise exception 'a disabled source raised an alert'; end if;
  if exists (select 1 from public.cards where key like 'warden:%:warden') then raise exception 'the warden alerted on itself'; end if;

  -- Thresholds come from settings.
  update public.hq_settings set value = value || '{"revising_minutes": 1}' where key = 'warden';
  n := public.hq_warden(t);
  if (select title from public.cards where key = 'warden:revising:stuck') <> '2 cards are still waiting for a rewrite' then raise exception 'revising threshold is not read from settings'; end if;
end $$;

-- ---------- #158 cases ----------
do $$ declare t timestamptz := current_setting('hq.now')::timestamptz; c record; begin
  if not pg_temp.run_case('one_agent_three_problems_one_card') then return; end if;
  perform pg_temp.stale('beeper', t); perform pg_temp.quiet('beeper', t); perform pg_temp.failing('beeper', t);
  perform public.hq_warden(t);
  if (select count(*) from public.cards where source = 'warden' and key like '%beeper%') <> 1 then
    raise exception 'one_agent_three_problems_one_card: beeper has % cards: %', (select count(*) from public.cards where source = 'warden' and key like '%beeper%'),
      (select string_agg(key, ', ') from public.cards where source = 'warden'); end if;
  select * into c from public.cards where key = 'warden:agent:beeper';
  if c.status is distinct from 'new' or c.kind <> 'alert' or c.bucket <> 'inputs' then raise exception 'one_agent_three_problems_one_card: card is % / % / %', c.status, c.kind, c.bucket; end if;
  if c.title is distinct from 'beeper: failed on its last run; has not reported since ' || pg_temp.pt(t - interval '3 hours') || '; found nothing in its last 3 runs' then
    raise exception 'one_agent_three_problems_one_card: title %', c.title; end if;
  if pg_temp.bullets(c.body_md) <> 3 then raise exception 'one_agent_three_problems_one_card: % bullets in %', pg_temp.bullets(c.body_md), c.body_md; end if;
  if c.body_md not like E'%```\nHTTP 401 token_revoked\n```%' then raise exception 'one_agent_three_problems_one_card: the error lost its code block: %', c.body_md; end if;
end $$;

do $$ declare t timestamptz := current_setting('hq.now')::timestamptz; c record; begin
  if not pg_temp.run_case('single_problem_title_unchanged') then return; end if;
  perform pg_temp.stale('cmg', t); perform pg_temp.never('gmail'); perform pg_temp.failing('slack', t);
  perform pg_temp.hung('boxx', t); perform pg_temp.quiet('quiet', t);
  perform public.hq_warden(t);
  -- Today's sentences, word for word (0007).
  if (select title from public.cards where key = 'warden:agent:cmg') is distinct from 'cmg has not reported since ' || pg_temp.pt(t - interval '3 hours') then
    raise exception 'single_problem_title_unchanged: stale title %', (select title from public.cards where key = 'warden:agent:cmg'); end if;
  if (select title from public.cards where key = 'warden:agent:gmail') is distinct from 'gmail is registered but has never reported' then
    raise exception 'single_problem_title_unchanged: never title %', (select title from public.cards where key = 'warden:agent:gmail'); end if;
  if (select title from public.cards where key = 'warden:agent:slack') is distinct from 'slack failed on its last run' then
    raise exception 'single_problem_title_unchanged: failing title %', (select title from public.cards where key = 'warden:agent:slack'); end if;
  if (select title from public.cards where key = 'warden:agent:boxx') is distinct from 'boxx started a run that never finished' then
    raise exception 'single_problem_title_unchanged: hung title %', (select title from public.cards where key = 'warden:agent:boxx'); end if;
  if (select title from public.cards where key = 'warden:agent:quiet') is distinct from 'quiet has found nothing in its last 3 runs' then
    raise exception 'single_problem_title_unchanged: quiet title %', (select title from public.cards where key = 'warden:agent:quiet'); end if;
  if exists (select 1 from public.cards where source = 'warden' and pg_temp.bullets(body_md) <> 1) then raise exception 'single_problem_title_unchanged: a one-problem body is not one bullet'; end if;
end $$;

do $$ declare t timestamptz := current_setting('hq.now')::timestamptz; k text[]; begin
  if not pg_temp.run_case('two_agents_two_cards') then return; end if;
  perform pg_temp.stale('beeper', t); perform pg_temp.quiet('beeper', t); perform pg_temp.failing('slack', t);
  if public.hq_warden(t) <> 2 then raise exception 'two_agents_two_cards: warden did not report 2 cards'; end if;
  select array_agg(key order by key) into k from public.cards where source = 'warden' and status = 'new';
  if k is distinct from array['warden:agent:beeper', 'warden:agent:slack'] then raise exception 'two_agents_two_cards: %', k; end if;
end $$;

do $$ declare t timestamptz := current_setting('hq.now')::timestamptz; k text[]; begin
  if not pg_temp.run_case('system_alerts_keep_their_keys') then return; end if;
  perform pg_temp.stale('beeper', t);
  insert into public.cards(key, source, title, status, proposed_action) values ('w:act', 't', 'send it', 'approved', '{"type":"email_reply","draft":{"text":"x"}}'), ('w:rev', 't', 'Reply to Dana', 'revising', null);
  insert into public.actions(card_id, type, created_at) select id, 'email_reply', t - interval '3 hours' from public.cards where key = 'w:act';
  alter table public.cards disable trigger cards_touch;
  update public.cards set updated_at = t - interval '40 minutes' where key = 'w:rev';
  alter table public.cards enable trigger cards_touch;
  delete from public.wakes;      -- the action insert above woke the agents (no_pg_net here)
  insert into public.wakes(event, status, created_at) values ('hq-revise', 'no_token', t - interval '5 minutes');
  if public.hq_warden(t) <> 4 then raise exception 'system_alerts_keep_their_keys: warden did not report 4 cards'; end if;
  select array_agg(key || '=' || title order by key) into k from public.cards where source = 'warden' and status = 'new';
  if k is distinct from array['warden:actions:pending=1 approved action has not been carried out',
                              'warden:agent:beeper=beeper has not reported since ' || pg_temp.pt(t - interval '3 hours'),
                              'warden:revising:stuck=1 card is still waiting for a rewrite',
                              'warden:wake:no_token=Wake signals are not reaching the agents (no_token)'] then
    raise exception 'system_alerts_keep_their_keys: %', k; end if;
end $$;

do $$ declare t timestamptz := current_setting('hq.now')::timestamptz; k text[]; begin
  if not pg_temp.run_case('old_per_check_cards_expire_on_first_tick') then return; end if;
  -- What the live deck holds before 0014: one card per check, still new.
  insert into public.cards(key, source, kind, bucket, title, status, fingerprint) values
    ('warden:stale:beeper', 'warden', 'alert', 'inputs', 'beeper has not reported since Wed 09:23 PM', 'new', 'warden:stale:beeper:2026-11-09'),
    ('warden:quiet:beeper', 'warden', 'alert', 'inputs', 'beeper has found nothing in its last 3 runs', 'new', 'warden:quiet:beeper:2026-11-09'),
    ('warden:failing:slack', 'warden', 'alert', 'inputs', 'slack failed on its last run', 'new', 'warden:failing:slack:2026-11-09');
  perform pg_temp.stale('beeper', t); perform pg_temp.quiet('beeper', t); perform pg_temp.failing('slack', t);
  perform public.hq_warden(t);
  if exists (select 1 from public.cards where key in ('warden:stale:beeper', 'warden:quiet:beeper', 'warden:failing:slack') and status <> 'expired') then
    raise exception 'old_per_check_cards_expire_on_first_tick: an old card is still %', (select string_agg(key || '=' || status, ', ') from public.cards where key like 'warden:%' and key not like 'warden:agent:%'); end if;
  select array_agg(key order by key) into k from public.cards where source = 'warden' and status = 'new';
  if k is distinct from array['warden:agent:beeper', 'warden:agent:slack'] then raise exception 'old_per_check_cards_expire_on_first_tick: new cards %', k; end if;
end $$;

do $$ declare t timestamptz := current_setting('hq.now')::timestamptz; c record; begin
  if not pg_temp.run_case('dismissed_stays_dismissed_same_problems') then return; end if;
  perform pg_temp.stale('beeper', t); perform pg_temp.quiet('beeper', t);
  perform public.hq_warden(t);
  update public.cards set status = 'dismissed' where key = 'warden:agent:beeper';
  perform public.hq_warden(t + interval '1 minute');
  perform public.hq_warden(t + interval '31 minutes');
  select * into c from public.cards where key = 'warden:agent:beeper';
  if c.status is distinct from 'dismissed' or c.changed is distinct from false then raise exception 'dismissed_stays_dismissed_same_problems: card is % changed=%', c.status, c.changed; end if;
end $$;

do $$ declare t timestamptz := current_setting('hq.now')::timestamptz; c record; begin
  if not pg_temp.run_case('new_kind_of_problem_resurfaces_once') then return; end if;
  perform pg_temp.stale('beeper', t);
  perform public.hq_warden(t);
  update public.cards set status = 'dismissed' where key = 'warden:agent:beeper';
  perform pg_temp.failing('beeper', t);
  perform public.hq_warden(t + interval '1 minute');
  select * into c from public.cards where key = 'warden:agent:beeper';
  if c.status is distinct from 'new' or c.changed is distinct from true then raise exception 'new_kind_of_problem_resurfaces_once: a new problem left the card % changed=%', c.status, c.changed; end if;
  if c.title not like 'beeper: failed on its last run; has not reported since %' then raise exception 'new_kind_of_problem_resurfaces_once: title %', c.title; end if;
  -- Once: dismissed again with the same two problems, it stays dismissed.
  update public.cards set status = 'dismissed', changed = false where key = 'warden:agent:beeper';
  perform public.hq_warden(t + interval '2 minutes');
  perform public.hq_warden(t + interval '32 minutes');
  if (select status from public.cards where key = 'warden:agent:beeper') is distinct from 'dismissed' then raise exception 'new_kind_of_problem_resurfaces_once: it came back twice'; end if;
end $$;

do $$ declare t timestamptz := current_setting('hq.now')::timestamptz; c record; begin
  if not pg_temp.run_case('problem_clears_card_updates_quietly') then return; end if;
  -- An open card loses a bullet and is not marked changed.
  perform pg_temp.stale('beeper', t); perform pg_temp.failing('beeper', t);
  -- A dismissed card loses a problem and stays dismissed.
  perform pg_temp.stale('cmg', t); perform pg_temp.failing('cmg', t);
  perform public.hq_warden(t);
  update public.cards set status = 'dismissed' where key = 'warden:agent:cmg';
  perform pg_temp.good_run('beeper', t); perform pg_temp.good_run('cmg', t);
  perform public.hq_warden(t + interval '1 minute');
  select * into c from public.cards where key = 'warden:agent:beeper';
  if c.status is distinct from 'new' or c.changed is distinct from false then raise exception 'problem_clears_card_updates_quietly: open card is % changed=%', c.status, c.changed; end if;
  if pg_temp.bullets(c.body_md) <> 1 or c.body_md like '%failed%' or c.body_md like '%token_revoked%' then raise exception 'problem_clears_card_updates_quietly: cleared bullet still there: %', c.body_md; end if;
  if c.title is distinct from 'beeper has not reported since ' || pg_temp.pt(t - interval '3 hours') then raise exception 'problem_clears_card_updates_quietly: title %', c.title; end if;
  select * into c from public.cards where key = 'warden:agent:cmg';
  if c.status is distinct from 'dismissed' or c.changed is distinct from false then raise exception 'problem_clears_card_updates_quietly: dismissed card is % changed=%', c.status, c.changed; end if;
  -- The cleared problem flapping back the same day is not news: it stays dismissed, as in 0007.
  insert into public.runs(source, started_at, finished_at, cards_upserted, error) values ('cmg', t, t + interval '1 minute', 0, 'HTTP 500');
  perform public.hq_warden(t + interval '2 minutes');
  select * into c from public.cards where key = 'warden:agent:cmg';
  if c.status is distinct from 'dismissed' or c.changed is distinct from false then raise exception 'problem_clears_card_updates_quietly: a flapping problem resurfaced the card: % changed=%', c.status, c.changed; end if;
  if c.title not like 'cmg: failed on its last run; has not reported since %' then raise exception 'problem_clears_card_updates_quietly: the returning problem is not on the card: %', c.title; end if;
  -- A kind not seen today is news: the card returns once.
  perform pg_temp.quiet('cmg', t - interval '10 hours');
  insert into public.runs(source, started_at, finished_at, cards_upserted, error) values ('cmg', t + interval '2 minutes', t + interval '3 minutes', 0, 'HTTP 500');
  perform public.hq_warden(t + interval '4 minutes');
  select * into c from public.cards where key = 'warden:agent:cmg';
  if c.status is distinct from 'new' or c.changed is distinct from true then raise exception 'problem_clears_card_updates_quietly: a new kind of problem stayed hidden: % changed=% %', c.status, c.changed, c.title; end if;
end $$;

do $$ declare t timestamptz := current_setting('hq.now')::timestamptz; begin
  if not pg_temp.run_case('all_clear_expires_card') then return; end if;
  perform pg_temp.stale('beeper', t); perform pg_temp.failing('beeper', t);
  perform public.hq_warden(t);
  update public.sources set last_ok_at = t where name = 'beeper';
  perform pg_temp.good_run('beeper', t);
  if public.hq_warden(t + interval '1 minute') <> 0 then raise exception 'all_clear_expires_card: warden still reports cards'; end if;
  if (select status from public.cards where key = 'warden:agent:beeper') is distinct from 'expired' then raise exception 'all_clear_expires_card: card is %', (select status from public.cards where key = 'warden:agent:beeper'); end if;
end $$;

do $$ declare t timestamptz := current_setting('hq.now')::timestamptz; c record; j jsonb; begin
  if not pg_temp.run_case('six_problems_title_capped_body_complete') then return; end if;
  -- Through the warden: the most one agent can have is five (never and stale exclude each other).
  perform pg_temp.five('beeper', t);
  perform public.hq_warden(t);
  select * into c from public.cards where key = 'warden:agent:beeper';
  if c.title is distinct from 'beeper: failed on its last run; started a run that never finished; has not reported since ' || pg_temp.pt(t - interval '3 hours') || ' and 2 more' then
    raise exception 'six_problems_title_capped_body_complete: five-problem title (%) %', char_length(c.title), c.title; end if;
  if pg_temp.bullets(c.body_md) <> 5 then raise exception 'six_problems_title_capped_body_complete: % bullets for five problems: %', pg_temp.bullets(c.body_md), c.body_md; end if;
  if c.body_md not ilike '%failed on its last run%started a run that never finished%has not reported since%found nothing in its last 3 runs%produced 90 cards in one run%' then
    raise exception 'six_problems_title_capped_body_complete: bullets out of order: %', c.body_md; end if;
  -- All six, straight into the card builder, in scrambled order.
  j := public.hq_warden_agent_card('beeper', jsonb_build_array(
    jsonb_build_object('check', 'spike',   'sentence', 'beeper produced 90 cards in one run', 'phrase', 'produced 90 cards in one run', 'detail', 'six', 'score', 0),
    jsonb_build_object('check', 'stale',   'sentence', 'beeper has not reported since Wed 09:23 PM', 'phrase', 'has not reported since Wed 09:23 PM', 'detail', 'four', 'score', 0),
    jsonb_build_object('check', 'failing', 'sentence', 'beeper failed on its last run', 'phrase', 'failed on its last run', 'detail', 'one', 'code', 'boom', 'score', 0),
    jsonb_build_object('check', 'quiet',   'sentence', 'beeper has found nothing in its last 3 runs', 'phrase', 'found nothing in its last 3 runs', 'detail', 'five', 'score', 0),
    jsonb_build_object('check', 'never',   'sentence', 'beeper is registered but has never reported', 'phrase', 'is registered but has never reported', 'detail', 'three', 'score', 0),
    jsonb_build_object('check', 'hung',    'sentence', 'beeper started a run that never finished', 'phrase', 'started a run that never finished', 'detail', 'two', 'score', 0)), '2026-11-09');
  if (j ->> 'title') is distinct from 'beeper: failed on its last run; started a run that never finished; is registered but has never reported and 3 more' then
    raise exception 'six_problems_title_capped_body_complete: six-problem title (%) %', char_length(j ->> 'title'), j ->> 'title'; end if;
  if pg_temp.bullets(j ->> 'body_md') <> 6 or (j ->> 'body_md') not like '%one%two%three%four%five%six%' then
    raise exception 'six_problems_title_capped_body_complete: six-problem body %', j ->> 'body_md'; end if;
  -- Under the cap, nothing is cut.
  j := public.hq_warden_agent_card('b', jsonb_build_array(
    jsonb_build_object('check', 'quiet', 'sentence', 'b has found nothing in its last 3 runs', 'phrase', 'found nothing in its last 3 runs', 'detail', 'x'),
    jsonb_build_object('check', 'hung', 'sentence', 'b started a run that never finished', 'phrase', 'started a run that never finished', 'detail', null)), '2026-11-09');
  if (j ->> 'title') is distinct from 'b: started a run that never finished; found nothing in its last 3 runs' or pg_temp.bullets(j ->> 'body_md') <> 2 then
    raise exception 'six_problems_title_capped_body_complete: short title or a null detail dropped a bullet: % / %', j ->> 'title', j ->> 'body_md'; end if;
end $$;

do $$ declare t timestamptz := current_setting('hq.now')::timestamptz; begin
  if not pg_temp.run_case('disabled_agent_no_card') then return; end if;
  perform pg_temp.stale('off', t); perform pg_temp.quiet('off', t);
  update public.sources set enabled = false where name = 'off';
  perform pg_temp.never('alsooff'); update public.sources set enabled = false where name = 'alsooff';
  perform pg_temp.stale('beeper', t);
  perform public.hq_warden(t);
  if exists (select 1 from public.cards where key like '%off%') then raise exception 'disabled_agent_no_card: %', (select string_agg(key, ', ') from public.cards where key like '%off%'); end if;
  if not exists (select 1 from public.cards where key = 'warden:agent:beeper') then raise exception 'disabled_agent_no_card: the warden did not run'; end if;
end $$;

do $$ declare t timestamptz := current_setting('hq.now')::timestamptz; begin
  if not pg_temp.run_case('score_is_highest_of_problems') then return; end if;
  update public.hq_settings set value = value || '{"scores": {"stale": 3, "failing": 7, "quiet": 5}}' where key = 'warden';
  perform pg_temp.stale('beeper', t); perform pg_temp.quiet('beeper', t); perform pg_temp.failing('beeper', t);
  perform pg_temp.stale('cmg', t);
  perform public.hq_warden(t);
  if (select score from public.cards where key = 'warden:agent:beeper') is distinct from 7 then raise exception 'score_is_highest_of_problems: three problems scored %', (select score from public.cards where key = 'warden:agent:beeper'); end if;
  if (select score from public.cards where key = 'warden:agent:cmg') is distinct from 3 then raise exception 'score_is_highest_of_problems: one problem scored %', (select score from public.cards where key = 'warden:agent:cmg'); end if;
  perform pg_temp.good_run('beeper', t);
  perform public.hq_warden(t + interval '1 minute');
  if (select score from public.cards where key = 'warden:agent:beeper') is distinct from 5 then raise exception 'score_is_highest_of_problems: after failing cleared it scored %', (select score from public.cards where key = 'warden:agent:beeper'); end if;
  -- A score that is not a number scores 0 and does not stop the tick.
  update public.hq_settings set value = value || '{"scores": {"stale": "high", "failing": 7}}' where key = 'warden';
  perform public.hq_warden(t + interval '90 seconds');
  if (select score from public.cards where key = 'warden:agent:cmg') is distinct from 0 then raise exception 'score_is_highest_of_problems: a bad score was not 0'; end if;
  -- Without the setting every check scores 0, as every warden card did before.
  update public.hq_settings set value = (select value from warden_cfg) where key = 'warden';
  perform public.hq_warden(t + interval '2 minutes');
  if (select score from public.cards where key = 'warden:agent:beeper') is distinct from 0 then raise exception 'score_is_highest_of_problems: default score is not 0'; end if;
end $$;

do $$ declare t timestamptz := current_setting('hq.now')::timestamptz; begin
  if not pg_temp.run_case('one_push_per_agent_card') then return; end if;
  perform pg_temp.stale('beeper', t);
  perform public.hq_warden(t);
  if (select count(*) from public.push_log where card_key = 'warden:agent:beeper' and channel = 'trigger') <> 1 then raise exception 'one_push_per_agent_card: a new card did not push once'; end if;
  perform pg_temp.failing('beeper', t); perform pg_temp.quiet('beeper', t);
  perform public.hq_warden(t + interval '1 minute');
  perform public.hq_warden(t + interval '2 minutes');
  if (select count(*) from public.push_log where channel = 'trigger') <> 1 then
    raise exception 'one_push_per_agent_card: % pushes for one agent: %', (select count(*) from public.push_log where channel = 'trigger'), (select string_agg(card_key, ', ') from public.push_log); end if;
end $$;

do $$ declare t timestamptz := current_setting('hq.now')::timestamptz; begin
  if not pg_temp.run_case('snoozed_card_stays_snoozed') then return; end if;
  perform pg_temp.stale('beeper', t);
  perform public.hq_warden(t);
  update public.cards set status = 'snoozed', snoozed_until = t + interval '1 day' where key = 'warden:agent:beeper';
  perform public.hq_warden(t + interval '1 minute');
  perform pg_temp.failing('beeper', t);
  perform public.hq_warden(t + interval '2 minutes');
  if (select status from public.cards where key = 'warden:agent:beeper') is distinct from 'snoozed' then raise exception 'snoozed_card_stays_snoozed: card is %', (select status from public.cards where key = 'warden:agent:beeper'); end if;
end $$;

do $$ declare t timestamptz := current_setting('hq.now')::timestamptz; k text[]; begin
  if not pg_temp.run_case('old_dismissals_carry_over') then return; end if;
  -- On the day of the change: what Yitzy dismissed today on an old per-check card stays dismissed.
  insert into public.cards(key, source, kind, bucket, title, status, fingerprint) values
    ('warden:stale:beeper', 'warden', 'alert', 'inputs', 'beeper has not reported since Mon 09:00 AM', 'dismissed', 'warden:stale:beeper:2026-11-09'),
    ('warden:quiet:beeper', 'warden', 'alert', 'inputs', 'beeper has found nothing in its last 3 runs', 'dismissed', 'warden:quiet:beeper:2026-11-09'),
    ('warden:failing:slack', 'warden', 'alert', 'inputs', 'slack failed on its last run', 'dismissed', 'warden:failing:slack:2026-11-09'),
    ('warden:stale:cmg', 'warden', 'alert', 'inputs', 'cmg has not reported since Sun 09:00 AM', 'dismissed', 'warden:stale:cmg:2026-11-08');
  perform pg_temp.stale('beeper', t); perform pg_temp.quiet('beeper', t);   -- both dismissed today: stays dismissed
  perform pg_temp.failing('slack', t); perform pg_temp.hung('slack', t);    -- hung is new: shows
  perform pg_temp.stale('cmg', t);                                         -- dismissed yesterday: shows
  perform public.hq_warden(t);
  select array_agg(key || '=' || status order by key) into k from public.cards where key like 'warden:agent:%';
  if k is distinct from array['warden:agent:beeper=dismissed', 'warden:agent:cmg=new', 'warden:agent:slack=new'] then raise exception 'old_dismissals_carry_over: %', k; end if;
  -- And a new kind of problem still brings the carried card back once.
  perform pg_temp.failing('beeper', t);
  perform public.hq_warden(t + interval '1 minute');
  if (select status || ' ' || changed from public.cards where key = 'warden:agent:beeper') is distinct from 'new true' then raise exception 'old_dismissals_carry_over: the carried card did not return for a new problem'; end if;
end $$;

-- Scheduling: without pg_cron it says so; with it (two overloads, like the real one) it schedules once.
do $$ begin
  if public.hq_has_function('cron', 'schedule') then raise exception 'this suite expects a database without pg_cron'; end if;
  if public.hq_schedule_warden() <> 'no_pg_cron' then raise exception 'missing pg_cron not reported'; end if;
end $$;
create schema cron;
create table cron.job (jobname text primary key, schedule text, command text);
create function cron.schedule(job_name text, schedule text, command text) returns bigint language sql as
  $$ insert into cron.job values (job_name, schedule, command) on conflict (jobname) do update set schedule = excluded.schedule, command = excluded.command returning 1::bigint $$;
create function cron.schedule(schedule text, command text) returns bigint language sql as $$ select 0::bigint $$;
do $$ declare j record; begin
  if public.hq_schedule_warden() <> 'scheduled' or public.hq_schedule_warden() <> 'scheduled' then raise exception 'scheduling failed with an overloaded cron.schedule'; end if;
  if (select count(*) from cron.job) <> 1 then raise exception 'scheduling twice made % jobs', (select count(*) from cron.job); end if;
  select * into j from cron.job;
  if j.jobname <> 'hq-warden' or j.schedule <> '*/30 * * * *' or j.command <> 'select public.hq_warden()' then raise exception 'wrong job: %', row_to_json(j); end if;
end $$;
drop function cron.schedule(text, text, text);
create function cron.schedule(job_name text, schedule text, command text) returns bigint language plpgsql as $$ begin raise exception 'cron is broken'; end $$;
do $$ begin if public.hq_schedule_warden() not like 'error:%' then raise exception 'a scheduling failure was not reported'; end if; end $$;

set local role authenticated;
select set_config('request.jwt.claims', '{"email":"owner@test.invalid","role":"authenticated"}', true);
do $$ begin begin perform public.hq_warden(); raise exception 'the browser could run the warden'; exception when insufficient_privilege then null; end; end $$;
do $$ begin begin perform public.hq_warden_agent_card('x', '[]', 'd', '{}'); raise exception 'the browser could run the card builder'; exception when insufficient_privilege then null; end; end $$;
reset role;
select 'warden ok' as result;
rollback;
