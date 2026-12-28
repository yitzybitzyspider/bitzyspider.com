-- Past-due Inputs cards (#147, D-082, D-083): the deck hides them, hq_expire_past_due() expires them.
-- Every case uses one fixed time: now() is constant inside this transaction, and the function gets it as `at`.
-- Run as a privileged role; rolls back. Returns 'past_due ok'.
begin;
delete from public.actions; delete from public.revisions; delete from public.cards;
update public.hq_settings set value = '{"startup":5,"hackathon":4,"community":3,"inputs":2,"other":1}' where key = 'bucket_weights';
update public.hq_settings set value = '50' where key = 'inputs_cap';   -- the cap is case 8's subject, not these
update public.hq_settings set value = '{"at_deadline_key_prefixes": ["cmg:posting:"], "grace_hours": 48}' where key = 'past_due';

-- Helpers for this transaction only (pg_temp, gone at rollback).
create function pg_temp.on_deck(k text) returns boolean language sql stable as $f$ select exists (select 1 from public.today_deck where key = k) $f$;
create function pg_temp.overdue(k text) returns boolean language sql stable as $f$ select coalesce((select overdue from public.today_deck where key = k), false) $f$;
create function pg_temp.st(k text) returns text language sql stable as $f$ select status from public.cards where key = k $f$;

do $$ declare t timestamptz := now(); n int; ks text[]; c record; begin
  if (select count(*) from public.hq_settings where key = 'past_due') <> 1 then raise exception 'setting_seeded: migration did not insert the past_due setting'; end if;

  insert into public.cards(key, source, bucket, kind, title, due_at, status, snoozed_until, raw, fingerprint, created_at) values
    -- 1 posting_at_deadline, plus a posting due exactly now (the deadline has come: it goes)
    ('cmg:posting:1',  'cmg',    'inputs',    'approve', 'posting just past',  t - interval '1 second',  'new', null, '{"stage":"found"}', 'f1', t),
    ('cmg:posting:0',  'cmg',    'inputs',    'approve', 'posting due now',    t,                        'new', null, '{}',                'f1', t),
    -- 2 posting_before_deadline
    ('cmg:posting:2',  'cmg',    'inputs',    'approve', 'posting open',       t + interval '1 second',  'new', null, '{"stage":"found"}', 'f1', t),
    -- 3 other_inside_grace, plus an other card due exactly now
    ('canvas:1',       'canvas', 'inputs',    'do',      'inside grace',       t - interval '47 hours 59 minutes', 'new', null, '{}',      'f1', t),
    ('canvas:0',       'canvas', 'inputs',    'do',      'other due now',      t,                        'new', null, '{}',                'f1', t),
    -- 4 other_at_grace_boundary
    ('canvas:2',       'canvas', 'inputs',    'do',      'grace boundary',     t - interval '48 hours',  'new', null, '{}',                'f1', t),
    -- 5 no_due_date
    ('manual:x',       'manual', 'inputs',    'todo',    'no due date',        null,                     'new', null, '{}',                'f1', t - interval '90 days'),
    -- 6 other_buckets_untouched
    ('st:old',         't',      'startup',   'do',      'old startup',        t - interval '30 days',   'new', null, '{}',                'f1', t),
    ('co:old',         't',      'community', 'do',      'old community',      t - interval '30 days',   'new', null, '{}',                'f1', t),
    -- 7 pinned_untouched
    ('warden:x',       'warden', 'inputs',    'alert',   'old alert',          t - interval '30 days',   'new', null, '{}',                'f1', t),
    ('plan:x',         'plan',   'inputs',    'plan',    'old plan',           t - interval '30 days',   'new', null, '{}',                'f1', t),
    -- 10 snoozed: still snoozed past `at`, and a snooze that ended on a card past its limit
    ('canvas:sn1',     'canvas', 'inputs',    'do',      'still snoozed',      t - interval '30 days',   'snoozed', t + interval '1 hour', '{}', 'f1', t),
    ('canvas:sn2',     'canvas', 'inputs',    'do',      'snooze over',        t - interval '30 days',   'snoozed', t - interval '1 hour', '{}', 'f1', t),
    -- 15 pipeline_posting_kept
    ('cmg:posting:9',  'cmg',    'inputs',    'approve', 'drafted posting',    t - interval '1 day',     'new', null, '{"stage":"drafted"}', 'f1', t),
    ('cmg:posting:8',  'cmg',    'inputs',    'approve', 'applied posting',    t - interval '5 days',    'new', null, '{"stage":"applied"}', 'f1', t),
    -- 17 status_others_untouched
    ('canvas:dis',     'canvas', 'inputs',    'do',      'dismissed',          t - interval '30 days',   'dismissed', null, '{}',          'f1', t),
    ('canvas:done',    'canvas', 'inputs',    'do',      'done',               t - interval '30 days',   'done',      null, '{}',          'f1', t),
    ('canvas:app',     'canvas', 'inputs',    'do',      'approved',           t - interval '30 days',   'approved',  null, '{}',          'f1', t),
    ('canvas:rev',     'canvas', 'inputs',    'do',      'revising',           t - interval '30 days',   'revising',  null, '{}',          'f1', t);

  -- Layer 1: the deck leaves out what qualifies, before any tick.
  if pg_temp.on_deck('cmg:posting:1') or pg_temp.on_deck('cmg:posting:0') then raise exception 'posting_at_deadline: a posting past its deadline is on the deck'; end if;
  if not pg_temp.on_deck('cmg:posting:2') or pg_temp.overdue('cmg:posting:2') then raise exception 'posting_before_deadline: missing from the deck or marked overdue'; end if;
  if not pg_temp.on_deck('canvas:1') or not pg_temp.overdue('canvas:1') then raise exception 'other_inside_grace: missing from the deck or not marked overdue'; end if;
  if not pg_temp.on_deck('canvas:0') or pg_temp.overdue('canvas:0') then raise exception 'other_inside_grace: a card due exactly now is missing or marked overdue'; end if;
  if pg_temp.on_deck('canvas:2') then raise exception 'other_at_grace_boundary: a card exactly 48 hours late is on the deck'; end if;
  if not pg_temp.on_deck('manual:x') then raise exception 'no_due_date: missing from the deck'; end if;
  if not (pg_temp.on_deck('st:old') and pg_temp.on_deck('co:old')) then raise exception 'other_buckets_untouched: an old startup or community card left the deck'; end if;
  if not (pg_temp.on_deck('warden:x') and pg_temp.on_deck('plan:x')) then raise exception 'pinned_untouched: an old alert or plan left the deck'; end if;
  if pg_temp.on_deck('canvas:sn1') or pg_temp.on_deck('canvas:sn2') then raise exception 'snoozed: a snoozed or past-limit card is on the deck'; end if;
  if not (pg_temp.on_deck('cmg:posting:9') and pg_temp.on_deck('cmg:posting:8')) then raise exception 'pipeline_posting_kept: a drafted or applied posting left the deck'; end if;
  if (select count(*) from public.today_deck) <> 10 then raise exception 'deck: wanted 10 cards, got %', (select count(*) from public.today_deck); end if;
  if (select pg_typeof(overdue)::text from public.today_deck limit 1) <> 'boolean' then raise exception 'deck: overdue is not a boolean'; end if;

  -- Layer 2: the function expires exactly those, and says how many.
  n := public.hq_expire_past_due(t);
  if pg_temp.st('cmg:posting:1') <> 'expired' or pg_temp.st('cmg:posting:0') <> 'expired' then raise exception 'posting_at_deadline: not expired'; end if;
  if pg_temp.st('cmg:posting:2') <> 'new' then raise exception 'posting_before_deadline: expired before its deadline'; end if;
  if pg_temp.st('canvas:1') <> 'new' or pg_temp.st('canvas:0') <> 'new' then raise exception 'other_inside_grace: expired inside the grace'; end if;
  if pg_temp.st('canvas:2') <> 'expired' then raise exception 'other_at_grace_boundary: not expired at exactly 48 hours'; end if;
  if pg_temp.st('manual:x') <> 'new' then raise exception 'no_due_date: expired'; end if;
  if pg_temp.st('st:old') <> 'new' or pg_temp.st('co:old') <> 'new' then raise exception 'other_buckets_untouched: expired'; end if;
  if pg_temp.st('warden:x') <> 'new' or pg_temp.st('plan:x') <> 'new' then raise exception 'pinned_untouched: expired'; end if;
  if pg_temp.st('canvas:sn1') <> 'snoozed' then raise exception 'snoozed: a card still snoozed past at was touched'; end if;
  if pg_temp.st('canvas:sn2') <> 'expired' then raise exception 'snoozed: a card whose snooze ended past its limit was not expired'; end if;
  if pg_temp.st('cmg:posting:9') <> 'new' or pg_temp.st('cmg:posting:8') <> 'new' then raise exception 'pipeline_posting_kept: a posting past stage found was expired'; end if;
  select array_agg(key || '=' || status order by key) into ks from public.cards where key in ('canvas:dis','canvas:done','canvas:app','canvas:rev');
  if ks is distinct from array['canvas:app=approved','canvas:dis=dismissed','canvas:done=done','canvas:rev=revising'] then raise exception 'status_others_untouched: %', ks; end if;
  if n <> 4 then raise exception 'expire count: expected 4 expired, got %', n; end if;
  if (select count(*) from public.today_deck) <> 10 then raise exception 'deck: changed across the tick'; end if;

  -- idempotent: a second call expires nothing and touches no row.
  alter table public.cards disable trigger cards_touch;
  update public.cards set updated_at = t - interval '1 day';
  alter table public.cards enable trigger cards_touch;
  n := public.hq_expire_past_due(t);
  if n <> 0 then raise exception 'idempotent: second call expired %', n; end if;
  if exists (select 1 from public.cards where updated_at <> t - interval '1 day') then raise exception 'idempotent: second call touched rows'; end if;

  -- same_fingerprint_stays_expired (D-024)
  perform public.hq_upsert_card(jsonb_build_object('key','canvas:2','source','canvas','bucket','inputs','title','grace boundary','due_at', t - interval '48 hours','fingerprint','f1'));
  if pg_temp.st('canvas:2') <> 'expired' then raise exception 'same_fingerprint_stays_expired: refresh revived it'; end if;

  -- new_fingerprint_future_due: back as new, on the deck, changed
  perform public.hq_upsert_card(jsonb_build_object('key','cmg:posting:1','source','cmg','bucket','inputs','kind','approve','title','posting extended','due_at', t + interval '2 days','fingerprint','f2'));
  select * into c from public.cards where key = 'cmg:posting:1';
  if c.status <> 'new' or not c.changed then raise exception 'new_fingerprint_future_due: not back as new and changed (% %)', c.status, c.changed; end if;
  if not pg_temp.on_deck('cmg:posting:1') or pg_temp.overdue('cmg:posting:1') then raise exception 'new_fingerprint_future_due: not on the deck'; end if;

  -- new_fingerprint_still_past: new at once, hidden at once, expired again on the next call
  perform public.hq_upsert_card(jsonb_build_object('key','cmg:posting:0','source','cmg','bucket','inputs','kind','approve','title','posting edited','due_at', t - interval '1 hour','fingerprint','f2'));
  if pg_temp.st('cmg:posting:0') <> 'new' then raise exception 'new_fingerprint_still_past: not back as new'; end if;
  if pg_temp.on_deck('cmg:posting:0') then raise exception 'new_fingerprint_still_past: shown after the refresh'; end if;
  n := public.hq_expire_past_due(t);
  if n <> 1 or pg_temp.st('cmg:posting:0') <> 'expired' then raise exception 'new_fingerprint_still_past: not expired again (n = %)', n; end if;
end $$;

-- frees_slots: five expired-eligible cards with high boosts, six live ones; the deck shows the top five live.
do $$ declare t timestamptz := now(); n int; ks text[]; begin
  delete from public.cards;
  update public.hq_settings set value = '5' where key = 'inputs_cap';
  insert into public.cards(key, source, bucket, title, due_at, score)
    select 'canvas:old' || g, 'canvas', 'inputs', 'old ' || g, t - interval '3 days', 10 from generate_series(1, 5) g;
  insert into public.cards(key, source, bucket, title, due_at, score)
    select 'canvas:live' || g, 'canvas', 'inputs', 'live ' || g, null, g from generate_series(1, 6) g;
  select array_agg(key) into ks from public.today_deck where bucket = 'inputs' and not pinned;   -- view order
  if ks is distinct from array['canvas:live6','canvas:live5','canvas:live4','canvas:live3','canvas:live2'] then
    raise exception 'frees_slots: past-due cards take Inputs slots, or the order is wrong: %', ks; end if;
  n := public.hq_expire_past_due(t);
  if n <> 5 then raise exception 'frees_slots: expired %, wanted 5', n; end if;
  select array_agg(key) into ks from public.today_deck where bucket = 'inputs' and not pinned;
  if ks is distinct from array['canvas:live6','canvas:live5','canvas:live4','canvas:live3','canvas:live2'] then raise exception 'frees_slots: deck after the tick wrong: %', ks; end if;
end $$;

-- setting_missing and setting_malformed: nothing expires, nothing is hidden, no error. Then the numbers come from the setting.
do $$ declare t timestamptz := now(); n int; bad jsonb; begin
  delete from public.cards;
  update public.hq_settings set value = '50' where key = 'inputs_cap';
  insert into public.cards(key, source, bucket, title, due_at) values
    ('canvas:e1', 'canvas', 'inputs', 'three days late', t - interval '3 days'),
    ('cmg:posting:e2', 'cmg', 'inputs', 'posting an hour late', t - interval '1 hour');

  delete from public.hq_settings where key = 'past_due';
  if (select count(*) from public.today_deck) <> 2 then raise exception 'setting_missing: deck should show both'; end if;
  n := public.hq_expire_past_due(t);
  if n <> 0 or exists (select 1 from public.cards where status <> 'new') then raise exception 'setting_missing: expired %', n; end if;

  insert into public.hq_settings(key, value) values ('past_due', '{}');
  foreach bad in array array[
      '{"at_deadline_key_prefixes": ["cmg:posting:"], "grace_hours": "48"}',   -- grace_hours is text
      '{"at_deadline_key_prefixes": "cmg:posting:", "grace_hours": 48}',       -- prefixes not an array
      '{"at_deadline_key_prefixes": ["cmg:posting:"]}',                        -- grace_hours missing
      '{"at_deadline_key_prefixes": [1], "grace_hours": 48}',                  -- a prefix that is not text
      '{"at_deadline_key_prefixes": [""], "grace_hours": 48}',                 -- an empty prefix would match every card
      '{"at_deadline_key_prefixes": ["cmg:posting:"], "grace_hours": -1}',     -- negative grace
      '{"at_deadline_key_prefixes": [], "grace_hours": 1e10}',                 -- so large the interval would overflow and break the deck
      '{"at_deadline_key_prefixes": [], "grace_hours": 87601}',                -- just over the ten year cap
      '"48"', '[]', 'null', '{}']::jsonb[] loop
    update public.hq_settings set value = bad where key = 'past_due';
    begin
      n := (select count(*) from public.today_deck);
      if n <> 2 then raise exception 'setting_malformed: % hid cards', bad; end if;
      n := public.hq_expire_past_due(t);
    exception when others then
      if sqlerrm like 'setting_malformed:%' then raise; end if;
      raise exception 'setting_malformed: % broke the deck or the tick: %', bad, sqlerrm;
    end;
    if n <> 0 or exists (select 1 from public.cards where status <> 'new') then raise exception 'setting_malformed: % expired %', bad, n; end if;
  end loop;

  -- Not hard-coded: no prefixes and a 24 hour grace keeps the late posting and expires the 3-day card.
  update public.hq_settings set value = '{"at_deadline_key_prefixes": [], "grace_hours": 24}' where key = 'past_due';
  if exists (select 1 from public.today_deck where key = 'canvas:e1') or not exists (select 1 from public.today_deck where key = 'cmg:posting:e2') then
    raise exception 'setting_read: the deck ignores the setting'; end if;
  -- the cap itself is allowed
  update public.hq_settings set value = '{"at_deadline_key_prefixes": [], "grace_hours": 87600}' where key = 'past_due';
  if public.hq_past_due_config() is null or (select count(*) from public.today_deck) <> 2 then raise exception 'setting_read: grace_hours 87600 rejected or hid cards'; end if;
  -- a 100 hour grace keeps both
  update public.hq_settings set value = '{"at_deadline_key_prefixes": [], "grace_hours": 100}' where key = 'past_due';
  if public.hq_expire_past_due(t) <> 0 then raise exception 'setting_read: grace_hours 100 still expired a 72 hour card'; end if;
  update public.hq_settings set value = '{"at_deadline_key_prefixes": [], "grace_hours": 24}' where key = 'past_due';
  n := public.hq_expire_past_due(t);
  if n <> 1 or (select status from public.cards where key = 'canvas:e1') <> 'expired' or (select status from public.cards where key = 'cmg:posting:e2') <> 'new' then
    raise exception 'setting_read: the function ignores the setting (n = %)', n; end if;
  -- a prefix list that names the posting sends it at its deadline
  update public.hq_settings set value = '{"at_deadline_key_prefixes": ["cmg:"], "grace_hours": 24}' where key = 'past_due';
  n := public.hq_expire_past_due(t);   -- its own statement: a check in the same query would read the rows from before the update
  if n <> 1 or (select status from public.cards where key = 'cmg:posting:e2') <> 'expired' then raise exception 'setting_read: prefix not read from the setting (n = %)', n; end if;

  -- With no cron (this database), scheduling says so and does not fail.
  if public.hq_schedule_past_due() <> 'no_pg_cron' then raise exception 'no_cron: scheduling without pg_cron said %', public.hq_schedule_past_due(); end if;

  update public.hq_settings set value = '{"at_deadline_key_prefixes": ["cmg:posting:"], "grace_hours": 48}' where key = 'past_due';
  update public.cards set status = 'new';   -- both past their limit again under the default setting
  insert into public.cards(key, source, bucket, title) values ('canvas:live', 'canvas', 'inputs', 'live');
end $$;

-- browser_cannot_expire: the owner's browser reads the deck through the predicate but cannot run the expiry.
update public.hq_settings set value = '"owner@test.invalid"' where key = 'owner_email';
set local role authenticated;
select set_config('request.jwt.claims', '{"email":"owner@test.invalid","role":"authenticated"}', true);
do $$ begin
  if (select count(*) from public.today_deck) <> 1 then raise exception 'browser_cannot_expire: owner deck wrong: %', (select count(*) from public.today_deck); end if;
  if not exists (select 1 from public.today_deck where key = 'canvas:live') then raise exception 'browser_cannot_expire: owner deck lost the live card'; end if;
  begin perform public.hq_expire_past_due(now()); raise exception 'browser_cannot_expire: browser ran hq_expire_past_due';
  exception when insufficient_privilege then null; end;
  begin perform public.hq_schedule_past_due(); raise exception 'browser_cannot_expire: browser ran hq_schedule_past_due';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
set local role anon;
do $$ begin
  begin perform public.hq_expire_past_due(now()); raise exception 'browser_cannot_expire: anon ran hq_expire_past_due';
  exception when insufficient_privilege then null; end;
  begin perform public.hq_past_due_config(); raise exception 'browser_cannot_expire: anon ran hq_past_due_config';
  exception when insufficient_privilege then null; end;
  begin perform 1 from public.today_deck; raise exception 'browser_cannot_expire: anon read today_deck';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
do $$ begin
  if (select count(*) from public.cards where status = 'expired') <> 0 then raise exception 'browser_cannot_expire: a refused call expired cards'; end if;
end $$;

select 'past_due ok' as result;
rollback;
