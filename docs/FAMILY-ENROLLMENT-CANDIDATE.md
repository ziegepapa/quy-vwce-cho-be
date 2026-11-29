# Two-account enrollment candidate — disposable local only

This is a server-side consent rehearsal, not a production migration or live account workflow. After the existing MU5 matrix, apply the guarded projection and enrollment SQL only in the disposable PG15/17 environment. No real messages, accounts or ledger data.

Owner supplies the intended recipient's explicitly shared account UUID; no email lookup API. A verified signed-in owner creates a 24-hour invitation. Recipient must sign in to their own verified account and accept the current invitation ID. Membership stays unreadable until acceptance; old invitation IDs are invalid after revocation or re-invitation. Owner can revoke using the existing RLS path. One live recipient per owner, three successful new invitations per fixed hour; exact retries do not create another invitation. Session existence is checked for enrollment mutations. Private fixed-search-path function and invoker RPC; no public execute or raw service activation route. The existing projection and owner isolation are unchanged.

Limitations: recipient UUID is an opaque identifier, not a secret; verified account existence may be inferred if an UUID is already known. This candidate does not implement the UI for sharing UUID/invitation/acceptance, session expiry or account deletion behavior beyond the existing schema, expired invite test, production schema reconciliation, or physical iPhone tests. Rate limit is on successful new invitations, not a global HTTP abuse limit. Production requires separate review, tests, backup/rollback and explicit approval. Do not run this script against hosted DB.

Reference: https://supabase.com/docs/guides/database/functions
