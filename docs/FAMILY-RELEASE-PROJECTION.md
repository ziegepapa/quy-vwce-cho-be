# Family release: private projection candidate (local only)

This Draft is preparation for real two-account sharing, not hosted authorization.
It addresses the documented MU4 risk that the raw owner JSON includes private
settings, notes and references even if the member UI hides them. Existing MU5
tests still execute first; the new phase tightens the disposable candidate,
tests actual JWT/PostgREST, and then returns to the existing owner-only rollback.

- Owner keeps existing CRUD; member only receives allowed scalar fields, live
  records and a blank transaction notes field. Raw owner tables are denied.
  Profiles/checklists/private Guardian/Gemini state are not shared. No new
  shared ADMIN capability in the two-person release.
- Invoker RPC delegates to a private, non-exposed fixed-search-path definer
  with an explicit active membership check against auth.uid(). Bounded pages,
  fixed domain allowlist and scalar-only JSON projection; no arbitrary query.
- Tests exercise owner CRUD, member raw/read-only denial, exact JSON field
  allowlist, nested private sentinel exclusion, tombstones, unrelated/anon,
  role promotion, revocation using same JWT and rollback. All synthetic.
- No real invitation delivery/acceptance, client integration, hosted migration,
  rate limiting, release flag, backup or hosted recovery is certified by this
  Draft. The existing loopback client remains unchanged. Do not apply candidate
  SQL to hosted database, remove guards, or activate real memberships.

Next gate: verify PG15/17 CI, review RPC authorization and query plan; integrate
the projected reader and production-safe verified enrollment on separate
reviewed candidate changes. Require explicit approval before hosted migration
or real accounts. Hosted metadata on 29 Nov: PG17.11, 23 owner policies and
six FORCE RLS tables, no membership table; existing TRUNCATE grants need
separate approved hardening. No production writes.

## Projected reader integration (candidate)
The local-only projected mode uses the existing authenticated GET transport and stable RPC, with bounded pagination and no raw-data fallback. Existing legacy rehearsal remains an independent matrix job. The projected full-app test requires overview/holdings/history/goals/simulation in both languages, raw entity GET count zero, direct raw reads denied, RPC failure locks and clears the snapshot, owner writes visible, offline/revocation and owner recovery intact. No hosted configuration is enabled. Await both matrix jobs and the separate SQL security matrix before marking this gate passed.
Reference: https://docs.postgrest.org/en/stable/references/api/functions.html (stable read-only RPC GET).
