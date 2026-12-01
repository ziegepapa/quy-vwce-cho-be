-- Experimental disposable E2EE transport. Never apply to production.
-- Separate schema/rows; existing plaintext sync is intentionally untouched.
begin;
do $guard$
begin
  if not exists(select 1 from pg_roles where rolname='mu2_disposable_marker' and not rolcanlogin)
    or not exists(select 1 from pg_roles where rolname='h5_disposable_003_marker' and not rolcanlogin)
    or to_regclass('mu2_private.family_release') is null
    or to_regprocedure('mu2_private.verified_session()') is null
    then raise exception 'E2EE refuses non-rehearsal execution'; end if;
end $guard$;
create function mu2_private.valid_e2ee_envelope(e jsonb) returns boolean
language sql immutable security invoker set search_path=''
as $fn$
 select case when jsonb_typeof(e)='object' then
   e ?& array['v','alg','iv','ct'] and (e-array['v','alg','iv','ct'])='{}'::jsonb
   and e->'v'='1'::jsonb and e->>'alg'='A256GCM'
   and jsonb_typeof(e->'iv')='string' and (e->>'iv') ~ '^[A-Za-z0-9_-]{16}$'
   and jsonb_typeof(e->'ct')='string' and length(e->>'ct') between 22 and 11184832
   and (e->>'ct') ~ '^[A-Za-z0-9_-]+$'
 else false end
$fn$;
revoke all on function mu2_private.valid_e2ee_envelope(jsonb) from public,anon,authenticated,service_role;
create table mu2_private.e2ee_revisions (
 owner_id uuid primary key references auth.users(id) on delete cascade,
 epoch integer not null check(epoch>=1),
 owner_keys jsonb not null,
 member_keys jsonb,
 member_id uuid references auth.users(id),
 invitation_id uuid,
 check ((member_keys is null and member_id is null and invitation_id is null) or (member_keys is not null and member_id is not null and invitation_id is not null)),
 revision bigint not null check(revision between 1 and 9007199254740991),
 owner_cipher jsonb not null check(mu2_private.valid_e2ee_envelope(owner_cipher) is true),
 member_cipher jsonb not null check(mu2_private.valid_e2ee_envelope(member_cipher) is true)
);
alter table mu2_private.e2ee_revisions enable row level security;
alter table mu2_private.e2ee_revisions force row level security;
revoke all on mu2_private.e2ee_revisions from public,anon,authenticated,service_role;

create function mu2_private.e2ee_read_owner() returns jsonb
language sql stable security definer set search_path=''
as $fn$
 select jsonb_build_object('epoch',r.epoch,'revision',r.revision,'owner',r.owner_cipher,'projection',r.member_cipher)
 from mu2_private.e2ee_revisions r join mu2_private.family_release f on f.owner_id=r.owner_id
 where r.owner_id=auth.uid() and mu2_private.verified_session()
$fn$;
create function mu2_private.e2ee_read_member() returns jsonb
language sql stable security definer set search_path=''
as $fn$
 select jsonb_build_object('epoch',r.epoch,'revision',r.revision,'projection',r.member_cipher)
 from mu2_private.e2ee_revisions r
 join mu2_private.family_release f on f.owner_id=r.owner_id
 join public.vault_memberships m on m.owner_user_id=f.owner_id and m.member_user_id=f.member_id
 where f.enabled and f.member_id=auth.uid() and m.role='member' and m.status='active'
 and r.member_id=m.member_user_id and r.invitation_id=m.invitation_id
 and r.member_keys is not null and mu2_private.verified_session()
$fn$;
create function mu2_private.e2ee_publish(p_expected bigint,p_epoch integer,p_owner jsonb,p_projection jsonb) returns boolean
language plpgsql volatile security definer set search_path=''
as $fn$
declare actor uuid:=auth.uid(); affected integer;
begin
 if not mu2_private.verified_session() or not exists(select 1 from mu2_private.family_release where owner_id=actor)
 then raise exception 'encrypted vault denied' using errcode='42501'; end if;
 if p_expected is null or p_expected<1 or p_expected>=9007199254740991 or p_epoch is null or p_epoch<1
 or mu2_private.valid_e2ee_envelope(p_owner) is not true or mu2_private.valid_e2ee_envelope(p_projection) is not true
 then raise exception 'invalid encrypted payload' using errcode='22023'; end if;
 update mu2_private.e2ee_revisions set revision=p_expected+1,owner_cipher=p_owner,member_cipher=p_projection
 where owner_id=actor and revision=p_expected and epoch=p_epoch
 and (member_keys is null or exists(select 1 from mu2_private.family_release f
 join public.vault_memberships m on m.owner_user_id=f.owner_id and m.member_user_id=f.member_id
 where f.enabled and f.owner_id=actor and m.role='member' and m.status='active'
 and m.member_user_id=e2ee_revisions.member_id and m.invitation_id=e2ee_revisions.invitation_id));
 get diagnostics affected=row_count;
 return affected=1;
end $fn$;
revoke all on function mu2_private.e2ee_read_owner(),mu2_private.e2ee_read_member(),mu2_private.e2ee_publish(bigint,integer,jsonb,jsonb) from public,anon,authenticated,service_role;
grant execute on function mu2_private.e2ee_read_owner(),mu2_private.e2ee_read_member(),mu2_private.e2ee_publish(bigint,integer,jsonb,jsonb) to authenticated;
create function public.vault_e2ee_read_owner() returns jsonb
language sql stable security invoker set search_path=''
as $fn$ select mu2_private.e2ee_read_owner() $fn$;
create function public.vault_e2ee_read_member() returns jsonb
language sql stable security invoker set search_path=''
as $fn$ select mu2_private.e2ee_read_member() $fn$;
create function public.vault_e2ee_publish(p_expected bigint,p_epoch integer,p_owner jsonb,p_projection jsonb) returns boolean
language sql volatile security invoker set search_path=''
as $fn$ select mu2_private.e2ee_publish(p_expected,p_epoch,p_owner,p_projection) $fn$;
revoke all on function public.vault_e2ee_read_owner(),public.vault_e2ee_read_member(),public.vault_e2ee_publish(bigint,integer,jsonb,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.vault_e2ee_read_owner(),public.vault_e2ee_read_member(),public.vault_e2ee_publish(bigint,integer,jsonb,jsonb) to authenticated;

-- Wrapped keys only. Atomic first publish / epoch rotation; never persist recovery or pairing codes.
create function mu2_private.valid_e2ee_keys(e jsonb,p_owner boolean) returns boolean
language sql immutable security invoker set search_path=''
as $fn$
 select case when jsonb_typeof(e)='object' then
 e->'v'='1'::jsonb
 and e ?& case when p_owner then array['v','owner','projection'] else array['v','projection'] end
 and (e-case when p_owner then array['v','owner','projection'] else array['v','projection'] end)='{}'::jsonb
 and mu2_private.valid_e2ee_envelope(e->'projection') is true and length(e->'projection'->>'ct')<=256
 and (not p_owner or (mu2_private.valid_e2ee_envelope(e->'owner') is true and length(e->'owner'->>'ct')<=256))
 else false end
$fn$;
revoke all on function mu2_private.valid_e2ee_keys(jsonb,boolean) from public,anon,authenticated,service_role;
alter table mu2_private.e2ee_revisions add check(mu2_private.valid_e2ee_keys(owner_keys,true) is true);
alter table mu2_private.e2ee_revisions add check(member_keys is null or mu2_private.valid_e2ee_keys(member_keys,false) is true);
create function mu2_private.e2ee_commit_epoch(p_expected bigint,p_epoch integer,p_owner jsonb,p_projection jsonb,p_keys jsonb)
returns boolean language plpgsql volatile security definer set search_path=''
as $fn$
declare actor uuid:=auth.uid(); affected integer;
begin
 if actor is null or not mu2_private.verified_session() or not exists(select 1 from mu2_private.family_release where owner_id=actor)
 then raise exception 'encrypted vault denied' using errcode='42501'; end if;
 if p_expected is null or p_expected<0 or p_expected>=9007199254740991 or p_epoch is null or p_epoch<1
 or mu2_private.valid_e2ee_envelope(p_owner) is not true or mu2_private.valid_e2ee_envelope(p_projection) is not true
 or mu2_private.valid_e2ee_keys(p_keys,true) is not true
 then raise exception 'invalid encrypted payload' using errcode='22023'; end if;
 if p_expected=0 and p_epoch=1 then
   insert into mu2_private.e2ee_revisions(owner_id,epoch,revision,owner_cipher,member_cipher,owner_keys)
   values(actor,1,1,p_owner,p_projection,p_keys) on conflict(owner_id) do nothing;
 elsif p_expected>0 and p_epoch>1 then
   update mu2_private.e2ee_revisions set epoch=p_epoch,revision=p_expected+1,owner_cipher=p_owner,member_cipher=p_projection,
     owner_keys=p_keys,member_keys=null,member_id=null,invitation_id=null
   where owner_id=actor and epoch=p_epoch-1 and revision=p_expected;
 else raise exception 'invalid epoch transition' using errcode='22023';
 end if;
 get diagnostics affected=row_count;
 return affected=1;
end $fn$;
create function mu2_private.e2ee_pair(p_epoch integer,p_member uuid,p_invitation uuid,p_keys jsonb)
returns boolean language plpgsql volatile security definer set search_path=''
as $fn$
declare actor uuid:=auth.uid(); affected integer;
begin
 if actor is null or not mu2_private.verified_session() or p_member is null or p_invitation is null
 or not exists(select 1 from mu2_private.family_release f join public.vault_memberships m
 on m.owner_user_id=f.owner_id and m.member_user_id=f.member_id
 where f.enabled and f.owner_id=actor and f.member_id=p_member and m.status='active' and m.role='member' and m.invitation_id=p_invitation)
 then raise exception 'encrypted pairing denied' using errcode='42501'; end if;
 if p_epoch is null or p_epoch<1 or mu2_private.valid_e2ee_keys(p_keys,false) is not true
 then raise exception 'invalid wrapped keys' using errcode='22023'; end if;
 -- A new invitation after revocation requires a new epoch, never rewrap an old projection key.
 update mu2_private.e2ee_revisions set member_keys=p_keys,member_id=p_member,invitation_id=p_invitation
 where owner_id=actor and epoch=p_epoch and member_keys is null;
 get diagnostics affected=row_count;
 return affected=1;
end $fn$;
create function mu2_private.e2ee_owner_keys() returns jsonb
language sql stable security definer set search_path=''
as $fn$
 select jsonb_build_object('epoch',r.epoch,'keys',r.owner_keys) from mu2_private.e2ee_revisions r
 join mu2_private.family_release f on f.owner_id=r.owner_id where r.owner_id=auth.uid() and mu2_private.verified_session()
$fn$;
create function mu2_private.e2ee_member_keys() returns jsonb
language sql stable security definer set search_path=''
as $fn$
 select jsonb_build_object('epoch',r.epoch,'vaultId',r.owner_id,'memberId',r.member_id,'invitationId',r.invitation_id,'keys',r.member_keys)
 from mu2_private.e2ee_revisions r join mu2_private.family_release f on f.owner_id=r.owner_id
 join public.vault_memberships m on m.owner_user_id=f.owner_id and m.member_user_id=f.member_id
 where f.enabled and f.member_id=auth.uid() and m.role='member' and m.status='active'
 and r.member_id=m.member_user_id and r.invitation_id=m.invitation_id and r.member_keys is not null and mu2_private.verified_session()
$fn$;
revoke all on function mu2_private.e2ee_commit_epoch(bigint,integer,jsonb,jsonb,jsonb) from public,anon,authenticated,service_role;
grant execute on function mu2_private.e2ee_commit_epoch(bigint,integer,jsonb,jsonb,jsonb) to authenticated;
create function public.vault_e2ee_commit_epoch(p_expected bigint,p_epoch integer,p_owner jsonb,p_projection jsonb,p_keys jsonb) returns boolean language sql volatile security invoker set search_path=''
as $fn$ select mu2_private.e2ee_commit_epoch(p_expected,p_epoch,p_owner,p_projection,p_keys) $fn$;
revoke all on function public.vault_e2ee_commit_epoch(bigint,integer,jsonb,jsonb,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.vault_e2ee_commit_epoch(bigint,integer,jsonb,jsonb,jsonb) to authenticated;
revoke all on function mu2_private.e2ee_pair(integer,uuid,uuid,jsonb) from public,anon,authenticated,service_role;
grant execute on function mu2_private.e2ee_pair(integer,uuid,uuid,jsonb) to authenticated;
create function public.vault_e2ee_pair(p_epoch integer,p_member uuid,p_invitation uuid,p_keys jsonb) returns boolean language sql volatile security invoker set search_path=''
as $fn$ select mu2_private.e2ee_pair(p_epoch,p_member,p_invitation,p_keys) $fn$;
revoke all on function public.vault_e2ee_pair(integer,uuid,uuid,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.vault_e2ee_pair(integer,uuid,uuid,jsonb) to authenticated;
revoke all on function mu2_private.e2ee_owner_keys() from public,anon,authenticated,service_role;
grant execute on function mu2_private.e2ee_owner_keys() to authenticated;
create function public.vault_e2ee_owner_keys() returns jsonb language sql stable security invoker set search_path=''
as $fn$ select mu2_private.e2ee_owner_keys() $fn$;
revoke all on function public.vault_e2ee_owner_keys() from public,anon,authenticated,service_role;
grant execute on function public.vault_e2ee_owner_keys() to authenticated;
revoke all on function mu2_private.e2ee_member_keys() from public,anon,authenticated,service_role;
grant execute on function mu2_private.e2ee_member_keys() to authenticated;
create function public.vault_e2ee_member_keys() returns jsonb language sql stable security invoker set search_path=''
as $fn$ select mu2_private.e2ee_member_keys() $fn$;
revoke all on function public.vault_e2ee_member_keys() from public,anon,authenticated,service_role;
grant execute on function public.vault_e2ee_member_keys() to authenticated;
commit;
notify pgrst,'reload schema';
