-- Additive hosted exact-pair lookup. No invitation or membership mutation.
begin;
set local lock_timeout='5s';
set local statement_timeout='30s';
do $guard$ begin
 if to_regclass('mu2_private.family_release') is null or to_regprocedure('mu2_private.verified_session()') is null
 then raise exception 'family release missing'; end if;
end $guard$;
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
commit;
notify pgrst,'reload schema';
