# H5 hosted recheck — 2026-12-02

## Current read-only recheck (02 Dec 2026, after #470 and #471)

Status: PARTIAL — catalog inventory and deployed core Edge entrypoint comparison PASS; complete repo-only provisioning and managed-service recovery still unproven. No production writes or Edge calls were performed in this recheck.

- #470 merged at 14:41:24 UTC; production migration ledger now includes `20261202144940_h5_guardian_audit_parity`. Health-check v9 (JWT true), Worker v6 (JWT false, one-use ticket boundary), Gemini v15 (JWT true): each hosted index.ts is byte-identical to main at 773965bd8be831e6b0b37fcc1f61fe3c3db54720. This does not prove equivalence of all platform configuration or bundled dependencies.
- Public catalog: seven tables, all RLS and FORCE RLS, 25 policies and 24 indexes; six original tables account for 23 policies and 21 indexes. Family membership accounts for the remaining 2 policies and 3 indexes. Live effective privileges of anon/authenticated on the six original tables match the strict H4 table privilege contract, including TRUNCATE, REFERENCES, TRIGGER and MAINTAIN denial. No policy/grant changes in this recheck.
- Private catalog: ai_internal 4 tables/4 indexes, guardian_internal 4 tables/5 indexes, mu2_private 3 tables/3 indexes. Preserve restricted ACLs and existing owner check on guardian_manual_audit; do not revoke its authenticated EXECUTE merely to suppress a lint.
- Retired email/test endpoints are outside this change. family-invite-mail remains an owner-managed retirement task; no deletion/redeployment.
- Backup is managed in the separate private backup repository, never in the public app repository. An earlier successful ACL rehearsal used a pre-change snapshot and an isolated candidate ACL correction. A fresh post-change encrypted production snapshot was taken on 02 Dec 2026 at 16:54 UTC (read-only repeatable-read), then successfully restored at 16:56 UTC in a blank PG17 cluster with Docker network none and cron disabled. Exact archive and component checksums, 20/20 scoped table row fingerprints, catalog/roles/grants/RLS/FK/trigger/routine equivalence, strict H4 ACLs and rollback-only cross-owner denial all passed; cleanup was logged. Backup workflow was squash-merged into the private repository main after exact-head success, with scheduled backup plus restore verification three times a week. Evidence identifiers remain private; the first scheduled main run remains to be observed. This is a scoped logical restore, not proof of clean repo-only provisioning. No managed Auth, Edge deployments, role passwords, Vault secrets, external object bytes or active cron state should be inferred recovered from the logical archive.
- Staging remains INACTIVE. Do not start a hosted clone or live cron jobs to manufacture evidence.

## Repository provisioning provenance (inventory, not an executable deployment plan)

| Production migration ledger entry | Reviewed repo source / recovery status |
|---|---|
| 20261121195357 silent_guardian_server_state_and_safe_ticket_dispatch_20261121 | supabase/ops/silent-guardian-install.sql; restore with dispatch disabled; current file also contains the later audit revision |
| 20261121202631 guardian_e2e_isolated_synthetic_exercise_20261121 | Historical retired E2E exercise; no replay; document and verify retired state |
| 20261122094518 gemini_explain_private_daily_quota_v1 | supabase/ops/gemini-explain-install.sql (current installer supersedes historic quota) |
| 20261122212839 gemini_explain_user_quota_20 | supabase/ops/gemini-explain-upgrade-20.sql |
| 20261122224659 gemini_flash_routing_install_20261122 | supabase/ops/gemini-flash-routing-install.sql |
| 20261130170449 family_release_install_20261130 | supabase/ops/family-release-install.sql |
| 20261130183103 family_peer_install_20261130 | supabase/ops/family-peer-install.sql |
| 20261130210804 family_email_link_install_20261130 | supabase/ops/family-email-link-install.sql (manual-link RPCs, no email sending) |
| 20261202144940 h5_guardian_audit_parity | scripts/h5-guardian-parity.sql and canonical supabase/ops/silent-guardian-install.sql |

Baseline 001/002 and guarded disposable 003 remain separate from the hosted ledger; do not replay, repair migration history, copy production secrets, or move 003 into active migrations. This map identifies related current sources, not proof that each matches historical SQL bytes. Before closure, prove a clean isolated PG17 provisioning path (001/002 + guarded 003 + ordered, parameterized reviewed ops; no live owner IDs or provider calls), compare full catalog/RPC definitions/effective ACLs/indexes to a fresh production metadata snapshot, explicitly record justified differences and nonsecret platform configuration, then verify upgrade and rollback. Existing synthetic H4/H5 CI does not establish exact hosted provisioning. No new runtime or PWA changes.

## Earlier historical observation (before #470 deployment)

Status: PARTIAL, no production write performed.

Read-only Edge function metadata and source comparison via the existing Supabase connection:
- Worker version 6, JWT verification disabled (one-use ticket boundary); source matches repository worker. Bundle fingerprint a872777acb58e182af963661ce9f9e05cb3f3033098712b23bdaf63cd4166683.
- Health Check version 8, JWT verification enabled; source still differs from repository read-only candidate. Bundle fingerprint d060242ad9bd615e92db52773315d012745b2d425ae2a1bb0bef1dd2ba1a071c.
- Version labels in the Nov 24 record (5/7) are historical. The underlying SQL claim audit still needs a single shared contract with the manual health check. Differences in the checked-in definitions: date validity vs regex-only check; individual issue counts vs invalid-row counts; all-domain tombstone-inclusive cap vs active-only goal/settings cap.

Do not infer production recovery or parity from local CI. A separately authorized change needs a side-effect-free owner-scoped audit shared by the ticket claim and manual endpoint, local PG15/17 tests including malformed dates, tombstones, cap and cross-owner denial, and a hosted recovery rehearsal using a disposable target and a verified backup. No live SQL, email, Edge deploy, secret read/change, or activation of #399 in this recheck. Existing H5 closure gates remain in force.

## Repo-only reconstruction candidate (#472)

The ordered disposable PG17 installation is implemented in `scripts/h5-repo-install.sh`: 001/002, guarded 003, historical hosted duplicate indexes (local only), Guardian, Gemini base/20/Flash, Family release/peer/manual-link, and guarded Family slot. The runner must be a fresh local CI stack; the DB is disconnected from every Docker network before operational SQL, cron disabled and no owner configuration or Auth users seeded. No email, provider call or production writes.

`scripts/h5-repo-catalog.sql` fingerprints 338 catalog objects (18 tables + one sequence, 107 columns, 25 policies, 36 indexes, 54 constraints, 7 triggers, 34 application functions, and effective schema/table/routine ACLs) against the 02 Dec 2026 production metadata snapshot. `scripts/h5-repo-compare.mjs` fails if any entry is missing, extra or different. Extension-owned objects and managed configuration are outside this comparison; the hosted migration ledger is not rewritten. Hashes contain no row values or function bodies. The evidence workflow must pass before this candidate is declared accepted; a separate private, no-egress rehearsal of the real backup against the reconstructed schema is still required. A full restore into a blank cluster does not prove that data can be loaded into this independently reconstructed schema.

No application or PWA bundle changes. The workflow never accesses production credentials or backup artifacts.

### First exact comparison and correction

[Reconstruction run #1](https://github.com/ziegepapa/quy-vwce-cho-be/actions/runs/46934102074) installed every canonical SQL step on fresh PG17. 338 objects present, none missing or extra, 331 exact fingerprints matched. The seven mismatches were function definitions: five Family slot/link routines (hosted formatting), plus historical CRLF trigger bodies; additionally hosted `handle_new_user` still has search_path=public, whereas local 003 intentionally hardens it to empty. The disposable-only overlay `scripts/h5-repo-hosted-functions.sql` preserves exact metadata definitions independently checked against the pinned production fingerprints. It must not be applied to hosted or replace the hardened 003 migration. No live security policy or function was changed. Exact parity remains gated on a new CI run; the real-backup-to-reconstructed-schema rehearsal is separate.
