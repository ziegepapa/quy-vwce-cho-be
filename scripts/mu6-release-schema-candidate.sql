-- Forward-only sharing release rehearsal. Not a deployable hosted migration.
-- Deliberately refuses hosted execution; preserve production migration history.
begin;
do $guard$
begin
  if not exists(select 1 from pg_roles where rolname='mu2_disposable_marker' and not rolcanlogin)
    or not exists(select 1 from pg_roles where rolname='h5_disposable_003_marker' and not rolcanlogin)
    or not exists(select 1 from pg_roles where rolname=current_user and (rolsuper or rolbypassrls))
    or to_regnamespace('mu2_private') is not null or to_regclass('public.vault_memberships') is not null
    or (select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace
       where n.nspname='public' and c.relrowsecurity and c.relforcerowsecurity
       and c.relname in ('profiles','app_settings','goals','transactions','annual_checklists','monthly_snapshots'))<>6
    or (select count(*) from pg_policies where schemaname='public' and tablename in ('profiles','app_settings','goals','transactions','annual_checklists','monthly_snapshots'))<>23
    then raise exception 'family release refuses non-disposable or divergent baseline';
  end if;
end $guard$;
create schema mu2_private;
revoke all on schema mu2_private from public,anon,authenticated,service_role;
grant usage on schema mu2_private to authenticated;
create table mu2_private.family_release (
  singleton boolean primary key default true check(singleton),
  owner_id uuid not null references auth.users(id) on delete cascade,
  member_id uuid not null references auth.users(id) on delete cascade,
  enabled boolean not null default false,
  check(owner_id<>member_id)
);
alter table mu2_private.family_release enable row level security;
alter table mu2_private.family_release force row level security;
revoke all on mu2_private.family_release from public,anon,authenticated,service_role;
-- No pair inserted at install. A verified operator must set the exact pair.
create function mu2_private.verified_session() returns boolean language sql stable security definer set search_path=''
as $fn$ select auth.uid() is not null and exists(
 select 1 from auth.sessions s join auth.users u on u.id=s.user_id
 where s.user_id=auth.uid() and s.id::text=auth.jwt()->>'session_id'
 and (s.not_after is null or s.not_after>now()) and u.email_confirmed_at is not null
) $fn$;
revoke all on function mu2_private.verified_session() from public,anon,authenticated,service_role;
grant execute on function mu2_private.verified_session() to authenticated;
-- Existing owner-only entity policies are untouched.
create table public.vault_memberships (
  owner_user_id uuid not null references auth.users(id) on delete cascade,
  member_user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role='member'),
  status text not null default 'invited' check (status in ('invited','pending','active','revoked')),
  invited_at timestamptz not null default now(),
  activated_at timestamptz,
  revoked_at timestamptz,
  invitation_id uuid,
  expires_at timestamptz,
  primary key (owner_user_id,member_user_id),
  check (owner_user_id <> member_user_id),
  check (status <> 'active' or (activated_at is not null and revoked_at is null)),
  check ((status = 'revoked') = (revoked_at is not null))
);
create index vault_memberships_member_active_idx on public.vault_memberships(member_user_id,owner_user_id) where status='active';
alter table public.vault_memberships enable row level security;
alter table public.vault_memberships force row level security;
revoke all on table public.vault_memberships from public, anon, authenticated, service_role;
grant select on public.vault_memberships to authenticated;
grant update(status) on public.vault_memberships to authenticated;

create policy family_membership_select on public.vault_memberships for select to authenticated
using (owner_user_id=(select auth.uid()) or member_user_id=(select auth.uid()));
create policy family_owner_revoke on public.vault_memberships for update to authenticated
using (owner_user_id=(select auth.uid()) and mu2_private.verified_session() and status in ('invited','pending','active'))
with check(owner_user_id=(select auth.uid()) and mu2_private.verified_session() and status='revoked');
create function mu2_private.membership_transition()
returns trigger language plpgsql security invoker set search_path = ''
as $fn$
begin
  if new.owner_user_id is distinct from old.owner_user_id
    or new.member_user_id is distinct from old.member_user_id then
    raise exception 'membership identity is immutable' using errcode='42501';
  end if;
  if current_user='authenticated' and new.status is distinct from old.status and new.status <> 'revoked' then
    raise exception 'membership activation is trusted-service-only' using errcode='42501';
  end if;
  if new.status='revoked' and old.status<>'revoked' then new.revoked_at:=now(); end if;
  return new;
end
$fn$;
revoke all on function mu2_private.membership_transition() from public, anon, authenticated, service_role;
create trigger mu2_membership_transition before update on public.vault_memberships
for each row execute function mu2_private.membership_transition();
create function mu2_private.member_projection(p_owner uuid, p_domain text, p_offset integer, p_limit integer)
returns table(id text, data jsonb) language plpgsql stable security definer set search_path=''
as $fn$
declare keys text[]; table_name text;
begin
  if not mu2_private.verified_session() or p_owner is null or p_owner=auth.uid()
    or not exists(select 1 from mu2_private.family_release f where f.enabled and f.owner_id=p_owner and f.member_id=auth.uid())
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
create unique index vault_one_live_member on public.vault_memberships(owner_user_id)
  where status in ('invited','pending','active');
create table mu2_private.enrollment_rate (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  window_at timestamptz not null,
  attempts integer not null check(attempts between 1 and 3)
);
alter table mu2_private.enrollment_rate enable row level security;
alter table mu2_private.enrollment_rate force row level security;
revoke all on mu2_private.enrollment_rate from public,anon,authenticated,service_role;
-- Remove generic direct activation path. Owner revocation via existing RLS stays available.

create function mu2_private.enrollment(p_action text,p_peer uuid,p_invitation uuid)
returns uuid language plpgsql volatile security definer set search_path=''
as $fn$
declare
  actor uuid := auth.uid();
  sid text := auth.jwt()->>'session_id';
  now_at timestamptz := clock_timestamp();
  result uuid;
  affected integer;
  current_row public.vault_memberships%rowtype;
  lock_owner_id uuid;
begin
  if not mu2_private.verified_session() or actor is null or p_peer is null or actor=p_peer
    or not exists(select 1 from auth.users u where u.id=actor and u.email_confirmed_at is not null)
    or not exists(select 1 from auth.sessions s where s.user_id=actor and s.id::text=sid)
    or not exists(select 1 from auth.users u where u.id=p_peer and u.email_confirmed_at is not null) then
    raise exception 'enrollment denied' using errcode='42501';
  end if;
  if p_action not in ('invite','accept') or p_action is null then
    raise exception 'invalid enrollment action' using errcode='22023';
  end if;
  lock_owner_id := case when p_action='invite' then actor else p_peer end;
  if not exists(select 1 from mu2_private.family_release f where f.enabled and f.owner_id=lock_owner_id
    and f.member_id=case when p_action='invite' then p_peer else actor end) then
    raise exception 'enrollment denied' using errcode='42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(lock_owner_id::text, 615));
  if p_action='invite' then
    if p_invitation is not null then raise exception 'invalid invitation request' using errcode='22023'; end if;
    select * into current_row from public.vault_memberships
      where owner_user_id=actor and member_user_id=p_peer for update;
    if found and current_row.status='invited' and current_row.expires_at>now_at then
      return current_row.invitation_id;
    end if;
    if exists(select 1 from public.vault_memberships where owner_user_id=actor
      and (status='active' or (status in ('invited','pending') and expires_at>now_at))) then
      raise exception 'enrollment denied' using errcode='42501';
    end if;
    -- Fixed one-hour window, max 3 successful new invitations. Duplicate retry is free.
    insert into mu2_private.enrollment_rate as r(owner_id,window_at,attempts) values(actor,now_at,1)
      on conflict(owner_id) do update set
        attempts=case when r.window_at<=now_at-interval '1 hour' then 1 else r.attempts+1 end,
        window_at=case when r.window_at<=now_at-interval '1 hour' then now_at else r.window_at end
      where r.window_at<=now_at-interval '1 hour' or r.attempts<3;
    get diagnostics affected=row_count;
    if affected<>1 then raise exception 'invitation limit' using errcode='PT429'; end if;
    update public.vault_memberships set status='revoked'
      where owner_user_id=actor and status in ('invited','pending') and (expires_at is null or expires_at<=now_at);
    result:=gen_random_uuid();
    insert into public.vault_memberships(owner_user_id,member_user_id,role,status,invited_at,invitation_id,expires_at)
      values(actor,p_peer,'member','invited',now_at,result,now_at+interval '24 hours')
      on conflict(owner_user_id,member_user_id) do update
        set role='member',status='invited',invited_at=excluded.invited_at,
            invitation_id=excluded.invitation_id,expires_at=excluded.expires_at,activated_at=null,revoked_at=null
        where vault_memberships.status='revoked';
    get diagnostics affected=row_count;
    if affected<>1 then raise exception 'enrollment denied' using errcode='42501'; end if;
    return result;
  end if;
  -- Only the authenticated intended recipient can accept an exact current invitation.
  if p_invitation is null then raise exception 'enrollment denied' using errcode='42501'; end if;
  select * into current_row from public.vault_memberships
    where owner_user_id=p_peer and member_user_id=actor and role='member' for update;
  if not found or current_row.invitation_id is distinct from p_invitation then
    raise exception 'enrollment denied' using errcode='42501';
  end if;
  if current_row.status='active' then return p_invitation; end if;
  if current_row.status<>'invited' or current_row.expires_at is null or current_row.expires_at<=now_at then
    raise exception 'enrollment denied' using errcode='42501';
  end if;
  update public.vault_memberships set status='active',activated_at=now_at
    where owner_user_id=p_peer and member_user_id=actor and invitation_id=p_invitation and status='invited';
  get diagnostics affected=row_count;
  if affected<>1 then raise exception 'enrollment denied' using errcode='42501'; end if;
  return p_invitation;
end $fn$;
revoke all on function mu2_private.enrollment(text,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function mu2_private.enrollment(text,uuid,uuid) to authenticated;
create function public.vault_enrollment(p_action text,p_peer uuid,p_invitation uuid default null)
returns uuid language sql volatile security invoker set search_path=''
as $fn$ select mu2_private.enrollment(p_action,p_peer,p_invitation) $fn$;
revoke all on function public.vault_enrollment(text,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.vault_enrollment(text,uuid,uuid) to authenticated;
-- Scope lookup is independent of membership existence. A configured recipient
-- must never fall back to the writable owner app before an invite or after revoke.
create function mu2_private.family_scope()
returns table(kind text,owner_id uuid,invitation_id uuid)
language sql stable security definer set search_path=''
as $fn$
 select case when f.owner_id=auth.uid() then 'owner'
             when f.enabled and m.status='active' then 'member'
             when f.enabled and m.status='invited' and m.expires_at>now() then 'invited'
             else 'locked' end,
        f.owner_id,case when f.enabled and m.status='invited' and m.expires_at>now() then m.invitation_id else null end
 from mu2_private.family_release f
 left join public.vault_memberships m on m.owner_user_id=f.owner_id and m.member_user_id=f.member_id
 where mu2_private.verified_session() and auth.uid() in (f.owner_id,f.member_id)
 $fn$;
revoke all on function mu2_private.family_scope() from public,anon,authenticated,service_role;
grant execute on function mu2_private.family_scope() to authenticated;
create function public.vault_family_scope()
returns table(kind text,owner_id uuid,invitation_id uuid)
language sql stable security invoker set search_path=''
as $fn$ select * from mu2_private.family_scope() $fn$;
revoke all on function public.vault_family_scope() from public,anon,authenticated,service_role;
grant execute on function public.vault_family_scope() to authenticated;
create function mu2_private.family_peer()
returns uuid language sql stable security definer set search_path=''
as $fn$
 select f.member_id from mu2_private.family_release f
 where f.enabled and f.owner_id=auth.uid() and mu2_private.verified_session()
 $fn$;
revoke all on function mu2_private.family_peer() from public,anon,authenticated,service_role;
grant execute on function mu2_private.family_peer() to authenticated;
create function public.vault_family_peer()
returns uuid language sql stable security invoker set search_path=''
as $fn$ select mu2_private.family_peer() $fn$;
revoke all on function public.vault_family_peer() from public,anon,authenticated,service_role;
grant execute on function public.vault_family_peer() to authenticated;
create function mu2_private.family_peer_identity()
returns jsonb language sql stable security definer set search_path=''
as $fn$
 select jsonb_build_object('id', f.member_id, 'email_hint',
   left(split_part(u.email,'@',1),least(2,greatest(0,length(split_part(u.email,'@',1))-1)))||'***@'||split_part(u.email,'@',2))
 from mu2_private.family_release f join auth.users u on u.id=f.member_id
 where f.enabled and f.owner_id=auth.uid() and mu2_private.verified_session()
 and u.email_confirmed_at is not null and u.email is not null
 and length(split_part(u.email,'@',1))>0 and length(split_part(u.email,'@',2))>0
$fn$;
revoke all on function mu2_private.family_peer_identity() from public,anon,authenticated,service_role;
grant execute on function mu2_private.family_peer_identity() to authenticated;
create function public.vault_family_peer_identity()
returns jsonb language sql stable security invoker set search_path=''
as $fn$ select mu2_private.family_peer_identity() $fn$;
revoke all on function public.vault_family_peer_identity() from public,anon,authenticated,service_role;
grant execute on function public.vault_family_peer_identity() to authenticated;
commit;
notify pgrst,'reload schema';
