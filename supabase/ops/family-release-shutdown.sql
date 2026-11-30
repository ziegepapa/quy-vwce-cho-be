-- Manual emergency shutdown. No deletion or owner ledger changes.
begin;
set local lock_timeout='5s';
select pg_advisory_xact_lock(62029450);
do $guard$ begin
 if not exists(select 1 from pg_roles where rolname=current_user and (rolsuper or rolbypassrls))
 or to_regclass('mu2_private.family_release') is null or to_regclass('public.vault_memberships') is null
 then raise exception 'family release shutdown baseline mismatch'; end if;
end $guard$;
update mu2_private.family_release set enabled=false;
update public.vault_memberships set status='revoked' where status<>'revoked';
revoke execute on function public.vault_enrollment(text,uuid,uuid) from authenticated;
revoke execute on function mu2_private.enrollment(text,uuid,uuid) from authenticated;
revoke execute on function public.vault_member_projection(uuid,text,integer,integer) from authenticated;
revoke execute on function mu2_private.member_projection(uuid,text,integer,integer) from authenticated;
commit;
notify pgrst,'reload schema';
