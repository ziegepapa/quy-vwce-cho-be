import "jsr:@supabase/functions-js/edge-runtime.d.ts";

// This endpoint is a manual, read-only checkpoint for the signed-in owner.
// It intentionally has no Resend access, service-role credential or write operations.
const headers = { "Content-Type": "application/json", "Cache-Control": "no-store" };
function json(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), { status, headers });
}

Deno.serve(async (req: Request) => {
  if (req.method !== "GET") return json({ ok: false, error: "GET required" }, 405);
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_ANON_KEY");
  const auth = req.headers.get("Authorization") ?? "";
  if (!url || !key) return json({ ok: false, error: "Server configuration unavailable" }, 503);
  if (!/^Bearer[ ]+[^ ]+$/i.test(auth)) return json({ ok: false, error: "Sign-in required" }, 401);

  const apiKey: string = key;

  try {
    // Do not trust the caller-supplied user_id. Verify the token against Auth.
    const response = await fetch(url + "/auth/v1/user", {
      headers: { Authorization: auth, apikey: apiKey },
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) return json({ ok: false, error: "Sign-in required" }, 401);
    const identity = await response.json();
    if (typeof identity?.id !== "string" || !/^[a-f0-9-]{36}$/i.test(identity.id)) {
      return json({ ok: false, error: "Sign-in required" }, 401);
    }
    const responseAudit = await fetch(url + "/rest/v1/rpc/guardian_manual_audit", {
      method: "POST",
      headers: { Authorization: auth, apikey: apiKey, "Content-Type": "application/json" },
      body: "{}",
      signal: AbortSignal.timeout(10000),
    });
    if (responseAudit.status === 401 || responseAudit.status === 403) return json({ ok: false, error: "Guardian owner required" }, 403);
    if (!responseAudit.ok) throw new Error("Read-only RPC unavailable");
    const audit = await responseAudit.json();
    if (!audit || !["pass_basic_checks","review","incomplete"].includes(audit.status) || !audit.checks || !Array.isArray(audit.limitations)) throw new Error("Invalid audit response");
    return json({
      ok: true, mode: "read_only", notificationsEnabled: false,
      checkedAt: new Date().toISOString(), ...audit,
    });
  } catch (error) {
    // No row data, secrets, or credentials in logs/responses.
    console.error("Guardian read-only audit failed", error instanceof Error ? error.message : "unknown");
    return json({ ok: false, error: "Read-only check unavailable" }, 503);
  }
});
