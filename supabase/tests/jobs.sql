-- Job pipeline (#90): stage moves, re-file protection, the view, who may do what. Rolls back. Returns 'jobs ok'.
begin;
update public.hq_settings set value = '"owner@test.invalid"' where key = 'owner_email';
insert into public.cards(key, source, title, raw) values
  ('job:a', 't', 'drafted job', '{"stage":"drafted"}'),
  ('job:f', 't', 'found job',   '{"stage":"found"}'),
  ('job:c', 't', 'to close',    '{"stage":"found"}'),
  ('job:d', 't', 'done job',    '{"stage":"drafted"}'),
  ('job:x', 't', 'not a job',   '{}');
update public.cards set status = 'done' where key = 'job:d';

-- stranger_and_anon_blocked
set local role anon;
do $$ begin
  begin perform public.hq_set_job_stage('job:a', 'applied'); raise exception 'anon could move a stage';
  exception when insufficient_privilege then null; end;
  begin perform 1 from public.job_pipeline; raise exception 'anon could read the pipeline';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{"email":"stranger@test.invalid","role":"authenticated"}', true);
do $$ declare n int; begin
  begin perform public.hq_set_job_stage('job:a', 'applied'); raise exception 'stranger could move a stage';
  exception when insufficient_privilege then null; end;
  select count(*) into n from public.job_pipeline;
  if n <> 0 then raise exception 'stranger sees % pipeline rows', n; end if;
end $$;

-- the owner, from the browser
select set_config('request.jwt.claims', '{"email":"owner@test.invalid","role":"authenticated"}', true);
do $$ declare r text; raw jsonb; n int; begin
  -- forward_move_records_history
  r := public.hq_set_job_stage('job:a', 'applied');
  if r <> 'moved: job:a drafted -> applied' then raise exception 'forward move said %', r; end if;
  select c.raw into raw from public.cards c where key = 'job:a';
  if raw ->> 'stage' <> 'applied' or raw ->> 'stage_at' is null or jsonb_array_length(raw -> 'stage_history') <> 1
     or raw -> 'stage_history' -> 0 ->> 'from' <> 'drafted' then raise exception 'forward move raw %', raw; end if;

  -- same_stage_noop
  r := public.hq_set_job_stage('job:a', 'applied');
  if r not like 'unchanged:%' then raise exception 'same stage said %', r; end if;
  select jsonb_array_length(c.raw -> 'stage_history') into n from public.cards c where key = 'job:a';
  if n <> 1 then raise exception 'same stage added history, now %', n; end if;

  -- backward_refused
  begin perform public.hq_set_job_stage('job:a', 'drafted'); raise exception 'backward move accepted';
  exception when sqlstate 'P0003' then null; end;
  if (select c.raw ->> 'stage' from public.cards c where key = 'job:a') <> 'applied' then raise exception 'backward move changed stage'; end if;

  -- skip_forward_allowed
  perform public.hq_set_job_stage('job:f', 'applied');
  if (select c.raw ->> 'stage' from public.cards c where key = 'job:f') <> 'applied' then raise exception 'skip forward failed'; end if;

  -- closed_from_any, then closed is final
  perform public.hq_set_job_stage('job:c', 'closed');
  if (select c.raw ->> 'stage' from public.cards c where key = 'job:c') <> 'closed' then raise exception 'close from found failed'; end if;
  begin perform public.hq_set_job_stage('job:c', 'interview'); raise exception 'reopened a closed job';
  exception when sqlstate 'P0003' then null; end;

  -- unknown_stage_refused, no_stage_card_refused, missing_key_refused
  begin perform public.hq_set_job_stage('job:a', 'hired'); raise exception 'unknown stage accepted';
  exception when sqlstate '22023' then null; end;
  begin perform public.hq_set_job_stage('job:a', null); raise exception 'null stage accepted';
  exception when sqlstate '22023' then null; end;
  begin perform public.hq_set_job_stage('job:x', 'applied'); raise exception 'stageless card moved';
  exception when sqlstate 'P0003' then null; end;
  begin perform public.hq_set_job_stage('job:nope', 'applied'); raise exception 'missing key moved';
  exception when no_data_found then null; end;

  -- view_lists_all_statuses
  select count(*) into n from public.job_pipeline where key = 'job:d';
  if n <> 1 then raise exception 'done job missing from pipeline'; end if;
  select count(*) into n from public.job_pipeline where key = 'job:x';
  if n <> 0 then raise exception 'stageless card in pipeline'; end if;
  if (select key from public.job_pipeline limit 1) <> 'job:d' then raise exception 'pipeline not ordered by stage'; end if;
end $$;

-- the browser still cannot write raw directly
do $$ begin
  begin update public.cards set raw = '{"stage":"interview"}' where key = 'job:a'; raise exception 'browser wrote raw';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

-- service role (the hq CLI) may move a stage
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
do $$ begin
  perform public.hq_set_job_stage('job:a', 'interview');
  if (select c.raw ->> 'stage' from public.cards c where key = 'job:a') <> 'interview' then raise exception 'service role move failed'; end if;
end $$;

-- upsert_keeps_later_stage: the applier re-files the card with stage drafted
do $$ declare raw jsonb; begin
  perform public.hq_upsert_card(jsonb_build_object('key', 'job:a', 'source', 't', 'title', 'drafted job v2',
          'fingerprint', 'v2', 'raw', jsonb_build_object('stage', 'drafted', 'drafter', 'opus')));
  select c.raw into raw from public.cards c where key = 'job:a';
  if raw ->> 'stage' <> 'interview' or jsonb_array_length(raw -> 'stage_history') <> 2 or raw ->> 'drafter' <> 'opus' then
    raise exception 're-file lost the stage: %', raw; end if;
  -- a re-file with no stage at all keeps it too
  perform public.hq_upsert_card(jsonb_build_object('key', 'job:a', 'source', 't', 'title', 'v3', 'fingerprint', 'v3', 'raw', '{}'::jsonb));
  if (select c.raw ->> 'stage' from public.cards c where key = 'job:a') <> 'interview' then raise exception 'stageless re-file lost the stage'; end if;
  -- a forward re-file (found to drafted) is allowed
  perform public.hq_upsert_card(jsonb_build_object('key', 'job:f2', 'source', 't', 'title', 'f2', 'fingerprint', '1', 'raw', '{"stage":"found"}'::jsonb));
  perform public.hq_upsert_card(jsonb_build_object('key', 'job:f2', 'source', 't', 'title', 'f2', 'fingerprint', '2', 'raw', '{"stage":"drafted"}'::jsonb));
  if (select c.raw ->> 'stage' from public.cards c where key = 'job:f2') <> 'drafted' then raise exception 'forward re-file blocked'; end if;
end $$;

select 'jobs ok' as result;
rollback;
