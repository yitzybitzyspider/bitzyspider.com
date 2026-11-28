-- Phone notifications: exactly two, ever (D-018, D-064). A morning plan card landing and a warden alert
-- landing each call the hq-push edge function through pg_net; the function sends web push to every
-- stored subscription and falls back to ntfy. The push carries no card content, only which of the two
-- it is. The function URL and its shared secret live in Supabase Vault (hq_push_url, hq_push_secret),
-- the ntfy topic too (hq_ntfy_topic). None of them is in a migration, a table we own, or push_log.
--
-- Same rule as D-045: a push is a courtesy. It must never be able to block or fail the card write.

do $$ begin
  create extension if not exists pg_net;
exception when others then
  raise notice 'pg_net not available here (%); pushes will be recorded as no_pg_net', sqlerrm;
end $$;

-- ---------- push_subscriptions: one row per browser that said yes ----------
create table public.push_subscriptions (
  id          bigint generated always as identity primary key,
  endpoint    text not null unique check (endpoint ~ '^https://' and char_length(endpoint) <= 1000),
  p256dh      text not null check (char_length(p256dh) between 1 and 200),
  auth        text not null check (char_length(auth) between 1 and 100),
  owner_email text not null default lower(auth.jwt() ->> 'email'),
  created_at  timestamptz not null default now()
);
alter table public.push_subscriptions enable row level security;
revoke all on public.push_subscriptions from anon, authenticated, service_role;
grant select, insert, delete on public.push_subscriptions to authenticated;
grant select, delete on public.push_subscriptions to service_role;
create policy push_subs_owner_select on public.push_subscriptions for select to authenticated
  using (public.hq_is_owner() and owner_email = lower(auth.jwt() ->> 'email'));
create policy push_subs_owner_insert on public.push_subscriptions for insert to authenticated
  with check (public.hq_is_owner() and owner_email = lower(auth.jwt() ->> 'email'));
create policy push_subs_owner_delete on public.push_subscriptions for delete to authenticated
  using (public.hq_is_owner() and owner_email = lower(auth.jwt() ->> 'email'));

-- ---------- push_log: every attempt, never any content ----------
create table public.push_log (
  id         bigint generated always as identity primary key,
  card_key   text not null,
  channel    text not null check (channel in ('trigger', 'webpush', 'ntfy')),
  status     text not null check (status in ('queued', 'sent', 'debounced', 'no_pg_net', 'no_secret', 'error', 'gone', 'no_topic')),
  detail     text check (char_length(detail) <= 300),
  created_at timestamptz not null default now()
);
create index push_log_key on public.push_log (card_key, created_at desc);
alter table public.push_log enable row level security;
revoke all on public.push_log from anon, authenticated, service_role;
grant select on public.push_log to authenticated;
grant insert on public.push_log to service_role;
create policy push_log_owner_select on public.push_log for select to authenticated using (public.hq_is_owner());

-- Channel rows ('webpush', 'ntfy') are the outcome, written by the edge function. A 'trigger' row is
-- only the attempt: 'queued' means pg_net accepted the call, nothing more.

-- ---------- push_stuck: queued in the last day, no outcome after 5 minutes ----------
-- A hung, timed-out or undeployed function shows here. security_invoker keeps push_log's owner RLS.
create view public.push_stuck with (security_invoker = true) as
  select t.card_key, t.created_at as queued_at
    from public.push_log t
   where t.channel = 'trigger' and t.status = 'queued'
     and t.created_at < now() - interval '5 minutes' and t.created_at > now() - interval '1 day'
     and not exists (select 1 from public.push_log o where o.card_key = t.card_key and o.channel in ('webpush', 'ntfy') and o.created_at >= t.created_at);
revoke all on public.push_stuck from anon, authenticated, service_role;
grant select on public.push_stuck to authenticated;

-- ---------- hq_push: call the edge function, best effort ----------
create function public.hq_push(p_key text, p_event text) returns text
language plpgsql security definer set search_path = '' as $$
declare url text; secret text; st text; det text;
begin
  if p_event not in ('plan', 'warden') then return 'ignored'; end if;
  begin
    -- At most one buzz per card key per Pacific day.
    if exists (select 1 from public.push_log l where l.card_key = p_key and l.channel = 'trigger' and l.status = 'queued'
                 and (l.created_at at time zone 'America/Los_Angeles')::date = (now() at time zone 'America/Los_Angeles')::date) then
      st := 'debounced';
    elsif not public.hq_has_function('net', 'http_post') then
      st := 'no_pg_net';
    elsif to_regclass('vault.decrypted_secrets') is null then
      st := 'no_secret'; det := 'vault not available';
    else
      execute 'select decrypted_secret from vault.decrypted_secrets where name = $1 limit 1' into url using 'hq_push_url';
      execute 'select decrypted_secret from vault.decrypted_secrets where name = $1 limit 1' into secret using 'hq_push_secret';
      if coalesce(url, '') = '' or coalesce(secret, '') = '' then
        st := 'no_secret';
      else
        execute 'select net.http_post(url := $1, body := $2, headers := $3, timeout_milliseconds := $4)'
          using url, jsonb_build_object('card_key', p_key, 'event', p_event),
                jsonb_build_object('Content-Type', 'application/json', 'x-hq-push-secret', secret), 5000;
        st := 'queued';      -- pg_net is async: the edge function writes the outcome rows
      end if;
    end if;
  exception when others then
    st := 'error'; det := left(sqlstate || ' ' || sqlerrm, 300);
  end;
  begin
    insert into public.push_log(card_key, channel, status, detail) values (p_key, 'trigger', st, det);
  exception when others then null;      -- even the log is optional
  end;
  return st;
end $$;
revoke all on function public.hq_push(text, text) from public, anon, authenticated, service_role;

create function public.hq_push_on_card() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  begin
    perform public.hq_push(new.key, case when new.kind = 'plan' then 'plan' else 'warden' end);
  exception when others then null;
  end;
  return null;
end $$;
revoke all on function public.hq_push_on_card() from public, anon, authenticated, service_role;

-- Insert only (D-064): a revised plan or a re-upserted alert is an update and never buzzes.
create trigger cards_push after insert on public.cards
  for each row when (new.kind = 'plan' or (new.kind = 'alert' and new.source = 'warden'))
  execute function public.hq_push_on_card();

-- ---------- hq_push_config: what the edge function needs from the vault ----------
create function public.hq_push_config() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare topic text;
begin
  if to_regclass('vault.decrypted_secrets') is not null then
    execute 'select decrypted_secret from vault.decrypted_secrets where name = $1 limit 1' into topic using 'hq_ntfy_topic';
  end if;
  return jsonb_build_object('ntfy_topic', nullif(topic, ''));
end $$;
revoke all on function public.hq_push_config() from public, anon, authenticated;
grant execute on function public.hq_push_config() to service_role;
