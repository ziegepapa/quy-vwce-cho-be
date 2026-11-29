-- Local-only release preparation: minimize shared data at the server boundary.
-- NOT a hosted migration. Never apply to production; guarded H5/MU2 disposable DB only.
begin;
do $guard$
begin
  if not exists(select 1 from pg_roles where rolname='mu2_disposable_marker' and not rolcanlogin)
    or not exists(select 1 from pg_roles where rolname='h5_disposable_003_marker' and not rolcanlogin)
    or not exists(select 1 from pg_roles where rolname=current_user and (rolsuper or rolbypassrls))
    or to_regclass('public.vault_memberships') is null then
    raise exception 'MU5 projection refuses non-rehearsal execution';
  end if;
end $guard$;
-- For this two-account release, eliminate broad raw shared reads and shared ADMIN writes.
-- Keep legacy owner policies, rows, and policy names for the existing rollback.
do $tighten$
declare t text;
begin
  foreach t in array array['app_settings','goals','transactions','annual_checklists','monthly_snapshots'] loop
    execute format('alter policy mu2_shared_select on public.%I using (false)',t);
    execute format('alter policy mu2_admin_insert on public.%I with check (false)',t);
    execute format('alter policy mu2_admin_update on public.%I using (false) with check (false)',t);
    execute format('alter policy mu2_admin_delete on public.%I using (false)',t);
  end loop;
end $tighten$;
revoke update(role) on public.vault_memberships from authenticated;
alter policy mu2_membership_select on public.vault_memberships using
  (owner_user_id=(select auth.uid()) or member_user_id=(select auth.uid()));
alter policy mu2_membership_manage on public.vault_memberships
  using (owner_user_id=(select auth.uid()) and role='member' and status in ('invited','pending','active'))
  with check (owner_user_id=(select auth.uid()) and role='member' and status in ('invited','pending','active','revoked'));
-- Private definer is necessary to read a deliberately owner-only table.
-- No principal input, no arbitrary SQL or JSON path, and no writes.
create function mu2_private.member_projection(p_owner uuid, p_domain text, p_offset integer, p_limit integer)
returns table(id text, data jsonb) language plpgsql stable security definer set search_path=''
as $fn$
declare keys text[]; table_name text;
begin
  if auth.uid() is null or p_owner is null or p_owner=auth.uid()
    or not exists(select 1 from public.vault_memberships m where m.owner_user_id=p_owner
      and m.member_user_id=auth.uid() and m.role='member' and m.status='active') then
    raise exception 'shared read denied' using errcode='42501';
  end if;
  if p_offset is null or p_offset<0 or p_offset>=10000 or p_limit is null or p_limit<1 or p_limit>500 then
    raise exception 'invalid page' using errcode='22023';
  end if;
  case p_domain
    when 'app_settings' then table_name:='app_settings'; keys:=array['planName','contributionY2','vwceReturn','endDate','trackInAppCash'];
    when 'transactions' then table_name:='transactions'; keys:=array['date','type','amount','unitPrice','quantity','fee','tax','goalId','createdAt','updatedAt','instrumentIsin'];
    when 'monthly_snapshots' then table_name:='monthly_snapshots'; keys:=array['year','month','totalValue'];
    when 'goals' then table_name:='goals'; keys:=array['name','dueDate','amount'];
    else raise exception 'unsupported domain' using errcode='22023';
  end case;
  return query execute format(
    'select t.id::text, jsonb_build_object(''id'',t.id) || coalesce((select jsonb_object_agg(e.key,e.value) from jsonb_each(t.data) e where e.key=any($2) and jsonb_typeof(e.value) in (''string'',''number'',''boolean'')),''{}''::jsonb) || case when $5=''transactions'' then ''{"notes":""}''::jsonb else ''{}''::jsonb end from public.%I t where t.user_id=$1 and t.deleted_at is null order by t.id asc limit $3 offset $4',table_name)
    using p_owner, keys, p_limit, p_offset, p_domain;
end $fn$;
revoke all on function mu2_private.member_projection(uuid,text,integer,integer) from public,anon,authenticated,service_role;
grant execute on function mu2_private.member_projection(uuid,text,integer,integer) to authenticated;
-- Exposed entry point is invoker, not definer. Internal function validates auth.uid().
create function public.vault_member_projection(p_owner uuid,p_domain text,p_offset integer,p_limit integer)
returns table(id text,data jsonb) language sql stable security invoker set search_path=''
as $fn$ select * from mu2_private.member_projection(p_owner,p_domain,p_offset,p_limit) $fn$;
revoke all on function public.vault_member_projection(uuid,text,integer,integer) from public,anon,authenticated,service_role;
grant execute on function public.vault_member_projection(uuid,text,integer,integer) to authenticated;
commit;
notify pgrst,'reload schema';
