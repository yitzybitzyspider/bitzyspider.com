-- Past-due Inputs cards leave the deck (#147, D-085, D-086, F-040). On 2026-12-12 overdue cards, which
-- hq_urgency scores highest, held all five capped Inputs slots and hid about 18 live cards.
-- A job posting (a key prefix listed in hq_settings past_due) leaves at its deadline; any other Inputs card
-- leaves grace_hours after it. Two layers share one predicate, hq_past_due: today_deck hides a card the
-- moment it qualifies, and hq_expire_past_due() marks it expired every 30 minutes. Expired cards stay in the database.

insert into public.hq_settings(key, value) values
  ('past_due', '{"at_deadline_key_prefixes": ["cmg:posting:"], "grace_hours": 48}')
on conflict (key) do nothing;

-- The setting, checked. Null when it is missing or malformed, and then nothing is past due.
-- grace_hours is capped at ten years (87600): the owner can edit settings from the browser, and a larger
-- number would overflow the interval and make the deck itself fail to load.
-- Nested case so the array is only walked once it is known to be an array.
create function public.hq_past_due_config() returns jsonb
language sql stable set search_path = '' as $$
  select case when jsonb_typeof(v -> 'at_deadline_key_prefixes') = 'array' and jsonb_typeof(v -> 'grace_hours') = 'number' then
           case when (v ->> 'grace_hours')::numeric between 0 and 87600
                 and not exists (select 1 from jsonb_array_elements(v -> 'at_deadline_key_prefixes') e
                                  where jsonb_typeof(e) <> 'string' or e #>> '{}' = '')
                then v end
         end
    from (select (select value from public.hq_settings where key = 'past_due') as v) s
$$;

-- The one rule. True for a card that is live on the deck (new, or its snooze has ended), sits in Inputs,
-- is not pinned, has a due date, has not been moved past stage `found` in the job pipeline, and has reached
-- its limit: the deadline itself for a posting, due_at + grace_hours for anything else. The limit is inclusive.
-- cfg is hq_past_due_config(), read once by the caller rather than once per card.
create function public.hq_past_due(c public.cards, at timestamptz, cfg jsonb) returns boolean
language sql stable set search_path = '' as $$
  select coalesce(
           cfg is not null
       and (c.status = 'new' or (c.status = 'snoozed' and c.snoozed_until <= at))
       and c.bucket = 'inputs'
       and c.kind not in ('alert', 'plan')
       and c.due_at is not null
       and coalesce(public.hq_job_stage_rank(c.raw ->> 'stage'), 1) <= 1
       and c.due_at + case when exists (select 1 from jsonb_array_elements_text(cfg -> 'at_deadline_key_prefixes') p
                                          where starts_with(c.key, p))
                           then interval '0 seconds'
                           else (cfg ->> 'grace_hours')::float8 * interval '1 hour' end <= at,
         false)
$$;

-- Layer 2: the tick. Returns how many cards it expired. A second call at the same time returns 0.
create function public.hq_expire_past_due(at timestamptz default now()) returns integer
language plpgsql set search_path = '' as $$
declare n integer; cfg jsonb := public.hq_past_due_config();
begin
  if cfg is null then
    raise notice 'hq_expire_past_due: hq_settings past_due is missing or malformed, nothing expired (want an object with at_deadline_key_prefixes, an array of non-empty text, and grace_hours, a number from 0 to 87600)';
    return 0;
  end if;
  update public.cards c set status = 'expired' where public.hq_past_due(c, at, cfg);
  get diagnostics n = row_count;
  return n;
end $$;

-- The browser reads the deck through the predicate, so it may run the predicate and nothing more.
revoke all on function public.hq_past_due_config() from public, anon;
revoke all on function public.hq_past_due(public.cards, timestamptz, jsonb) from public, anon;
grant execute on function public.hq_past_due_config(), public.hq_past_due(public.cards, timestamptz, jsonb) to authenticated, service_role;
revoke all on function public.hq_expire_past_due(timestamptz) from public, anon, authenticated, service_role;

-- Layer 1: today_deck leaves a past-due card out before the Inputs rank is computed, so it takes no slot.
-- New last column `overdue`: the due time has passed and the card is still shown (inside its grace).
create or replace view public.today_deck with (security_invoker = true) as
  with live as (
    select c.*,
           public.hq_score(c.bucket, c.due_at, c.score) as live_score,
           (c.kind in ('alert','plan'))                 as pinned
    from public.cards c
    cross join (select public.hq_past_due_config() as cfg) pd
    where (c.status = 'new' or (c.status = 'snoozed' and c.snoozed_until <= now()))
      -- The guard only skips rows the predicate rejects anyway (it cannot be inlined), so cards outside
      -- Inputs never pay for the call. The rule itself is hq_past_due alone.
      and not (c.bucket = 'inputs' and c.kind not in ('alert','plan') and c.due_at is not null and public.hq_past_due(c, now(), pd.cfg))
  ), ranked as (
    select live.*,
           case when bucket = 'inputs' and not pinned
                then row_number() over (partition by (bucket = 'inputs' and not pinned)
                                        order by live_score desc, due_at nulls last, id) end as inputs_rank
    from live
  )
  select ranked.*, coalesce(ranked.due_at < now(), false) as overdue
  from ranked
  where inputs_rank is null
     or inputs_rank <= coalesce((select (value #>> '{}')::int from public.hq_settings where key = 'inputs_cap'), 5)
  order by pinned desc, live_score desc, due_at nulls last, id;
revoke all on public.today_deck from anon;
grant select on public.today_deck to authenticated;

-- Same schedule and mechanism as the warden (0007, 0008): pg_cron every 30 minutes, and a missing cron is not an error.
create function public.hq_schedule_past_due() returns text
language plpgsql set search_path = '' as $$
begin
  if not public.hq_has_function('cron', 'schedule') then return 'no_pg_cron'; end if;
  execute 'select cron.schedule($1, $2, $3)' using 'hq-past-due', '*/30 * * * *', 'select public.hq_expire_past_due()';
  return 'scheduled';
exception when others then
  return 'error: ' || left(sqlerrm, 200);
end $$;
revoke all on function public.hq_schedule_past_due() from public, anon, authenticated, service_role;

do $$ begin raise notice 'hq-past-due: %', public.hq_schedule_past_due(); end $$;
