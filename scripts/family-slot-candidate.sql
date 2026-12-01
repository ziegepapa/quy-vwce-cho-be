-- Draft migration: disposable rehearsal only until physical-device acceptance.
-- Keep the singleton owner, allow the member slot to be empty.
begin;
set local lock_timeout='5s';
set local statement_timeout='30s';
do $guard$
begin
 if not exists(select 1 from pg_roles where rolname='mu2_disposable_marker' and not rolcanlogin)
 or not exists(select 1 from pg_roles where rolname='h5_disposable_003_marker' and not rolcanlogin)
 or to_regclass('mu2_private.family_release') is null
 or to_regclass('mu2_private.family_link_proofs') is null
 or to_regprocedure('mu2_private.enrollment(text,uuid,uuid)') is null
 then raise exception 'family slot candidate refuses non-disposable target'; end if;
end $guard$;
alter table mu2_private.family_release alter column member_id drop not null;

-- Never disclose unrelated accounts. This returns only the current owner's slot,
-- including the legacy assignment without an active membership.
create function mu2_private.family_slot() returns jsonb
language sql stable security definer set search_path=''
as $fn$
 select jsonb_build_object('memberId',f.member_id,'email',lower(u.email),
   'status',m.status,'expiresAt',m.expires_at)
 from mu2_private.family_release f
 left join auth.users u on u.id=f.member_id
 left join public.vault_memberships m on m.owner_user_id=f.owner_id and m.member_user_id=f.member_id
 and m.status in ('invited','pending','active')
 where f.enabled and f.owner_id=auth.uid() and mu2_private.verified_session()
$fn$;
revoke all on function mu2_private.family_slot() from public,anon,authenticated,service_role;
grant execute on function mu2_private.family_slot() to authenticated;
create function public.vault_family_slot() returns jsonb language sql stable security invoker set search_path=''
as $fn$ select mu2_private.family_slot() $fn$;
revoke all on function public.vault_family_slot() from public,anon,authenticated,service_role;
grant execute on function public.vault_family_slot() to authenticated;

-- One atomic, owner-only operation. Expected peer prevents a stale device from
-- removing a different newly selected member. Keep historical revocation rows.
create function mu2_private.remove_family_member(p_member uuid) returns boolean
language plpgsql volatile security definer set search_path=''
as $fn$
declare actor uuid:=auth.uid(); peer uuid;
begin
 if actor is null or p_member is null or not mu2_private.verified_session() then
  raise exception 'family removal denied' using errcode='42501';
 end if;
 perform pg_advisory_xact_lock(hashtextextended(actor::text,615));
 select f.member_id into peer from mu2_private.family_release f
 where f.enabled and f.owner_id=actor for update;
 if not found or peer is distinct from p_member then
  raise exception 'family removal denied' using errcode='42501';
 end if;
 update public.vault_memberships set status='revoked'
 where owner_user_id=actor and member_user_id=peer and status in ('invited','pending','active');
 delete from mu2_private.family_link_proofs where owner_id=actor;
 update mu2_private.family_release set member_id=null where owner_id=actor;
 return true;
end $fn$;
revoke all on function mu2_private.remove_family_member(uuid) from public,anon,authenticated,service_role;
grant execute on function mu2_private.remove_family_member(uuid) to authenticated;
create function public.vault_remove_family_member(p_member uuid) returns boolean
language sql volatile security invoker set search_path=''
as $fn$ select mu2_private.remove_family_member(p_member) $fn$;
revoke all on function public.vault_remove_family_member(uuid) from public,anon,authenticated,service_role;
grant execute on function public.vault_remove_family_member(uuid) to authenticated;

-- Existing confirmed Auth accounts only. No account creation, public signup,
-- email delivery or access before explicit recipient consent.
create or replace function mu2_private.email_invite(p_email text)
returns text language plpgsql volatile security definer set search_path=''
as $fn$
declare actor uuid:=auth.uid(); assigned uuid; peer uuid; invite uuid; secret text; recipient text;
begin
 if not mu2_private.verified_session() or actor is null or p_email is null
 or length(p_email)>254 or p_email !~ '^[^[:space:]@<>]+@[^[:space:]@<>]+[.][^[:space:]@<>]+$'
 then raise exception 'invitation denied' using errcode='42501'; end if;
 perform pg_advisory_xact_lock(hashtextextended(actor::text,615));
 select f.member_id into assigned from mu2_private.family_release f
 where f.enabled and f.owner_id=actor for update;
 if not found then raise exception 'invitation denied' using errcode='42501'; end if;
 select u.id,lower(u.email) into peer,recipient from auth.users u
 where lower(u.email)=lower(p_email) and u.email_confirmed_at is not null and u.id<>actor
 and u.deleted_at is null and (u.banned_until is null or u.banned_until<=now());
 if not found or (assigned is not null and assigned<>peer)
 then raise exception 'invitation denied' using errcode='42501'; end if;
 if exists(select 1 from mu2_private.family_link_proofs where owner_id=actor and issued_at>clock_timestamp()-interval '10 seconds')
 then raise exception 'wait before issuing a new link' using errcode='PT429'; end if;
 -- New assignment and link creation share one transaction; failure rolls back both.
 if assigned is null then
  update mu2_private.family_release set member_id=peer where owner_id=actor;
 end if;
 invite:=mu2_private.enrollment('invite',peer,null);
 secret:=replace(gen_random_uuid()::text,'-','')||replace(gen_random_uuid()::text,'-','');
 insert into mu2_private.family_link_proofs(owner_id,member_id,invitation_id,token_hash,email_hash,issued_at)
 values(actor,peer,invite,sha256(convert_to(secret,'UTF8')),sha256(convert_to(recipient,'UTF8')),clock_timestamp())
 on conflict(owner_id) do update set member_id=excluded.member_id,invitation_id=excluded.invitation_id,
 token_hash=excluded.token_hash,email_hash=excluded.email_hash,issued_at=excluded.issued_at;
 return secret;
end $fn$;
-- Keep the legacy UUID-only enrollment path revoked.
revoke all on function public.vault_enrollment(text,uuid,uuid),mu2_private.enrollment(text,uuid,uuid) from public,anon,authenticated,service_role;
commit;
notify pgrst,'reload schema';
