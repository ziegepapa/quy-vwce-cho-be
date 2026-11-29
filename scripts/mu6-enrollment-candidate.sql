-- Local-only enrollment rehearsal. NOT a hosted migration.
begin;
do $guard$
begin
  if not exists(select 1 from pg_roles where rolname='mu2_disposable_marker' and not rolcanlogin)
    or not exists(select 1 from pg_roles where rolname='h5_disposable_003_marker' and not rolcanlogin)
    or not exists(select 1 from pg_roles where rolname=current_user and (rolsuper or rolbypassrls))
    or to_regprocedure('public.vault_member_projection(uuid,text,integer,integer)') is null
    or exists(select 1 from public.vault_memberships where status<>'revoked') then
    raise exception 'enrollment refuses non-rehearsal or nonempty active membership';
  end if;
end $guard$;
alter table public.vault_memberships add column invitation_id uuid;
alter table public.vault_memberships add column expires_at timestamptz;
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
revoke insert,update on public.vault_memberships from service_role;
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
  if actor is null or p_peer is null or actor=p_peer
    or not exists(select 1 from auth.users u where u.id=actor and u.email_confirmed_at is not null)
    or not exists(select 1 from auth.sessions s where s.user_id=actor and s.id::text=sid)
    or not exists(select 1 from auth.users u where u.id=p_peer and u.email_confirmed_at is not null) then
    raise exception 'enrollment denied' using errcode='42501';
  end if;
  if p_action not in ('invite','accept') or p_action is null then
    raise exception 'invalid enrollment action' using errcode='22023';
  end if;
  lock_owner_id := case when p_action='invite' then actor else p_peer end;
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
commit;
notify pgrst,'reload schema';
