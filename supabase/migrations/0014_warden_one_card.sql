-- One warden card per agent (#158). Decisions: D-015, D-047, D-024, and the #158 entry.
-- What the warden checks, and when, is exactly 0007: the same six per-agent checks with the same
-- thresholds, and the same three whole-system alerts with their old keys, titles and behavior.
-- Only how the per-agent findings become cards changes: every problem an agent has lands on one
-- card, warden:agent:<name>, one bullet per problem. Old per-check cards (warden:stale:<name> and the
-- other five shapes) are not rewritten: the first tick stops producing those keys, so the existing
-- expiry rule expires them while the per-agent cards appear in the same tick.

-- ---------- the card for one agent, from its problems (pure: no table reads) ----------
-- p_problems: [{check, sentence, phrase, detail, code?, score}], any order. p_seen: the checks this
-- card already carried earlier the same Pacific day. Returns key, title, body_md, score, checks (the
-- sorted check names now) and seen and fingerprint (from every check seen today, now included).
create function public.hq_warden_agent_card(p_name text, p_problems jsonb, p_day text, p_seen text[] default '{}') returns jsonb
language plpgsql immutable set search_path = '' as $$
declare
  ord constant text[] := array['failing', 'hung', 'never', 'stale', 'quiet', 'spike'];
  ps text[]; sentences text[]; bullets text[]; checks text[]; seen text[]; score numeric;
  n int; k int; title text; suffix text;
begin
  select array_agg(p ->> 'phrase' order by array_position(ord, p ->> 'check')),
         array_agg(p ->> 'sentence' order by array_position(ord, p ->> 'check')),
         -- One line per bullet: the page's Markdown keeps a list item to one line, and a code
         -- block (the failing run's error) sits right under its bullet.
         array_agg('- **' || upper(left(p ->> 'phrase', 1)) || substr(p ->> 'phrase', 2) || '.** ' || coalesce(p ->> 'detail', '')
                   || coalesce(E'\n```\n' || (p ->> 'code') || E'\n```', '')
                   order by array_position(ord, p ->> 'check')),
         array_agg(p ->> 'check' order by p ->> 'check'),
         max(coalesce((p ->> 'score')::numeric, 0))
    into ps, sentences, bullets, checks, score
    from jsonb_array_elements(p_problems) p;
  n := coalesce(array_length(ps, 1), 0);
  select coalesce(array_agg(distinct x order by x), '{}') into seen from unnest(coalesce(p_seen, '{}') || checks) x;

  if n = 1 then
    title := left(sentences[1], 300);                         -- today's sentence, as 0007 wrote it
  else
    title := p_name || ': ' || array_to_string(ps, '; ');
    if char_length(title) > 140 then
      -- Cut at a phrase boundary: keep as many phrases as fit with " and N more" after them.
      k := n - 1;
      loop
        suffix := ' and ' || (n - k) || ' more';
        title := p_name || ': ' || array_to_string(ps[1:k], '; ') || suffix;
        exit when char_length(title) <= 140 or k = 1;
        k := k - 1;
      end loop;
      if char_length(title) > 140 then                        -- a name too long for even one phrase
        title := left(p_name || ': ' || ps[1], 140 - char_length(suffix)) || suffix;
      end if;
    end if;
  end if;

  return jsonb_build_object(
    'key', 'warden:agent:' || p_name,
    'title', title,
    'body_md', array_to_string(bullets, E'\n'),
    'score', score,
    'checks', to_jsonb(checks),
    'seen', to_jsonb(seen),
    -- The sorted set of checks plus what every check put in its fingerprint before (its key and the
    -- Pacific day). The set is every check seen on this card today, so a problem that clears leaves
    -- the fingerprint as it was (the card updates quietly), a problem that flaps back the same day
    -- stays dismissed as it did in 0007, and a new kind of problem changes it: the card returns once
    -- (D-024). The next day it starts again from the problems that hold.
    'fingerprint', 'warden:agent:' || p_name || ':' || array_to_string(seen, ',') || ':' || p_day);
end $$;
revoke all on function public.hq_warden_agent_card(text, jsonb, text, text[]) from public, anon, authenticated, service_role;

-- ---------- the warden ----------
create or replace function public.hq_warden(p_now timestamptz default now()) returns int
language plpgsql set search_path = '' as $$
declare
  cfg jsonb := coalesce((select value from public.hq_settings where key = 'warden'), '{}'::jsonb);
  stale_factor   numeric := coalesce((cfg ->> 'stale_factor')::numeric, 1.5);
  pending_min    int := coalesce((cfg ->> 'pending_action_minutes')::int, 60);
  revising_min   int := coalesce((cfg ->> 'revising_minutes')::int, 15);
  hung_min       int := coalesce((cfg ->> 'hung_run_minutes')::int, 30);
  quiet_runs     int := coalesce((cfg ->> 'quiet_runs')::int, 3);
  spike_factor   numeric := coalesce((cfg ->> 'spike_factor')::numeric, 3);
  spike_min      int := coalesce((cfg ->> 'spike_min_cards')::int, 20);
  spike_hist     int := coalesce((cfg ->> 'spike_min_history')::int, 5);
  -- A per-check score boost, {"stale": 3, ...}. Absent, every check scores 0, as every warden card did before.
  scores         jsonb := coalesce(cfg -> 'scores', '{}'::jsonb);
  day            text := to_char(p_now at time zone 'America/Los_Angeles', 'YYYY-MM-DD');
  f record; ag record; card jsonb; old_fp text; m text[]; carried boolean;
  n int := 0; keys text[] := '{}'; started timestamptz := clock_timestamp();
begin
  -- ---- per agent: the six checks of 0007, same conditions, grouped into one card per agent ----
  for ag in
    with problems as (
      -- 1. A source that stopped reporting (this is also how a dead box shows up).
      select s.name as agent, 'stale' as chk,
             'has not reported since ' || to_char(s.last_ok_at at time zone 'America/Los_Angeles', 'Dy HH12:MI AM') as phrase,
             'has not reported since ' || to_char(s.last_ok_at at time zone 'America/Los_Angeles', 'Dy HH12:MI AM') as tail,
             'Expected every ' || s.expected_interval || '. Last good run was ' || to_char(s.last_ok_at at time zone 'America/Los_Angeles', 'Mon DD HH12:MI AM')
               || ' Pacific. Runs on: ' || s.runs_on || '. If several sources that run on the box are stale at once, the box is off or offline.' as detail,
             null::text as code
        from public.sources s
       where s.enabled and s.name <> 'warden' and s.last_ok_at is not null
         and s.last_ok_at + s.expected_interval * stale_factor < p_now
      union all
      select s.name, 'never', 'is registered but has never reported', 'is registered but has never reported',
             'It is enabled with an expected interval of ' || s.expected_interval || ' and no successful run on record.', null
        from public.sources s
       where s.enabled and s.name <> 'warden' and s.last_ok_at is null
      union all
      -- 2. The latest finished run of a source failed.
      select r.source, 'failing', 'failed on its last run', 'failed on its last run', 'Error:', left(r.error, 400)
        from (select distinct on (source) source, error from public.runs where finished_at is not null order by source, started_at desc) r
       where r.error is not null and r.source <> 'warden'
      union all
      -- 3. A run that started and never finished.
      select r.source, 'hung', 'started a run that never finished', 'started a run that never finished',
             'Started ' || to_char(r.started_at at time zone 'America/Los_Angeles', 'Dy HH12:MI AM') || ' Pacific and has not reported back.', null
        from (select distinct on (source) source, started_at, finished_at from public.runs order by source, started_at desc) r
       where r.finished_at is null and r.started_at < p_now - make_interval(mins => hung_min)
      union all
      -- 4. A collector that keeps running and finds nothing (a broken parser looks exactly like a quiet day).
      select q.source, 'quiet', 'found nothing in its last ' || quiet_runs || ' runs', 'has found nothing in its last ' || quiet_runs || ' runs',
             'It runs and finishes without error but upserts zero cards. Check the login, the selector, or the source itself.', null
        from (select source, count(*) as c, sum(coalesce(cards_upserted, 0)) as total
                from (select source, cards_upserted, row_number() over (partition by source order by started_at desc) as rn
                        from public.runs where finished_at is not null and error is null) x
               where rn <= quiet_runs group by source) q
        join public.sources s on s.name = q.source and s.enabled
       where q.c = quiet_runs and q.total = 0 and q.source not in ('warden', 'reviser') and q.source not like 'executor%'
      union all
      -- 5. A sudden flood of cards (usually a parser that lost its dedupe key).
      select l.source, 'spike', 'produced ' || l.cards_upserted || ' cards in one run', 'produced ' || l.cards_upserted || ' cards in one run',
             'Its usual run produces about ' || round(h.med) || '. If the cards look duplicated, the collector lost its stable key.', null
        from (select distinct on (source) source, cards_upserted, started_at from public.runs where finished_at is not null order by source, started_at desc) l
        join lateral (select percentile_cont(0.5) within group (order by coalesce(r.cards_upserted, 0)) as med, count(*) as c
                        from public.runs r where r.source = l.source and r.finished_at is not null
                         and r.started_at < l.started_at and r.started_at > p_now - interval '7 days') h on true
       where l.cards_upserted >= spike_min and h.c >= spike_hist and l.cards_upserted > greatest(h.med, 1) * spike_factor
    )
    select agent, jsonb_agg(jsonb_build_object('check', chk, 'phrase', phrase, 'sentence', agent || ' ' || tail, 'detail', detail,
                                               'code', code,
                                               'score', case when jsonb_typeof(scores -> chk) = 'number' then (scores ->> chk)::numeric else 0 end)) as problems
      from problems group by agent order by agent
  loop
    -- The checks this card carried earlier today are the middle of its fingerprint (the name may hold
    -- colons, so read from the end). The fingerprint, not raw, because hq_upsert_card keeps it
    -- current even while a card is revising.
    select c.fingerprint into old_fp from public.cards c where c.key = 'warden:agent:' || ag.agent;
    m := regexp_match(old_fp, ':([a-z,]*):([0-9]{4}-[0-9]{2}-[0-9]{2})$');
    card := public.hq_warden_agent_card(ag.agent, ag.problems, day,
                                        case when m[2] = day then string_to_array(m[1], ',') else '{}' end);
    -- Moving from 0007's keys: a problem Yitzy already dismissed today on its old per-check card
    -- stays dismissed on the new card. Only a brand new card on the day of the change can match.
    carried := old_fp is null and not exists (
      select 1 from jsonb_array_elements_text(card -> 'checks') chk
       where not exists (select 1 from public.cards o
                          where o.key = 'warden:' || chk || ':' || ag.agent and o.status = 'dismissed'
                            and o.fingerprint = 'warden:' || chk || ':' || ag.agent || ':' || day));
    perform public.hq_upsert_card(jsonb_build_object(
      'key', card ->> 'key', 'source', 'warden', 'bucket', 'inputs', 'kind', 'alert',
      'title', card ->> 'title', 'body_md', card ->> 'body_md', 'score', (card ->> 'score')::numeric,
      'fingerprint', card ->> 'fingerprint',
      'raw', jsonb_build_object('checks', card -> 'checks', 'seen', card -> 'seen', 'day', day)));
    if carried then update public.cards set status = 'dismissed' where key = card ->> 'key'; end if;
    -- A problem that was fixed and came back the same day must be seen again.
    update public.cards set status = 'new', changed = true, changed_at = now() where key = card ->> 'key' and status = 'expired';
    keys := keys || (card ->> 'key'); n := n + 1;
  end loop;

  -- ---- whole-system alerts: unchanged from 0007 ----
  for f in
    -- 6. Approved work nobody executed.
    select 'warden:actions:pending' as key, count(*) || ' approved ' || case when count(*) = 1 then 'action has' else 'actions have' end || ' not been carried out' as title,
           'Oldest was approved ' || to_char(min(a.created_at) at time zone 'America/Los_Angeles', 'Dy HH12:MI AM') || ' Pacific. Types: '
             || string_agg(distinct a.type, ', ') || E'.\n\nNo executor picked them up. See docs/hq/RUNBOOKS/wake.md.' as body
      from public.actions a
     where a.status in ('pending', 'claimed') and a.created_at < p_now - make_interval(mins => pending_min)
    having count(*) > 0
    union all
    -- 7. Cards sent back for a rewrite that never came back.
    select 'warden:revising:stuck', count(*) || case when count(*) = 1 then ' card is' else ' cards are' end || ' still waiting for a rewrite',
           E'Sent back and not returned:\n\n' || string_agg('- ' || c.title, E'\n' order by c.updated_at)
             || E'\n\nThe reviser did not run or failed. Open the card list and use Undo, or run the reviser by hand.'
      from public.cards c
     where c.status = 'revising' and c.updated_at < p_now - make_interval(mins => revising_min)
    having count(*) > 0
    union all
    -- 8. The wake trigger is not getting through.
    select 'warden:wake:' || w.status, 'Wake signals are not reaching the agents (' || w.status || ')',
           count(*) || ' in the last hour. ' || coalesce('Last detail: ' || max(w.detail) || '. ', '') || 'See docs/hq/RUNBOOKS/wake.md.'
      from public.wakes w
     where w.created_at > p_now - interval '1 hour' and w.status in ('error', 'no_token', 'no_pg_net')
     group by w.status
  loop
    -- The day is part of the fingerprint: a dismissed alert stays quiet today and returns tomorrow if still true.
    perform public.hq_upsert_card(jsonb_build_object(
      'key', f.key, 'source', 'warden', 'bucket', 'inputs', 'kind', 'alert', 'title', left(f.title, 300), 'body_md', f.body,
      'fingerprint', f.key || ':' || day));
    update public.cards set status = 'new', changed = true, changed_at = now() where key = f.key and status = 'expired';
    keys := keys || f.key; n := n + 1;
  end loop;

  -- A problem that went away takes its alert with it (this also retires the old per-check keys).
  update public.cards set status = 'expired'
   where source = 'warden' and status in ('new', 'snoozed') and not (key = any(keys));

  -- The warden reports like any other source, and keeps its own history short.
  insert into public.sources(name, expected_interval, runs_on, last_ok_at) values ('warden', interval '30 minutes', 'hosted', p_now)
    on conflict (name) do update set last_ok_at = excluded.last_ok_at;
  insert into public.runs(source, started_at, finished_at, cards_upserted, host) values ('warden', started, clock_timestamp(), n, 'database');
  delete from public.runs where source = 'warden' and started_at < now() - interval '7 days';
  return n;
end $$;
revoke all on function public.hq_warden(timestamptz) from public, anon, authenticated, service_role;
