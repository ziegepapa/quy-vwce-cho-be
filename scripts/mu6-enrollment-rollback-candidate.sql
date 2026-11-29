-- Local-only: remove enrollment entry points before projection and MU2 rollback.
begin;
do $guard$
begin
  if not exists(select 1 from pg_roles where rolname='mu2_disposable_marker' and not rolcanlogin)
    or not exists(select 1 from pg_roles where rolname='h5_disposable_003_marker' and not rolcanlogin) then
    raise exception 'enrollment rollback refuses non-rehearsal execution';
  end if;
end $guard$;
drop function public.vault_enrollment(text,uuid,uuid);
drop function mu2_private.enrollment(text,uuid,uuid);
update public.vault_memberships set status='revoked' where status<>'revoked';
drop table mu2_private.enrollment_rate;
-- Retain invitation metadata for audit. Do not restore broad grants.
commit;
notify pgrst,'reload schema';
