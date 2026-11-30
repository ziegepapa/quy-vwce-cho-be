-- Additive exact-pair identity hint. No membership or financial data mutation.
begin;
set local lock_timeout='5s';
set local statement_timeout='30s';
do $guard$ begin
 if to_regprocedure('public.vault_family_peer()') is null or to_regprocedure('mu2_private.verified_session()') is null
 then raise exception 'family peer lookup missing'; end if;
end $guard$;
create function mu2_private.family_peer_identity()
returns jsonb language sql stable security definer set search_path=''
as $fn$
 select jsonb_build_object('id', f.member_id, 'email_hint',
   left(split_part(u.email,'@',1),least(2,greatest(0,length(split_part(u.email,'@',1))-1)))||'***@'||split_part(u.email,'@',2))
 from mu2_private.family_release f join auth.users u on u.id=f.member_id
 where f.enabled and f.owner_id=auth.uid() and mu2_private.verified_session()
 and u.email_confirmed_at is not null and u.email is not null
 and length(split_part(u.email,'@',1))>0 and length(split_part(u.email,'@',2))>0
$fn$;
revoke all on function mu2_private.family_peer_identity() from public,anon,authenticated,service_role;
grant execute on function mu2_private.family_peer_identity() to authenticated;
create function public.vault_family_peer_identity()
returns jsonb language sql stable security invoker set search_path=''
as $fn$ select mu2_private.family_peer_identity() $fn$;
revoke all on function public.vault_family_peer_identity() from public,anon,authenticated,service_role;
grant execute on function public.vault_family_peer_identity() to authenticated;
commit;
notify pgrst,'reload schema';
