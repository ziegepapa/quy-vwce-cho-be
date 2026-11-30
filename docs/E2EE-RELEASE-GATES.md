# E2EE release gates — experimental foundation, OFF in production

## Goal and scope
Protect financial contents from a passive database/provider disclosure. The current RLS release is NOT E2EE. Keep owner full access and member read-only, one exact pair, no paid services or new VPS. The web client and its deployed JavaScript must be trusted; a malicious site update, XSS, compromised unlocked device or malicious extension can read decrypted contents. Supabase still sees auth/account identifiers, record identifiers, timestamps, sizes, access patterns. Do not promise anonymity.

## Keys and projections
- Use Web Crypto AES-256-GCM with fresh 96-bit random IV and authenticated context binding vault ID, domain, record ID, revision, purpose and key epoch. Fail closed on malformed ciphertext and invalid context. Bound key usage; rotate well before random nonce collision becomes a meaningful risk. No custom cryptography.
- Separate owner data key and member projection key. Never give the member the owner key. Owner computes the existing allowlisted projection on-device; encrypt it separately. Server enforces read-only ACL, session validity, exact pair and epoch; no server plaintext projection. Server cannot verify semantic contents of encrypted records.
- Owner recovery secret: separate high-entropy 256-bit generated recovery code saved offline; wrap keys with distinct purpose/context. Do not derive from Supabase login password, store plaintext keys in cloud, send keys through logs, URL fragments, analytics or AI. New devices require deliberate unlock/pairing. Validate device/key identity out of band before sharing keys; member receives only the projection key. Recovery and pairing protocol require separate review and test before production.
- Keep unlocked keys non-extractable in memory; plan IndexedDB device persistence only with explicit user choice and lock/logout semantics; browser storage is not a hardware-backed guarantee. No plaintext fallback when locked or verification fails.
- Revoke future server access immediately; rotate member key and publish new epoch, never rewrap to revoked devices. Cannot erase previously decrypted/copied material. Rotation and conflict handling must be atomic/retry-safe.

## Migration gates
1. Inventory every sync write/read path (outbox, hydrate, tombstone, optimistic conflict resolution, restore, snapshots, goals, settings, profile), all devices and current remote rows. No silent loss of pending local edits. No production changes in foundation PR.
2. Build parallel encrypted schema/transport; enforce ciphertext-only payload validation, exact owner/reader RLS and isolated key envelope storage. Include authenticated revision/epoch and replay checks; a malicious server can still withhold or roll back data unless clients maintain trusted freshness state.
3. Disable or redesign server-side features that need plaintext: projected member reader, Gemini payloads/cache, Guardian and other diagnostics. Public quote feeds can stay. Explicit opt-in for sending any financial data to AI; strict E2EE mode sends none. Inspect backup/export paths; encrypt exported financial content separately.
4. Create encrypted backup with successful independent restore rehearsal; verify recovery code on separate device, compare record counts and canonical digests locally, test both devices, member consent, revocation, key rotation, lost device, wrong key, offline cold starts, interrupted migration, conflict resolution and stale PWA. Old clients must not write plaintext after cutover.
5. Freeze writes during verified migration, switch via atomic guarded state, validate both devices before removing live plaintext. Cleanup only after owner approves and restore rehearsal passes. Old server backups, WAL, logs, external AI caches or previously exported copies may retain historical plaintext; no retroactive promise of deletion.
6. No enablement until real WebKit/iPhone acceptance, exact-head CI and security review. No credentials or real ledger values in tests. No new spend.

## This PR
Only the isolated authenticated encryption primitive and synthetic tests. No production import, schema, sync integration, key provisioning, migration, family projection changes or actual E2EE release. Do not label production as encrypted end-to-end.
