# Removable read-only family member — draft, manual link only
The current production family_release.member_id is NOT NULL and references a preselected Auth account. Revoking a membership does not clear that assignment. The new candidate makes the member slot optional, without changing owner identity, financial tables or their policies.

- Owner-only verified-session RPC reads the single current slot; member/stranger cannot read it.
- Explicit remove locks the owner slot, checks the expected member ID, revokes any live membership, deletes obsolete proof and sets member_id NULL atomically. Historical revoked membership and Auth accounts remain. No account or ledger deletion.
- Owner may manually enter an existing confirmed Auth email and create a one-time link. The server selects that account only when the slot is empty; it never replaces another member automatically. No public sign-up, native Auth invites, SMTP, mail provider calls or E2EE.
- Empty slot persists across fresh requests and reloads. A recipient must still prove link possession and explicitly accept to read. Former members fail closed. Previously copied data cannot be remotely erased.
- Browser rehearsal tests existing assigned/revoked member removal, reload, adding a different synthetic verified account, direct link, acceptance, active removal and reload, permission denial and unchanged owner rows. Screenshots are simulated mobile browser evidence, not physical iPhone evidence.

## Release gate
The SQL intentionally refuses hosted execution. No production migration, merge, or deployment until a separately reviewed staging/physical iPhone acceptance path and explicit real-device evidence. Do not reopen #461/#453 or enable any mail sending. Keep the existing MU4 owner/member read path unchanged.

Reload regression: empty-device first cloud hydration must persist completed recovery metadata only after verified successful pull. Existing pending recovery stays guarded; no weakening of Settings or member permissions. CI has a bounded retry for transient Docker port collision.
