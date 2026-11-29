-- Test-only bootstrap, never included in hosted release.
begin;
do $guard$ begin
 if not exists(select 1 from pg_roles where rolname='mu2_disposable_marker' and not rolcanlogin)
 or not exists(select 1 from pg_roles where rolname='h5_disposable_003_marker' and not rolcanlogin)
 then raise exception 'test pair refuses hosted'; end if;
end $guard$;
create function public.mu6_test_pair(p_owner uuid,p_member uuid)
returns void language sql security definer set search_path=''
as $fn$ insert into mu2_private.family_release(owner_id,member_id,enabled) values(p_owner,p_member,true) $fn$;
revoke all on function public.mu6_test_pair(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.mu6_test_pair(uuid,uuid) to service_role;
commit;
notify pgrst,'reload schema';
