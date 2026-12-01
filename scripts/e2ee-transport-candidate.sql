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

-- Disposable only. Keep the legacy source intact until independent restore and explicit cleanup.
create table mu2_private.e2ee_cutover(
 owner_id uuid primary key references auth.users(id) on delete cascade,
 stage text not null check(stage in ('frozen','active'))
);
alter table mu2_private.e2ee_cutover enable row level security;
alter table mu2_private.e2ee_cutover force row level security;
revoke all on mu2_private.e2ee_cutover from public,anon,authenticated,service_role;
create function mu2_private.e2ee_block_legacy_write() returns trigger
language plpgsql volatile security definer set search_path=''
as $fn$
declare before_id uuid; after_id uuid;
begin
 -- This disposable gate targets the Data API's READ COMMITTED transactions.
 if current_setting('transaction_isolation')<>'read committed' then
   raise exception 'unsupported legacy write isolation during rehearsal' using errcode='42501'; end if;
 if tg_table_name='profiles' then
   if tg_op<>'INSERT' then before_id:=old.id; end if;
   if tg_op<>'DELETE' then after_id:=new.id; end if;
 else
   if tg_op<>'INSERT' then before_id:=old.user_id; end if;
   if tg_op<>'DELETE' then after_id:=new.user_id; end if;
 end if;
 if exists(select 1 from mu2_private.e2ee_cutover where owner_id in (before_id,after_id)) then
   raise exception 'legacy vault frozen; encrypted client required' using errcode='42501';
 end if;
 if tg_op='DELETE' then return old; end if;
 return new;
end $fn$;
revoke all on function mu2_private.e2ee_block_legacy_write() from public,anon,authenticated,service_role;
create function mu2_private.e2ee_legacy_read_allowed(p_owner uuid) returns boolean
language sql stable security definer set search_path=''
as $fn$ select p_owner=auth.uid() and not exists(select 1 from mu2_private.e2ee_cutover where owner_id=p_owner and stage='active') $fn$;
revoke all on function mu2_private.e2ee_legacy_read_allowed(uuid) from public,anon,authenticated,service_role;
grant execute on function mu2_private.e2ee_legacy_read_allowed(uuid) to authenticated;
do $guards$
declare t text; k text;
begin
 foreach t in array array['profiles','app_settings','goals','transactions','annual_checklists','monthly_snapshots'] loop
   k:=case when t='profiles' then 'id' else 'user_id' end;
   execute format('create trigger e2ee_freeze_legacy before insert or update or delete on public.%I for each row execute function mu2_private.e2ee_block_legacy_write()',t);
   execute format('create policy e2ee_legacy_read_gate on public.%I as restrictive for select to authenticated using (mu2_private.e2ee_legacy_read_allowed(%I))',t,k);
 end loop;
end $guards$;
create function mu2_private.e2ee_begin_cutover() returns boolean
language plpgsql volatile security definer set search_path=''
as $fn$
declare actor uuid:=auth.uid(); affected integer;
begin
 if actor is null or not mu2_private.verified_session() or not exists(select 1 from mu2_private.family_release where owner_id=actor and enabled)
 then raise exception 'cutover denied' using errcode='42501'; end if;
 lock table public.profiles,public.app_settings,public.goals,public.transactions,public.annual_checklists,public.monthly_snapshots in share row exclusive mode;
 insert into mu2_private.e2ee_cutover(owner_id,stage) values(actor,'frozen') on conflict(owner_id) do nothing;
 get diagnostics affected=row_count; return affected=1;
end $fn$;
create function mu2_private.e2ee_cutover_status() returns text
language sql stable security definer set search_path=''
as $fn$
 select coalesce((select c.stage from mu2_private.e2ee_cutover c
 join mu2_private.family_release f on f.owner_id=c.owner_id
 where mu2_private.verified_session() and (f.owner_id=auth.uid() or (f.enabled and f.member_id=auth.uid()))),'legacy')
$fn$;
create function mu2_private.e2ee_abort_cutover() returns boolean
language plpgsql volatile security definer set search_path=''
as $fn$
declare actor uuid:=auth.uid(); affected integer;
begin
 if actor is null or not mu2_private.verified_session() or not exists(select 1 from mu2_private.family_release where owner_id=actor)
 then raise exception 'cutover denied' using errcode='42501'; end if;
 perform 1 from mu2_private.e2ee_cutover where owner_id=actor and stage='frozen' for update;
 if not found then return false; end if;
 if exists(select 1 from mu2_private.e2ee_revisions where owner_id=actor) then return false; end if;
 delete from mu2_private.e2ee_cutover where owner_id=actor and stage='frozen';
 get diagnostics affected=row_count; return affected=1;
end $fn$;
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
   perform 1 from mu2_private.e2ee_cutover where owner_id=actor and stage='frozen' for update;
   if not found then raise exception 'freeze required before encrypted bootstrap' using errcode='42501'; end if;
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
create or replace function mu2_private.member_projection(p_owner uuid, p_domain text, p_offset integer, p_limit integer)
returns table(id text, data jsonb) language plpgsql stable security definer set search_path=''
as $fn$
declare keys text[]; table_name text;
begin
  if exists(select 1 from mu2_private.e2ee_cutover where owner_id=p_owner) then
    raise exception 'encrypted vault requires encrypted projection' using errcode='42501';
  end if;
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

create function mu2_private.e2ee_complete_cutover(p_revision bigint) returns boolean
language plpgsql volatile security definer set search_path=''
as $fn$
declare actor uuid:=auth.uid(); affected integer;
begin
 if actor is null or not mu2_private.verified_session() or not exists(select 1 from mu2_private.family_release where owner_id=actor)
 then raise exception 'cutover denied' using errcode='42501'; end if;
 perform 1 from mu2_private.e2ee_cutover where owner_id=actor and stage='frozen' for update;
 if not found then return false; end if;
 perform 1 from mu2_private.e2ee_revisions r where r.owner_id=actor and r.revision=p_revision
 and (not exists(select 1 from public.vault_memberships m where m.owner_user_id=actor and m.role='member' and m.status='active')
 or exists(select 1 from public.vault_memberships m where m.owner_user_id=actor and m.role='member' and m.status='active'
 and m.member_user_id=r.member_id and m.invitation_id=r.invitation_id and r.member_keys is not null)) for update;
 if not found then return false; end if;
 update mu2_private.e2ee_cutover set stage='active' where owner_id=actor and stage='frozen';
 get diagnostics affected=row_count; return affected=1;
end $fn$;
revoke all on function mu2_private.e2ee_begin_cutover() from public,anon,authenticated,service_role;
grant execute on function mu2_private.e2ee_begin_cutover() to authenticated;
create function public.vault_e2ee_begin_cutover() returns boolean language sql volatile security invoker set search_path=''
as $fn$ select mu2_private.e2ee_begin_cutover() $fn$;
revoke all on function public.vault_e2ee_begin_cutover() from public,anon,authenticated,service_role;
grant execute on function public.vault_e2ee_begin_cutover() to authenticated;
revoke all on function mu2_private.e2ee_abort_cutover() from public,anon,authenticated,service_role;
grant execute on function mu2_private.e2ee_abort_cutover() to authenticated;
create function public.vault_e2ee_abort_cutover() returns boolean language sql volatile security invoker set search_path=''
as $fn$ select mu2_private.e2ee_abort_cutover() $fn$;
revoke all on function public.vault_e2ee_abort_cutover() from public,anon,authenticated,service_role;
grant execute on function public.vault_e2ee_abort_cutover() to authenticated;
revoke all on function mu2_private.e2ee_cutover_status() from public,anon,authenticated,service_role;
grant execute on function mu2_private.e2ee_cutover_status() to authenticated;
create function public.vault_e2ee_cutover_status() returns text language sql stable security invoker set search_path=''
as $fn$ select mu2_private.e2ee_cutover_status() $fn$;
revoke all on function public.vault_e2ee_cutover_status() from public,anon,authenticated,service_role;
grant execute on function public.vault_e2ee_cutover_status() to authenticated;
revoke all on function mu2_private.e2ee_complete_cutover(bigint) from public,anon,authenticated,service_role;
grant execute on function mu2_private.e2ee_complete_cutover(bigint) to authenticated;
create function public.vault_e2ee_complete_cutover(p_revision bigint) returns boolean language sql volatile security invoker set search_path=''
as $fn$ select mu2_private.e2ee_complete_cutover(p_revision) $fn$;
revoke all on function public.vault_e2ee_complete_cutover(bigint) from public,anon,authenticated,service_role;
grant execute on function public.vault_e2ee_complete_cutover(bigint) to authenticated;
commit;
notify pgrst,'reload schema';
