#!/usr/bin/env bash
# CI-only: use existing reviewed canonical installers on an empty local PG17 stack.
set -euo pipefail
umask 077
[[ "${GITHUB_ACTIONS:-}" == true && "${DB_URL:-}" == 'postgresql://postgres:postgres@127.0.0.1:54322/postgres' ]]
grep -qx 'project_id = "vwce-vault-local-h4h5"' supabase/config.toml
src=supabase_db_vwce-vault-local-h4h5
[[ "$(docker inspect -f '{{.State.Running}}' "$src")" == true ]]
sp() { docker exec -i "$src" psql -U supabase_admin -d postgres -XqAt -v ON_ERROR_STOP=1 "$@"; }
[[ "$(sp -c "select current_setting('server_version_num')::int/10000")" == 17 ]]
[[ "$(sp -c "select string_agg(version,',' order by version) from supabase_migrations.schema_migrations")" == 001,002,003 ]]
[[ "$(sp -c 'select count(*) from auth.users')" == 0 ]]
[[ "$(sp -c "select count(*) from public.transactions")" == 0 ]]
[[ "$(sp -c "select count(*) from pg_roles where rolname='h5_disposable_003_marker' and not rolcanlogin")" == 1 ]]
# Disconnect database from every Docker network before any operational SQL.
while IFS= read -r network; do
  [[ -z "$network" ]] || docker network disconnect -f "$network" "$src"
done < <(docker inspect -f '{{range $k,$v := .NetworkSettings.Networks}}{{println $k}}{{end}}' "$src")
[[ "$(docker inspect -f '{{len .NetworkSettings.Networks}}' "$src")" == 0 ]]
# Existing local platform extensions may already exist; there are no scheduled jobs.
sp -c "create extension if not exists pg_cron"
sp -c "alter system set cron.launch_active_jobs = 'off'"
sp -c "select pg_reload_conf()"
for i in {1..10}; do
  [[ "$(sp -c "select current_setting('cron.launch_active_jobs',true)")" == off ]] && break
  sleep 1
done
[[ "$(sp -c "select current_setting('cron.launch_active_jobs',true)")" == off ]]
[[ "$(sp -c 'select count(*) from cron.job')" == 0 ]]
# Hosted retains duplicate indexes. Reproduce them in the disposable target only.
sp < scripts/h5-repo-hosted-indexes.sql
sp -c 'create role mu2_disposable_marker nologin'
for file in supabase/ops/silent-guardian-install.sql supabase/ops/gemini-explain-install.sql supabase/ops/gemini-explain-upgrade-20.sql supabase/ops/gemini-flash-routing-install.sql supabase/ops/family-release-install.sql supabase/ops/family-peer-install.sql supabase/ops/family-email-link-install.sql scripts/family-slot-candidate.sql; do
  printf 'Installing %s\n' "$file"
  sp < "$file"
done
sp < scripts/h5-repo-hosted-functions.sql
[[ "$(sp -c 'select count(*) from cron.job')" == 0 ]]
[[ "$(sp -c 'select count(*) from guardian_internal.config')" == 0 ]]
[[ "$(sp -c 'select count(*) from mu2_private.family_release')" == 0 ]]
[[ "$(sp -c 'select count(*) from auth.users')" == 0 ]]
[[ "$(docker inspect -f '{{len .NetworkSettings.Networks}}' "$src")" == 0 ]]
{ printf 'BEGIN READ ONLY; SET LOCAL search_path=pg_catalog,public;\n'; cat scripts/h5-repo-catalog.sql; printf '\nROLLBACK;\n'; } | sp > "$RUNNER_TEMP/h5-repo-actual.json"
node scripts/h5-repo-compare.mjs "$RUNNER_TEMP/h5-repo-actual.json"
