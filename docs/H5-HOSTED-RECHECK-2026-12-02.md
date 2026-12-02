# H5 hosted recheck — 2026-12-02

Status: PARTIAL, no production write performed.

Read-only Edge function metadata and source comparison via the existing Supabase connection:
- Worker version 6, JWT verification disabled (one-use ticket boundary); source matches repository worker. Bundle fingerprint a872777acb58e182af963661ce9f9e05cb3f3033098712b23bdaf63cd4166683.
- Health Check version 8, JWT verification enabled; source still differs from repository read-only candidate. Bundle fingerprint d060242ad9bd615e92db52773315d012745b2d425ae2a1bb0bef1dd2ba1a071c.
- Version labels in the Nov 24 record (5/7) are historical. The underlying SQL claim audit still needs a single shared contract with the manual health check. Differences in the checked-in definitions: date validity vs regex-only check; individual issue counts vs invalid-row counts; all-domain tombstone-inclusive cap vs active-only goal/settings cap.

Do not infer production recovery or parity from local CI. A separately authorized change needs a side-effect-free owner-scoped audit shared by the ticket claim and manual endpoint, local PG15/17 tests including malformed dates, tombstones, cap and cross-owner denial, and a hosted recovery rehearsal using a disposable target and a verified backup. No live SQL, email, Edge deploy, secret read/change, or activation of #399 in this recheck. Existing H5 closure gates remain in force.
