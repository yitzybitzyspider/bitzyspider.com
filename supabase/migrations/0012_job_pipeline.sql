-- Job pipeline (#90, D-013, D-074). Stages live on cards.raw.stage: found, drafted, applied, interview, closed.
-- One function moves a stage (forward only, or to closed); a trigger stops a collector's re-file from moving it back;
-- one view lists every staged card whatever its status, so an approved packet never drops out of sight (D-052).

create function public.hq_job_stage_rank(p_stage text) returns int
language sql immutable set search_path = '' as $$
  select case p_stage when 'found' then 1 when 'drafted' then 2 when 'applied' then 3
                      when 'interview' then 4 when 'closed' then 5 end
$$;
revoke all on function public.hq_job_stage_rank(text) from public, anon;
grant execute on function public.hq_job_stage_rank(text) to authenticated, service_role;

-- hq_upsert_card replaces raw wholesale. Keep the later stage and its history when a re-file would lose them.
create function public.hq_keep_job_stage() returns trigger
language plpgsql set search_path = '' as $$
declare old_rank int := public.hq_job_stage_rank(old.raw ->> 'stage');
        new_rank int := public.hq_job_stage_rank(new.raw ->> 'stage');
begin
  if old_rank is null or new.raw is not distinct from old.raw then return new; end if;
  if new_rank is null or new_rank < old_rank then
    new.raw := new.raw || jsonb_build_object('stage', old.raw -> 'stage');
    if old.raw ? 'stage_at' then new.raw := new.raw || jsonb_build_object('stage_at', old.raw -> 'stage_at'); end if;
  end if;
  if old.raw ? 'stage_history' and not (new.raw ? 'stage_history') then
    new.raw := new.raw || jsonb_build_object('stage_history', old.raw -> 'stage_history');
  end if;
  return new;
end $$;
revoke all on function public.hq_keep_job_stage() from public, anon, authenticated, service_role;
create trigger cards_keep_job_stage before update of raw on public.cards
  for each row execute function public.hq_keep_job_stage();

-- The only way to move a stage. Owner (browser, a later deck control) or service role (the hq CLI).
create function public.hq_set_job_stage(p_key text, p_stage text) returns text
language plpgsql security definer set search_path = '' as $$
declare c record; old_rank int; new_rank int := public.hq_job_stage_rank(p_stage); at timestamptz := now();
begin
  if not (public.hq_is_owner() or coalesce(auth.jwt() ->> 'role', '') = 'service_role') then
    raise exception 'hq_set_job_stage: not allowed' using errcode = '42501';
  end if;
  if new_rank is null then
    raise exception 'hq_set_job_stage: unknown stage %; use found, drafted, applied, interview or closed', p_stage using errcode = '22023';
  end if;
  select id, raw into c from public.cards where key = p_key for update;
  if not found then raise exception 'hq_set_job_stage: no card %', p_key using errcode = 'P0002'; end if;
  old_rank := public.hq_job_stage_rank(c.raw ->> 'stage');
  if old_rank is null then raise exception 'hq_set_job_stage: card % is not a job', p_key using errcode = 'P0003'; end if;
  if new_rank = old_rank then return 'unchanged: ' || p_key || ' is already ' || p_stage; end if;
  if new_rank < old_rank and p_stage <> 'closed' then
    raise exception 'hq_set_job_stage: % is %, cannot go back to %', p_key, c.raw ->> 'stage', p_stage using errcode = 'P0003';
  end if;
  update public.cards set raw = raw || jsonb_build_object(
      'stage', p_stage, 'stage_at', at,
      'stage_history', coalesce(raw -> 'stage_history', '[]'::jsonb) || jsonb_build_array(jsonb_build_object('from', raw ->> 'stage', 'stage', p_stage, 'at', at)))
   where id = c.id;
  return 'moved: ' || p_key || ' ' || (c.raw ->> 'stage') || ' -> ' || p_stage;
end $$;
revoke all on function public.hq_set_job_stage(text, text) from public, anon;
grant execute on function public.hq_set_job_stage(text, text) to authenticated, service_role;

create view public.job_pipeline with (security_invoker = true) as
  select id, key, title, source, raw ->> 'stage' as stage, public.hq_job_stage_rank(raw ->> 'stage') as stage_rank,
         raw ->> 'stage_at' as stage_at, status, url, due_at, updated_at
    from public.cards
   where public.hq_job_stage_rank(raw ->> 'stage') is not null
   order by stage_rank, due_at nulls last, updated_at desc;
revoke all on public.job_pipeline from public, anon, authenticated;
grant select on public.job_pipeline to authenticated, service_role;
