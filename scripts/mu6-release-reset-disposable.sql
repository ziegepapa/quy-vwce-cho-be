-- Disposable only: remove the earlier rolled-back fixture before fresh release rehearsal.
begin;
do $guard$
begin
 if not exists(select 1 from pg_roles where rolname='mu2_disposable_marker' and not rolcanlogin)
 or not exists(select 1 from pg_roles where rolname='h5_disposable_003_marker' and not rolcanlogin)
 or exists(select 1 from public.vault_memberships where status<>'revoked')
 then raise exception 'refuse fixture cleanup'; end if;
end $guard$;
drop table public.vault_memberships;
drop function mu2_private.is_active_admin(uuid);
drop function mu2_private.membership_transition();
drop function mu2_private.prevent_owner_change();
drop schema mu2_private;
commit;
