-- Command rows (#129) as the owner, a stranger and anon would file them. Rolls back. Returns 'commands ok'.
begin;
update public.hq_settings set value = '"owner@test.invalid"' where key = 'owner_email';
insert into public.cards(key, source, title) values ('cm:a', 't', 'a card');

-- anon cannot insert command
set local role anon;
do $$ begin
  begin insert into public.actions(type, payload) values ('command', '{"text":"hi","stack":"email","card_ids":[]}'); raise exception 'anon could insert a command';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

set local role authenticated;
select set_config('request.jwt.claims', '{"email":"stranger@test.invalid","role":"authenticated"}', true);
do $$ begin
  begin insert into public.actions(type, payload) values ('command', '{"text":"hi","stack":"email","card_ids":[]}'); raise exception 'a stranger could insert a command';
  exception when insufficient_privilege then null; end;   -- RLS with check fails
end $$;

select set_config('request.jwt.claims', '{"email":"owner@test.invalid","role":"authenticated"}', true);
do $$ declare n int; begin
  -- command type allowed for owner
  insert into public.actions(type, payload) values ('command', jsonb_build_object('text', 'archive the newsletters', 'stack', 'email', 'card_ids', jsonb_build_array(1, 2)));
  insert into public.actions(type, payload) values ('command', jsonb_build_object('text', repeat('x', 1000), 'stack', 'other'));
  select count(*) into n from public.actions where type = 'command' and status = 'pending' and card_id is null;
  if n <> 2 then raise exception 'owner command rows: wanted 2, got %', n; end if;

  -- text over 1000 rejected
  begin insert into public.actions(type, payload) values ('command', jsonb_build_object('text', repeat('x', 1001), 'stack', 'email')); raise exception '1001 chars accepted';
  exception when check_violation then null; end;
  begin insert into public.actions(type, payload) values ('command', '{"text":"   ","stack":"email"}'); raise exception 'blank text accepted';
  exception when check_violation then null; end;
  begin insert into public.actions(type, payload) values ('command', '{"text":"hi"}'); raise exception 'missing stack accepted';
  exception when check_violation then null; end;
  begin insert into public.actions(type, payload) values ('command', jsonb_build_object('text', 'hi', 'stack', 'email', 'card_ids', (select jsonb_agg(g) from generate_series(1, 51) g))); raise exception '51 card ids accepted';
  exception when check_violation then null; end;
  begin insert into public.actions(type, payload, status) values ('command', '{"text":"hi","stack":"email"}', 'done'); raise exception 'owner filed a finished command';
  exception when insufficient_privilege then null; end;
  -- Every other type still needs a card.
  begin insert into public.actions(type, payload) values ('reply', '{}'); raise exception 'a non-command action without a card was accepted';
  exception when check_violation then null; end;
end $$;
reset role;

select 'commands ok' as result;
rollback;
