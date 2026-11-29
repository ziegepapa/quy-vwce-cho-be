-- Local only, remove projection before existing MU2 rollback. Never restore broad grants.
begin;
do $guard$
begin
  if not exists(select 1 from pg_roles where rolname='mu2_disposable_marker' and not rolcanlogin)
    or not exists(select 1 from pg_roles where rolname='h5_disposable_003_marker' and not rolcanlogin) then
    raise exception 'MU5 projection rollback refuses non-rehearsal execution';
  end if;
end $guard$;
drop function public.vault_member_projection(uuid,text,integer,integer);
drop function mu2_private.member_projection(uuid,text,integer,integer);
commit;
notify pgrst,'reload schema';
