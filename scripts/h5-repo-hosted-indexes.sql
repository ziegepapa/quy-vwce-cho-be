-- Reproduce historical duplicate hosted indexes, in disposable CI only.
DO $guard$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='h5_disposable_003_marker' AND NOT rolcanlogin) THEN
  RAISE EXCEPTION 'disposable target required';
 END IF;
END $guard$;
CREATE UNIQUE INDEX annual_checklists_user_id_id_uidx ON public.annual_checklists(user_id,id);
CREATE INDEX annual_checklists_user_updated_idx ON public.annual_checklists(user_id,updated_at);
CREATE UNIQUE INDEX app_settings_user_id_id_uidx ON public.app_settings(user_id,id);
CREATE INDEX app_settings_user_updated_idx ON public.app_settings(user_id,updated_at);
CREATE UNIQUE INDEX goals_user_id_id_uidx ON public.goals(user_id,id);
CREATE INDEX goals_user_updated_idx ON public.goals(user_id,updated_at);
CREATE UNIQUE INDEX monthly_snapshots_user_id_id_uidx ON public.monthly_snapshots(user_id,id);
CREATE INDEX monthly_snapshots_user_updated_idx ON public.monthly_snapshots(user_id,updated_at);
CREATE UNIQUE INDEX transactions_user_id_id_uidx ON public.transactions(user_id,id);
CREATE INDEX transactions_user_updated_idx ON public.transactions(user_id,updated_at);
