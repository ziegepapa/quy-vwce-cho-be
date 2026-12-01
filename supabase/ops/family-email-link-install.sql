-- Additive hosted email-link flow. No membership or financial row mutation.
begin;
set local lock_timeout='5s';
set local statement_timeout='30s';
do $guard$ begin
 if to_regprocedure('mu2_private.enrollment(text,uuid,uuid)') is null or to_regprocedure('public.vault_family_peer()') is null
 then raise exception 'family release missing'; end if;
end $guard$;
-- Invitation proof is separate from the public membership ID. The recipient
-- cannot obtain this secret through scope or membership queries.
create table mu2_private.family_link_proofs(
 owner_id uuid primary key references auth.users(id) on delete cascade,
 member_id uuid not null references auth.users(id) on delete cascade,
 invitation_id uuid not null,
 token_hash bytea not null check(octet_length(token_hash)=32),
 email_hash bytea not null check(octet_length(email_hash)=32),
 issued_at timestamptz not null
);
alter table mu2_private.family_link_proofs enable row level security;
alter table mu2_private.family_link_proofs force row level security;
revoke all on mu2_private.family_link_proofs from public,anon,authenticated,service_role;

create function mu2_private.email_invite(p_email text)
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
create function mu2_private.accept_email_link(p_owner uuid,p_secret text)
returns uuid language plpgsql volatile security definer set search_path=''
as $fn$
declare actor uuid:=auth.uid(); proof mu2_private.family_link_proofs%rowtype; invite uuid;
begin
 if not mu2_private.verified_session() or actor is null or p_owner is null or p_secret is null
 or p_secret !~ '^[0-9a-f]{64}$' then raise exception 'invitation denied' using errcode='42501'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_owner::text,615));
 select * into proof from mu2_private.family_link_proofs where owner_id=p_owner and member_id=actor for update;
 if not found or proof.token_hash is distinct from sha256(convert_to(p_secret,'UTF8'))
 or not exists(select 1 from auth.users u where u.id=actor and u.email_confirmed_at is not null
 and sha256(convert_to(lower(u.email),'UTF8'))=proof.email_hash)
 or not exists(select 1 from public.vault_memberships m where m.owner_user_id=p_owner and m.member_user_id=actor
 and m.invitation_id=proof.invitation_id and m.status='invited' and m.expires_at>now())
 then raise exception 'invitation denied' using errcode='42501'; end if;
 invite:=mu2_private.enrollment('accept',p_owner,proof.invitation_id);
 delete from mu2_private.family_link_proofs where owner_id=p_owner;
 return invite;
end $fn$;
revoke all on function mu2_private.email_invite(text),mu2_private.accept_email_link(uuid,text) from public,anon,authenticated,service_role;
grant execute on function mu2_private.email_invite(text),mu2_private.accept_email_link(uuid,text) to authenticated;
create function public.vault_email_invite(p_email text) returns text
language sql volatile security invoker set search_path=''
as $fn$ select mu2_private.email_invite(p_email) $fn$;
create function public.vault_accept_email_link(p_owner uuid,p_secret text) returns uuid
language sql volatile security invoker set search_path=''
as $fn$ select mu2_private.accept_email_link(p_owner,p_secret) $fn$;
revoke all on function public.vault_email_invite(text),public.vault_accept_email_link(uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.vault_email_invite(text),public.vault_accept_email_link(uuid,text) to authenticated;
-- Critical: the older invitation-ID-only API must not be a bypass.
revoke all on function public.vault_enrollment(text,uuid,uuid),mu2_private.enrollment(text,uuid,uuid) from public,anon,authenticated,service_role;
-- BEGIN ASSIGNED RECIPIENT LOOKUP
-- Owner only: never enumerate accounts or return a recipient to a member.
create or replace function mu2_private.assigned_recipient_email() returns text
language sql stable security definer set search_path=''
as $fn$
 select lower(u.email) from mu2_private.family_release f
 join auth.users u on u.id=f.member_id
 where f.enabled and f.owner_id=auth.uid() and mu2_private.verified_session()
 and u.email_confirmed_at is not null
$fn$;
revoke all on function mu2_private.assigned_recipient_email() from public,anon,authenticated,service_role;
grant execute on function mu2_private.assigned_recipient_email() to authenticated;
create or replace function public.vault_assigned_recipient_email() returns text
language sql stable security invoker set search_path=''
as $fn$ select mu2_private.assigned_recipient_email() $fn$;
revoke all on function public.vault_assigned_recipient_email() from public,anon,authenticated,service_role;
grant execute on function public.vault_assigned_recipient_email() to authenticated;
-- END ASSIGNED RECIPIENT LOOKUP
commit;
notify pgrst,'reload schema';
