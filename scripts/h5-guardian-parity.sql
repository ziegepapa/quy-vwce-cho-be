-- ONLY synthetic local fixture. No HTTP, no provider calls, all row changes rolled back.
begin;
do $guard$ begin
  if (select count(*) from auth.users)<>2 or exists(select 1 from auth.users where email not like 'h5-full-%@example.invalid' or email is null)
  then raise exception 'synthetic-only guard'; end if;
end $guard$;
select set_config('h5.guardian_owner',(select owner_user_id::text from guardian_internal.config where singleton),true);
select set_config('h5.guardian_other',(select id::text from auth.users where id::text<>current_setting('h5.guardian_owner')),true);
-- Build valid baseline for owner while the other account remains malformed.
update public.transactions set data=jsonb_build_object('id',id,'amount',120,'type','buy_security','date','2024-02-29')
 where user_id::text=current_setting('h5.guardian_owner') and deleted_at is null;
update public.goals set data=jsonb_build_object('id',id,'amount',100)
 where user_id::text=current_setting('h5.guardian_owner') and deleted_at is null;
do $test$ declare a jsonb; begin
 a:=guardian_internal.audit_owner(current_setting('h5.guardian_owner')::uuid);
 if a->>'status'<>'pass_basic_checks' or (a#>>'{checks,transactions,tombstones}')::int<>1 then raise exception 'healthy or tombstone check failed'; end if;
 if guardian_internal.valid_audit_date('2025-02-29') or guardian_internal.valid_audit_date('2026-02-30') or guardian_internal.valid_audit_date('2026-1-02') or not guardian_internal.valid_audit_date('2024-02-29') then raise exception 'date checks failed'; end if;
 if has_function_privilege('anon','public.guardian_manual_audit()','EXECUTE') or has_function_privilege('authenticated','guardian_internal.audit_owner(uuid)','EXECUTE') then raise exception 'unexpected access'; end if;
end $test$;
update public.transactions set data='{"id":"wrong","amount":"bad","type":"unknown","date":"2026-02-30"}'
 where user_id::text=current_setting('h5.guardian_owner') and deleted_at is null;
select set_config('h5.expected',guardian_internal.audit_owner(current_setting('h5.guardian_owner')::uuid)::text,true);
set local role authenticated;
select set_config('request.jwt.claim.sub',current_setting('h5.guardian_owner'),true);
do $test$ declare a jsonb; begin
 a:=public.guardian_manual_audit();
 if a<>current_setting('h5.expected')::jsonb or a->>'status'<>'review' or (a->>'findings')::int<>4 then raise exception 'manual audit mismatch'; end if;
end $test$;
select set_config('request.jwt.claim.sub',current_setting('h5.guardian_other'),true);
do $test$ begin
 begin perform public.guardian_manual_audit(); raise exception 'cross-owner allowed'; exception when insufficient_privilege then null; end;
end $test$;
reset role;
-- Synthetic ticket only, notifications disabled. Worker SQL does not dispatch.
update guardian_internal.config set monitoring_enabled=true,notifications_enabled=false where singleton;
insert into guardian_internal.tickets(token_hash,kind) values(encode(extensions.digest(repeat('a',64),'sha256'),'hex'),'scheduled');
set local role service_role;
do $test$ declare a jsonb; begin
 a:=public.guardian_worker_claim(repeat('a',64));
 if a->>'status'<>'review' or a->>'action'<>'noop' then raise exception 'worker parity failed'; end if;
 if public.guardian_worker_claim(repeat('a',64))->>'accepted'<>'false' then raise exception 'ticket replay allowed'; end if;
end $test$;
reset role;
do $test$ begin
 if not exists(select 1 from guardian_internal.scans where status='review' and issues=4 and live_transactions=1 and tombstones=1 and live_goals=1) then raise exception 'worker counts mismatch'; end if;
 if (select count(*) from guardian_internal.deliveries)<>1 then raise exception 'unexpected delivery'; end if;
end $test$;
-- Exact 1000-row cap, tombstones in every domain. Existing fixture has 2 rows each.
do $test$ declare tbl text; a jsonb; begin
 foreach tbl in array array['transactions','goals','app_settings'] loop
   execute format('insert into public.%I(id,user_id,data,deleted_at) select ''cap-''||i,$1,jsonb_build_object(''id'',''cap-''||i),now() from generate_series(1,998) i',tbl) using current_setting('h5.guardian_owner')::uuid;
   a:=guardian_internal.audit_owner(current_setting('h5.guardian_owner')::uuid);
   if a->>'status'<>'incomplete' or (a->'checks'->tbl->>'tombstones')::int<>999 then raise exception 'cap mismatch %',tbl; end if;
   execute format('delete from public.%I where user_id=$1 and id like ''cap-%%''',tbl) using current_setting('h5.guardian_owner')::uuid;
 end loop;
end $test$;
rollback;
