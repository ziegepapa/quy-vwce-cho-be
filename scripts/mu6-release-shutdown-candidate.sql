-- Disposable rehearsal of emergency shutdown. Preserve owner data and audit rows.
begin;
do $guard$
begin
 if not exists(select 1 from pg_roles where rolname='mu2_disposable_marker' and not rolcanlogin)
 or not exists(select 1 from pg_roles where rolname='h5_disposable_003_marker' and not rolcanlogin)
 then raise exception 'refuse rehearsal rollback'; end if;
end $guard$;
update mu2_private.family_release set enabled=false;
update public.vault_memberships set status='revoked' where status<>'revoked';
revoke execute on function public.vault_enrollment(text,uuid,uuid) from authenticated;
revoke execute on function mu2_private.enrollment(text,uuid,uuid) from authenticated;
revoke execute on function public.vault_member_projection(uuid,text,integer,integer) from authenticated;
revoke execute on function mu2_private.member_projection(uuid,text,integer,integer) from authenticated;
commit;
notify pgrst,'reload schema';
