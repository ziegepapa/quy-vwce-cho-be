-- Disposable-only exact hosted function overlay. Metadata read-only provenance:
-- production 2026-12-02, verified against the pinned catalog before writing this file.
-- The five family routines already have equivalent application semantics; their
-- hosted formatting differs. The two historic trigger bodies retain CRLF bytes.
-- handle_new_user on hosted still uses search_path=public, unlike hardened 003.
-- Preserve the observed hosted definition here ONLY for exact reconstruction;
-- do not weaken 003, deploy this overlay, or change live privileges/search_path.
BEGIN;
DO $guard$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='h5_disposable_003_marker' AND NOT rolcanlogin)
 OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='mu2_disposable_marker' AND NOT rolcanlogin)
 OR current_setting('cron.launch_active_jobs',true) IS DISTINCT FROM 'off'
 OR EXISTS (SELECT 1 FROM auth.users)
 THEN RAISE EXCEPTION 'disposable empty target required'; END IF;
END $guard$;
-- Pinned mu2_private.email_invite: 3cf000745724508927d0683a49b2f8d8
CREATE OR REPLACE FUNCTION mu2_private.email_invite(p_email text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
 actor uuid := auth.uid();
 assigned uuid;
 peer uuid;
 invite uuid;
 secret text;
 recipient text;
BEGIN
 IF NOT mu2_private.verified_session()
 OR actor IS NULL OR p_email IS NULL
 OR length(p_email) > 254
 OR p_email !~ '^[^[:space:]@<>]+@[^[:space:]@<>]+[.][^[:space:]@<>]+$'
 THEN
   RAISE EXCEPTION 'invitation denied'
   USING ERRCODE = '42501';
 END IF;

 PERFORM pg_advisory_xact_lock(
   hashtextextended(actor::text,615)
 );

 SELECT f.member_id INTO assigned
 FROM mu2_private.family_release f
 WHERE f.enabled AND f.owner_id = actor
 FOR UPDATE;

 IF NOT FOUND THEN
   RAISE EXCEPTION 'invitation denied'
   USING ERRCODE = '42501';
 END IF;

 SELECT u.id, lower(u.email) INTO peer, recipient
 FROM auth.users u
 WHERE lower(u.email) = lower(p_email)
 AND u.email_confirmed_at IS NOT NULL
 AND u.id <> actor
 AND u.deleted_at IS NULL
 AND (u.banned_until IS NULL OR u.banned_until <= now());

 IF NOT FOUND OR (assigned IS NOT NULL AND assigned <> peer)
 THEN
   RAISE EXCEPTION 'invitation denied'
   USING ERRCODE = '42501';
 END IF;

 IF EXISTS (
   SELECT 1 FROM mu2_private.family_link_proofs
   WHERE owner_id = actor
   AND issued_at > clock_timestamp() - interval '10 seconds'
 ) THEN
   RAISE EXCEPTION 'wait before issuing a new link'
   USING ERRCODE = 'PT429';
 END IF;

 IF assigned IS NULL THEN
   UPDATE mu2_private.family_release
   SET member_id = peer
   WHERE owner_id = actor;
 END IF;

 invite := mu2_private.enrollment('invite',peer,NULL);

 secret := replace(gen_random_uuid()::text,'-','')
        || replace(gen_random_uuid()::text,'-','');

 INSERT INTO mu2_private.family_link_proofs(
   owner_id, member_id, invitation_id,
   token_hash, email_hash, issued_at
 )
 VALUES (
   actor, peer, invite,
   sha256(convert_to(secret,'UTF8')),
   sha256(convert_to(recipient,'UTF8')),
   clock_timestamp()
 )
 ON CONFLICT(owner_id) DO UPDATE SET
   member_id = excluded.member_id,
   invitation_id = excluded.invitation_id,
   token_hash = excluded.token_hash,
   email_hash = excluded.email_hash,
   issued_at = excluded.issued_at;

 RETURN secret;
END $function$;

-- Pinned mu2_private.family_slot: 47e1e99803366f8cb24c8471c0878cd3
CREATE OR REPLACE FUNCTION mu2_private.family_slot()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 SELECT jsonb_build_object(
   'memberId', f.member_id,
   'email', lower(u.email),
   'status', m.status,
   'expiresAt', m.expires_at
 )
 FROM mu2_private.family_release f
 LEFT JOIN auth.users u ON u.id = f.member_id
 LEFT JOIN public.vault_memberships m
   ON m.owner_user_id = f.owner_id
   AND m.member_user_id = f.member_id
   AND m.status IN ('invited','pending','active')
 WHERE f.enabled
 AND f.owner_id = auth.uid()
 AND mu2_private.verified_session()
$function$;

-- Pinned mu2_private.remove_family_member: 35de046b7abcb2b4a1313ce6bbc79ce0
CREATE OR REPLACE FUNCTION mu2_private.remove_family_member(p_member uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
 actor uuid := auth.uid();
 peer uuid;
BEGIN
 IF actor IS NULL OR p_member IS NULL
 OR NOT mu2_private.verified_session()
 THEN
   RAISE EXCEPTION 'family removal denied'
   USING ERRCODE = '42501';
 END IF;

 PERFORM pg_advisory_xact_lock(
   hashtextextended(actor::text,615)
 );

 SELECT f.member_id INTO peer
 FROM mu2_private.family_release f
 WHERE f.enabled AND f.owner_id = actor
 FOR UPDATE;

 IF NOT FOUND OR peer IS DISTINCT FROM p_member THEN
   RAISE EXCEPTION 'family removal denied'
   USING ERRCODE = '42501';
 END IF;

 UPDATE public.vault_memberships
 SET status = 'revoked'
 WHERE owner_user_id = actor
 AND member_user_id = peer
 AND status IN ('invited','pending','active');

 DELETE FROM mu2_private.family_link_proofs
 WHERE owner_id = actor;

 UPDATE mu2_private.family_release
 SET member_id = NULL
 WHERE owner_id = actor;

 RETURN true;
END $function$;

-- Pinned public.bump_version_and_updated_at: 08e2fcf2e5bd53cb107ba95484fcd020
DO $h5_apply$ BEGIN
 EXECUTE replace($h5_ddl$CREATE OR REPLACE FUNCTION public.bump_version_and_updated_at()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$__H5_CR__
begin__H5_CR__
  new.updated_at := now();__H5_CR__
  new.version := coalesce(old.version, 0) + 1;__H5_CR__
  return new;__H5_CR__
end;__H5_CR__
$function$
$h5_ddl$, '__H5_CR__', chr(13));
END $h5_apply$;

-- Pinned public.handle_new_user: a8fa778778d94fd0fdffbf108954d100
DO $h5_apply$ BEGIN
 EXECUTE replace($h5_ddl$CREATE OR REPLACE FUNCTION public.handle_new_user()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$__H5_CR__
begin__H5_CR__
  insert into public.profiles (id, display_name)__H5_CR__
  values (new.id, coalesce(new.raw_user_meta_data->>'display_name', ''))__H5_CR__
  on conflict (id) do nothing;__H5_CR__
  return new;__H5_CR__
end;__H5_CR__
$function$
$h5_ddl$, '__H5_CR__', chr(13));
END $h5_apply$;

-- Pinned public.vault_family_slot: fc4e7fa73ca028eb9c02f0a964dad8ee
CREATE OR REPLACE FUNCTION public.vault_family_slot()
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 SELECT mu2_private.family_slot()
$function$;

-- Pinned public.vault_remove_family_member: d16dc6c37d75057885549f10c9a62b58
CREATE OR REPLACE FUNCTION public.vault_remove_family_member(p_member uuid)
 RETURNS boolean
 LANGUAGE sql
 SET search_path TO ''
AS $function$
 SELECT mu2_private.remove_family_member(p_member)
$function$;

COMMIT;
