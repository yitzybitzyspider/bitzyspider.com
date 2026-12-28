-- hq_pages (0015): only the owner reads, no browser role writes, the service role writes. Everything rolls back.
begin;
insert into public.hq_settings(key, value) values ('owner_email', '"owner@test.invalid"')
  on conflict (key) do update set value = excluded.value;
set local role service_role;
insert into public.hq_pages(name, data) values ('health', '{"a":1}');
insert into public.hq_pages(name, data) values ('health', '{"a":2}') on conflict (name) do update set data = excluded.data, updated_at = now();
reset role;
do $$ begin
  begin insert into public.hq_pages(name, data) values ('anything', '{}'); raise exception 'an unknown page name was accepted';
  exception when check_violation then null; end;
end $$;
set local role anon;
do $$ begin
  begin perform count(*) from public.hq_pages; raise exception 'anon could read hq_pages';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{"email":"stranger@test.invalid","role":"authenticated"}', true);
do $$ declare n int; begin
  select count(*) into n from public.hq_pages; if n <> 0 then raise exception 'stranger saw % pages', n; end if;
end $$;
select set_config('request.jwt.claims', '{"email":"owner@test.invalid","role":"authenticated"}', true);
do $$ declare n int; begin
  select count(*) into n from public.hq_pages where data->>'a' = '2'; if n <> 1 then raise exception 'owner did not see the page'; end if;
  begin update public.hq_pages set data = '{}'; raise exception 'the browser could write a page';
  exception when insufficient_privilege then null; end;
  begin insert into public.hq_pages(name, data) values ('calendar', '{}'); raise exception 'the browser could insert a page';
  exception when insufficient_privilege then null; end;
  begin delete from public.hq_pages; raise exception 'the browser could delete a page';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
select 'pages ok' as result;
rollback;
