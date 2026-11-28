-- Push notifications (#83, D-018, D-064). CLEAN DATABASE ONLY: builds stand-ins for pg_net and the
-- vault inside its transaction, which a real Supabase project already has. Rolls back. Returns 'push ok'.
-- Each block is named after the test case in issue #83.
begin;
update public.hq_settings set value = '"owner@test.invalid"' where key = 'owner_email';

-- ---------- rls_owner_only ----------
set local role anon;
do $$ begin
  begin perform count(*) from public.push_subscriptions; raise exception 'anon read push_subscriptions'; exception when insufficient_privilege then null; end;
  begin insert into public.push_subscriptions(endpoint, p256dh, auth) values ('https://push.test/anon', 'k', 'a'); raise exception 'anon inserted a subscription';
  exception when insufficient_privilege then null; end;
  begin perform count(*) from public.push_log; raise exception 'anon read push_log'; exception when insufficient_privilege then null; end;
end $$;
reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{"email":"stranger@test.invalid","role":"authenticated"}', true);
do $$ begin
  begin insert into public.push_subscriptions(endpoint, p256dh, auth) values ('https://push.test/stranger', 'k', 'a'); raise exception 'a non-owner inserted a subscription';
  exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claims', '{"email":"owner@test.invalid","role":"authenticated"}', true);
do $$ begin
  insert into public.push_subscriptions(endpoint, p256dh, auth) values ('https://push.test/phone', 'k1', 'a1');
  -- The owner cannot plant a row that claims to belong to someone else.
  begin insert into public.push_subscriptions(endpoint, p256dh, auth, owner_email) values ('https://push.test/x', 'k', 'a', 'stranger@test.invalid');
    raise exception 'owner inserted a row for another email'; exception when insufficient_privilege then null; end;
  if (select count(*) from public.push_subscriptions) <> 1 then raise exception 'owner cannot see own subscription'; end if;
  begin update public.push_subscriptions set p256dh = 'evil'; raise exception 'the browser updated a subscription'; exception when insufficient_privilege then null; end;
  begin insert into public.push_log(card_key, channel, status) values ('x', 'ntfy', 'sent'); raise exception 'the browser wrote push_log'; exception when insufficient_privilege then null; end;
  begin perform public.hq_push('plan:x', 'plan'); raise exception 'the browser could call hq_push'; exception when insufficient_privilege then null; end;
  begin perform public.hq_push_config(); raise exception 'the browser could read the push config'; exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claims', '{"email":"stranger@test.invalid","role":"authenticated"}', true);
do $$ begin
  if (select count(*) from public.push_subscriptions) <> 0 then raise exception 'a stranger can see subscriptions'; end if;
  delete from public.push_subscriptions;
end $$;
select set_config('request.jwt.claims', '{"email":"owner@test.invalid","role":"authenticated"}', true);
do $$ begin
  if (select count(*) from public.push_subscriptions) <> 1 then raise exception 'a stranger deleted the owner subscription'; end if;
  delete from public.push_subscriptions where endpoint = 'https://push.test/phone';
  if (select count(*) from public.push_subscriptions) <> 0 then raise exception 'owner cannot delete own subscription'; end if;
end $$;
reset role;

-- ---------- card_write_survives_net_failure (part 1: no pg_net at all) ----------
insert into public.cards(key, source, kind, title) values ('plan:nonet', 'planner', 'plan', 'Secret plan title');
do $$ begin
  if not exists (select 1 from public.cards where key = 'plan:nonet') then raise exception 'card write failed without pg_net'; end if;
  if (select status from public.push_log where card_key = 'plan:nonet' and channel = 'trigger') <> 'no_pg_net' then raise exception 'missing pg_net not logged'; end if;
end $$;

-- stand-ins
create schema net;
create table net.calls (id bigint generated always as identity, url text, body jsonb, headers jsonb, timeout int);
create function net.http_post(url text, body jsonb default '{}', params jsonb default '{}', headers jsonb default '{}', timeout_milliseconds int default 5000)
returns bigint language plpgsql as $$ declare i bigint; begin
  if current_setting('hq.net_down', true) = '1' then raise exception 'canceling statement due to statement timeout'; end if;
  insert into net.calls(url, body, headers, timeout) values (url, body, headers, timeout_milliseconds) returning id into i; return i; end $$;
create function net.http_post(url text, body text) returns bigint language sql as $$ select 0::bigint $$;   -- overload (F-013)
create schema vault;
create table vault.decrypted_secrets (name text, decrypted_secret text);

-- pg_net but no secrets: logged, nothing sent, card still lands.
insert into public.cards(key, source, kind, title) values ('plan:nosecret', 'planner', 'plan', 'Secret plan title');
do $$ begin
  if (select status from public.push_log where card_key = 'plan:nosecret' and channel = 'trigger') <> 'no_secret' then raise exception 'missing secret not logged'; end if;
  if (select count(*) from net.calls) <> 0 then raise exception 'sent without a secret'; end if;
end $$;
insert into vault.decrypted_secrets values ('hq_push_url', 'https://fn.test/hq-push'), ('hq_push_secret', 'pushsecret_TEST_9'), ('hq_ntfy_topic', 'topic_TEST_7');

-- ---------- trigger_plan_insert_fires ----------
insert into public.cards(key, source, kind, title, body_md) values ('plan:2026-11-28', 'planner', 'plan', 'Secret plan title', 'secret body');
do $$ declare c record; begin
  if (select count(*) from net.calls) <> 1 then raise exception 'plan insert did not call the function once (got %)', (select count(*) from net.calls); end if;
  select * into c from net.calls;
  if c.url <> 'https://fn.test/hq-push' then raise exception 'wrong url %', c.url; end if;
  if c.body <> '{"card_key":"plan:2026-11-28","event":"plan"}'::jsonb then raise exception 'wrong body %', c.body; end if;
  if c.headers->>'x-hq-push-secret' <> 'pushsecret_TEST_9' then raise exception 'secret header missing'; end if;
  if c.timeout is null or c.timeout > 10000 then raise exception 'no bounded timeout'; end if;
  if (select status from public.push_log where card_key = 'plan:2026-11-28' and channel = 'trigger') <> 'queued' then raise exception 'queue not logged as queued (pg_net is async: the trigger cannot know it was sent)'; end if;
end $$;

-- ---------- trigger_warden_alert_fires ----------
select public.hq_upsert_card('{"key":"warden:stale:x","source":"warden","kind":"alert","title":"x has not reported","fingerprint":"a"}'::jsonb);
do $$ begin
  if (select count(*) from net.calls where body->>'card_key' = 'warden:stale:x') <> 1 then raise exception 'warden alert did not fire'; end if;
  if (select body->>'event' from net.calls where body->>'card_key' = 'warden:stale:x') <> 'warden' then raise exception 'warden alert has the wrong event'; end if;
end $$;

-- ---------- once_per_key_per_day ----------
select public.hq_upsert_card('{"key":"warden:stale:x","source":"warden","kind":"alert","title":"x has not reported","fingerprint":"b"}'::jsonb);
delete from public.cards where key = 'warden:stale:x';
insert into public.cards(key, source, kind, title) values ('warden:stale:x', 'warden', 'alert', 'x has not reported');
do $$ begin
  if (select count(*) from net.calls where body->>'card_key' = 'warden:stale:x') <> 1 then raise exception 'same alert buzzed twice in a day'; end if;
  if (select status from public.push_log where card_key = 'warden:stale:x' and channel = 'trigger' order by id desc limit 1) <> 'debounced' then raise exception 'second same-day insert not logged as debounced'; end if;
end $$;
-- A new day is a new buzz.
update public.push_log set created_at = now() - interval '2 days' where card_key = 'warden:stale:x';
delete from public.cards where key = 'warden:stale:x';
insert into public.cards(key, source, kind, title) values ('warden:stale:x', 'warden', 'alert', 'x has not reported');
do $$ begin
  if (select count(*) from net.calls where body->>'card_key' = 'warden:stale:x') <> 2 then raise exception 'a new day did not buzz'; end if;
end $$;

-- ---------- trigger_other_kinds_never_fire ----------
do $$ declare k text; n int; i int := 0; begin
  select count(*) into n from net.calls;
  for k in select unnest(array['approve','do','fyi','birthday','batch','todo']) loop
    i := i + 1;
    insert into public.cards(key, source, kind, title) values ('other:' || k, 'warden', k, 't');
    insert into public.cards(key, source, kind, title) values ('other2:' || k, 'planner', k, 't');
  end loop;
  if i <> 6 then raise exception 'loop did not cover every kind'; end if;
  -- Every kind the table allows is either a buzzing kind or in the list above: a new kind must be decided here.
  if exists (select 1 from regexp_matches(pg_get_constraintdef((select oid from pg_constraint where conname = 'cards_kind_check')), '''(\w+)''', 'g') m
              where m[1] not in ('plan','alert','approve','do','fyi','birthday','batch','todo')) then
    raise exception 'a card kind exists that this suite does not cover'; end if;
  if (select count(*) from net.calls) <> n then raise exception 'a non-buzzing kind called the function'; end if;
  if exists (select 1 from public.push_log where card_key like 'other%') then raise exception 'a non-buzzing kind was logged'; end if;
end $$;

-- ---------- trigger_non_warden_alert_silent ----------
do $$ declare n int; begin
  select count(*) into n from net.calls;
  insert into public.cards(key, source, kind, title) values ('alert:gmail', 'gmail_triage', 'alert', 't');
  perform public.hq_upsert_card('{"key":"alert:beeper","source":"beeper","kind":"alert","title":"t"}'::jsonb);
  if (select count(*) from net.calls) <> n then raise exception 'a non-warden alert buzzed'; end if;
end $$;

-- ---------- trigger_update_silent ----------
do $$ declare n int; l int; begin
  select count(*) into n from net.calls;
  -- Counting log rows too: the same-day guard would hide an extra call from net.calls alone.
  select count(*) into l from public.push_log where card_key = 'plan:2026-11-28';
  perform public.hq_upsert_card('{"key":"plan:2026-11-28","source":"planner","kind":"plan","title":"Revised plan","fingerprint":"v2"}'::jsonb);
  update public.cards set title = 'Revised again', status = 'new', changed = true where key = 'plan:2026-11-28';
  if (select count(*) from net.calls) <> n then raise exception 'a plan update buzzed'; end if;
  if (select count(*) from public.push_log where card_key = 'plan:2026-11-28') <> l then raise exception 'a plan update reached hq_push'; end if;
end $$;

-- ---------- card_write_survives_net_failure (part 2: pg_net raises, like a timeout) ----------
select set_config('hq.net_down', '1', true);
insert into public.cards(key, source, kind, title) values ('plan:netdown', 'planner', 'plan', 'Secret plan title');
select public.hq_upsert_card('{"key":"warden:hung:y","source":"warden","kind":"alert","title":"y hung"}'::jsonb);
do $$ begin
  if (select count(*) from public.cards where key in ('plan:netdown', 'warden:hung:y')) <> 2 then raise exception 'card write failed while the network was down'; end if;
  if (select status from public.push_log where card_key = 'plan:netdown' and channel = 'trigger') <> 'error' then raise exception 'net failure not logged'; end if;
end $$;
select set_config('hq.net_down', '0', true);
-- Even with push_log unwritable, the card lands.
alter table public.push_log rename to push_log_gone;
insert into public.cards(key, source, kind, title) values ('plan:nolog', 'planner', 'plan', 't');
alter table public.push_log_gone rename to push_log;
do $$ begin if not exists (select 1 from public.cards where key = 'plan:nolog') then raise exception 'card write failed with no push_log'; end if; end $$;

-- ---------- function_timeout_visible ----------
-- pg_net is async, so the trigger only knows it queued the call. The edge function writes the outcome.
-- A queued call with no outcome after 5 minutes (function hung, timed out, or down) shows in push_stuck.
do $$ begin
  if exists (select 1 from public.push_log where channel = 'trigger' and status = 'sent') then raise exception 'the trigger claimed sent'; end if;
  insert into public.push_log(card_key, channel, status, created_at) values
    ('stuck:hung', 'trigger', 'queued', now() - interval '10 minutes'),
    ('stuck:done', 'trigger', 'queued', now() - interval '10 minutes'),
    ('stuck:fresh', 'trigger', 'queued', now() - interval '1 minute'),
    ('stuck:old', 'trigger', 'queued', now() - interval '3 days');
  insert into public.push_log(card_key, channel, status, created_at) values ('stuck:done', 'ntfy', 'sent', now() - interval '9 minutes');
  if (select string_agg(card_key, ',' order by card_key) from public.push_stuck where card_key like 'stuck:%') <> 'stuck:hung' then
    raise exception 'push_stuck wrong: %', (select string_agg(card_key, ',') from public.push_stuck where card_key like 'stuck:%'); end if;
end $$;
set local role authenticated;
select set_config('request.jwt.claims', '{"email":"stranger@test.invalid","role":"authenticated"}', true);
do $$ begin if (select count(*) from public.push_stuck) <> 0 then raise exception 'a stranger read push_stuck'; end if; end $$;
select set_config('request.jwt.claims', '{"email":"owner@test.invalid","role":"authenticated"}', true);
do $$ begin if not exists (select 1 from public.push_stuck where card_key = 'stuck:hung') then raise exception 'the owner cannot see a stuck push'; end if; end $$;
reset role;
set local role anon;
do $$ begin begin perform count(*) from public.push_stuck; raise exception 'anon read push_stuck'; exception when insufficient_privilege then null; end; end $$;
reset role;

-- ---------- push_log_has_no_content ----------
do $$ begin
  if (select string_agg(column_name, ',' order by column_name) from information_schema.columns where table_schema = 'public' and table_name = 'push_log')
     <> 'card_key,channel,created_at,detail,id,status' then raise exception 'push_log has unexpected columns'; end if;
  if exists (select 1 from public.push_log where coalesce(detail, '') ~* 'secret|plan title|body|TEST_') then raise exception 'card content or a secret leaked into push_log'; end if;
  if exists (select 1 from net.calls where body::text ~* 'title|body|Secret plan') then raise exception 'card content was sent to the function'; end if;
  -- The edge function's view of the config: the topic only, and only for the service role.
  if public.hq_push_config() <> '{"ntfy_topic":"topic_TEST_7"}'::jsonb then raise exception 'push config wrong: %', public.hq_push_config(); end if;
end $$;
set local role authenticated;
select set_config('request.jwt.claims', '{"email":"owner@test.invalid","role":"authenticated"}', true);
do $$ begin if (select count(*) from public.push_log) = 0 then raise exception 'the owner cannot read push_log'; end if; end $$;
select set_config('request.jwt.claims', '{"email":"stranger@test.invalid","role":"authenticated"}', true);
do $$ begin if (select count(*) from public.push_log) <> 0 then raise exception 'a stranger read push_log'; end if; end $$;
reset role;
set local role service_role;
do $$ begin
  if public.hq_push_config() is null then raise exception 'service role cannot read push config'; end if;
  insert into public.push_log(card_key, channel, status, detail) values ('k', 'webpush', 'gone', '410');
  perform count(*) from public.push_subscriptions;
end $$;
reset role;

select 'push ok' as result;
rollback;
