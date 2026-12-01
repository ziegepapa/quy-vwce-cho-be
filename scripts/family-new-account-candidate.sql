-- Disposable only: prove invitation before an account exists; never deploy this file to hosted.
begin;
do $guard$
begin
 if not exists(select 1 from pg_roles where rolname='mu2_disposable_marker' and not rolcanlogin)
 or not exists(select 1 from pg_roles where rolname='h5_disposable_003_marker' and not rolcanlogin)
 or to_regclass('mu2_private.family_release') is null
 or to_regclass('mu2_private.family_link_proofs') is null
 then raise exception 'new-account invitation refuses hosted execution'; end if;
end $guard$;
create table mu2_private.new_account_invites(
 owner_id uuid primary key references auth.users(id) on delete cascade,
 email_hash bytea not null check(octet_length(email_hash)=32),
 token_hash bytea not null check(octet_length(token_hash)=32),
 invitation_id uuid not null unique,
 issued_at timestamptz not null,
 expires_at timestamptz not null check(expires_at>issued_at)
);
alter table mu2_private.new_account_invites enable row level security;
alter table mu2_private.new_account_invites force row level security;
revoke all on mu2_private.new_account_invites from public,anon,authenticated,service_role;

create function mu2_private.reserve_new_account(p_email text) returns text
language plpgsql volatile security definer set search_path=''
as $fn$
declare actor uuid:=auth.uid(); recipient text:=lower(trim(p_email)); t timestamptz; secret text; n integer;
begin
 if actor is null or not mu2_private.verified_session() or not exists(
 select 1 from mu2_private.family_release f where f.owner_id=actor and f.enabled)
 or recipient is null or length(recipient)>254
 or recipient !~ '^[^[:space:]@<>]+@[^[:space:]@<>]+[.][^[:space:]@<>]+$'
 then raise exception 'new-account invitation denied' using errcode='42501'; end if;
 perform pg_advisory_xact_lock(hashtextextended(actor::text,615));
 t:=clock_timestamp();
 -- A second family member is not permitted. Never revoke or replace the real member silently.
 if exists(select 1 from public.vault_memberships m where m.owner_user_id=actor and m.status in ('active','pending','invited'))
 or exists(select 1 from auth.users u where lower(u.email)=recipient and (u.email_confirmed_at is not null or u.id=actor))
 then raise exception 'new-account invitation denied' using errcode='42501'; end if;
 if exists(select 1 from mu2_private.new_account_invites where owner_id=actor and expires_at>t)
 then raise exception 'cancel the pending invitation before creating another' using errcode='PT429'; end if;
 insert into mu2_private.enrollment_rate as r(owner_id,window_at,attempts) values(actor,t,1)
 on conflict(owner_id) do update set attempts=case when r.window_at<=t-interval '1 hour' then 1 else r.attempts+1 end,
 window_at=case when r.window_at<=t-interval '1 hour' then t else r.window_at end
 where r.window_at<=t-interval '1 hour' or r.attempts<3;
 get diagnostics n=row_count;
 if n<>1 then raise exception 'invitation limit' using errcode='PT429'; end if;
 secret:=replace(gen_random_uuid()::text,'-','')||replace(gen_random_uuid()::text,'-','');
 insert into mu2_private.new_account_invites(owner_id,email_hash,token_hash,invitation_id,issued_at,expires_at)
 values(actor,sha256(convert_to(recipient,'UTF8')),sha256(convert_to(secret,'UTF8')),gen_random_uuid(),t,t+interval '24 hours')
 on conflict(owner_id) do update set email_hash=excluded.email_hash,token_hash=excluded.token_hash,invitation_id=excluded.invitation_id,issued_at=excluded.issued_at,expires_at=excluded.expires_at;
 return secret;
end $fn$;
create function mu2_private.cancel_new_account() returns boolean
language plpgsql volatile security definer set search_path=''
as $fn$
declare actor uuid:=auth.uid(); n integer;
begin
 if actor is null or not mu2_private.verified_session() or not exists(select 1 from mu2_private.family_release where owner_id=actor and enabled)
 then raise exception 'invitation denied' using errcode='42501'; end if;
 perform pg_advisory_xact_lock(hashtextextended(actor::text,615));
 delete from mu2_private.new_account_invites where owner_id=actor;
 get diagnostics n=row_count; return n=1;
end $fn$;
create function mu2_private.claim_new_account(p_secret text) returns uuid
language plpgsql volatile security definer set search_path=''
as $fn$
declare actor uuid:=auth.uid(); target uuid; proof mu2_private.new_account_invites%rowtype; t timestamptz;
begin
 if actor is null or not mu2_private.verified_session() or p_secret is null or p_secret !~ '^[0-9a-f]{64}$'
 then raise exception 'invitation denied' using errcode='42501'; end if;
 select p.owner_id into target from mu2_private.new_account_invites p
 where p.token_hash=sha256(convert_to(p_secret,'UTF8'));
 if not found or target=actor then raise exception 'invitation denied' using errcode='42501'; end if;
 perform pg_advisory_xact_lock(hashtextextended(target::text,615));
 t:=clock_timestamp();
 select * into proof from mu2_private.new_account_invites where owner_id=target for update;
 if not found or proof.expires_at<=t or proof.token_hash is distinct from sha256(convert_to(p_secret,'UTF8'))
 or not exists(select 1 from auth.users u where u.id=actor and u.email_confirmed_at is not null
 and sha256(convert_to(lower(u.email),'UTF8'))=proof.email_hash)
 or not exists(select 1 from mu2_private.family_release f where f.owner_id=target and f.enabled)
 or exists(select 1 from public.vault_memberships m where m.owner_user_id=target and m.status in ('active','pending','invited'))
 then raise exception 'invitation denied' using errcode='42501'; end if;
 -- Atomic slot binding and membership activation, only after recipient authentication and proof.
 update mu2_private.family_release set member_id=actor where owner_id=target and enabled;
 insert into public.vault_memberships(owner_user_id,member_user_id,role,status,invitation_id,invited_at,activated_at,expires_at)
 values(target,actor,'member','active',proof.invitation_id,proof.issued_at,t,proof.expires_at)
 on conflict(owner_user_id,member_user_id) do update set role='member',status='active',invitation_id=excluded.invitation_id,
 invited_at=excluded.invited_at,activated_at=excluded.activated_at,expires_at=excluded.expires_at,revoked_at=null
 where vault_memberships.status='revoked';
 if not found then raise exception 'invitation denied' using errcode='42501'; end if;
 delete from mu2_private.new_account_invites where owner_id=target;
 return target;
end $fn$;
revoke all on function mu2_private.reserve_new_account(text) from public,anon,authenticated,service_role;
grant execute on function mu2_private.reserve_new_account(text) to authenticated;
create function public.vault_reserve_new_account(p_email text) returns text language sql volatile security invoker set search_path=''
as $fn$ select mu2_private.reserve_new_account(p_email) $fn$;
revoke all on function public.vault_reserve_new_account(text) from public,anon,authenticated,service_role;
grant execute on function public.vault_reserve_new_account(text) to authenticated;
revoke all on function mu2_private.cancel_new_account() from public,anon,authenticated,service_role;
grant execute on function mu2_private.cancel_new_account() to authenticated;
create function public.vault_cancel_new_account() returns boolean language sql volatile security invoker set search_path=''
as $fn$ select mu2_private.cancel_new_account() $fn$;
revoke all on function public.vault_cancel_new_account() from public,anon,authenticated,service_role;
grant execute on function public.vault_cancel_new_account() to authenticated;
revoke all on function mu2_private.claim_new_account(text) from public,anon,authenticated,service_role;
grant execute on function mu2_private.claim_new_account(text) to authenticated;
create function public.vault_claim_new_account(p_secret text) returns uuid language sql volatile security invoker set search_path=''
as $fn$ select mu2_private.claim_new_account(p_secret) $fn$;
revoke all on function public.vault_claim_new_account(text) from public,anon,authenticated,service_role;
grant execute on function public.vault_claim_new_account(text) to authenticated;
create or replace function mu2_private.email_invite(p_email text)
returns text language plpgsql volatile security definer set search_path=''
as $fn$
declare actor uuid:=auth.uid(); peer uuid; invite uuid; secret text; recipient text;
begin
 if not mu2_private.verified_session() or actor is null or p_email is null
 or length(p_email)>254 or p_email ~ '[[:space:][:cntrl:]]'
 then raise exception 'invitation denied' using errcode='42501'; end if;
 select f.member_id,lower(u.email) into peer,recipient from mu2_private.family_release f
 join auth.users u on u.id=f.member_id
 where f.enabled and f.owner_id=actor and u.email_confirmed_at is not null
 and lower(u.email)=lower(p_email);
 if not found then raise exception 'invitation denied' using errcode='42501'; end if;
 perform pg_advisory_xact_lock(hashtextextended(actor::text,615));
 if exists(select 1 from mu2_private.new_account_invites where owner_id=actor and expires_at>clock_timestamp()) then raise exception 'pending new account invitation' using errcode='PT429'; end if;
 if exists(select 1 from mu2_private.family_link_proofs where owner_id=actor and issued_at>clock_timestamp()-interval '10 seconds')
 then raise exception 'wait before issuing a new link' using errcode='PT429'; end if;
 invite:=mu2_private.enrollment('invite',peer,null);
 secret:=replace(gen_random_uuid()::text,'-','')||replace(gen_random_uuid()::text,'-','');
 insert into mu2_private.family_link_proofs(owner_id,member_id,invitation_id,token_hash,email_hash,issued_at)
 values(actor,peer,invite,sha256(convert_to(secret,'UTF8')),sha256(convert_to(recipient,'UTF8')),clock_timestamp())
 on conflict(owner_id) do update set member_id=excluded.member_id,invitation_id=excluded.invitation_id,
 token_hash=excluded.token_hash,email_hash=excluded.email_hash,issued_at=excluded.issued_at;
 return secret;
end $fn$;
create function mu2_private.new_account_status() returns jsonb
language sql stable security definer set search_path=''
as $fn$ select jsonb_build_object('pending',exists(select 1 from mu2_private.new_account_invites p where p.owner_id=f.owner_id and p.expires_at>now())) from mu2_private.family_release f where f.owner_id=auth.uid() and f.enabled and mu2_private.verified_session() $fn$;
revoke all on function mu2_private.new_account_status() from public,anon,authenticated,service_role;
grant execute on function mu2_private.new_account_status() to authenticated;
create function public.vault_new_account_status() returns jsonb language sql stable security invoker set search_path=''
as $fn$ select mu2_private.new_account_status() $fn$;
revoke all on function public.vault_new_account_status() from public,anon,authenticated,service_role;
grant execute on function public.vault_new_account_status() to authenticated;
commit;
notify pgrst,'reload schema';
