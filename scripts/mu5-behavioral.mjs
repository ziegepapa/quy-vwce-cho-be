import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { createClient } from "@supabase/supabase-js";

// Fail closed before constructing clients or network calls.
const url = process.env.SUPABASE_URL;
const db = process.env.DB_URL;
if (url !== "http://127.0.0.1:54321" || db !== "postgresql://postgres:postgres@127.0.0.1:54322/postgres"
  || process.env.GITHUB_ACTIONS !== "true" || !process.env.RUNNER_TEMP?.startsWith("/home/runner/work/_temp")) {
  throw new Error("MU5 refuses non-disposable local target");
}
const anon = process.env.SUPABASE_ANON_KEY;
const service = process.env.SUPABASE_SERVICE_ROLE_KEY;
assert.ok(anon && service, "local keys required");
const opts = { auth: { persistSession: false, autoRefreshToken: false } };
const admin = createClient(url, service, opts);
const stamp = randomUUID();
const cases = [];
const evidence = { kind: "MU5_SECURITY_INTEGRATION", target: "disposable-supabase-local",
  sourceCommit: process.env.SOURCE_COMMIT, workflowRunId: process.env.GITHUB_RUN_ID,
  postgresMajor: process.env.MU5_PG, result: "FAIL", cases };
const record = (name) => { cases.push({ name, status: "PASS" }); console.log("PASS: " + name); };
const check = (condition, name) => { assert.ok(condition, name); record(name); };

async function request(token, table, { method = "GET", filter = {}, body, merge = false } = {}) {
  const search = new URLSearchParams(filter);
  const response = await fetch(url + "/rest/v1/" + table + "?" + search, {
    method, headers: { apikey: token === service ? service : anon,
      Authorization: "Bearer " + token, "Content-Type": "application/json",
      Prefer: (merge ? "resolution=merge-duplicates," : "") + "return=representation" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(10000),
  });
  const data = await response.json().catch(() => null);
  return { status: response.status, data };
}
function rows(r, n, name) { check(r.status >= 200 && r.status < 300 && Array.isArray(r.data) && r.data.length === n, name); }
function denied(r, name) {
  check((r.status === 403 && r.data?.code === "42501") ||
    (r.status >= 200 && r.status < 300 && Array.isArray(r.data) && r.data.length === 0), name);
}
function anonymousDenied(r, name) {
  check(([401,403].includes(r.status) && r.data?.code === "42501") ||
    (r.status >= 200 && r.status < 300 && Array.isArray(r.data) && r.data.length === 0), name);
}
async function identity(label) {
  const email = "mu2-" + label + "-" + stamp + "@example.invalid";
  const password = randomUUID() + "Aa!9";
  const created = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  assert.ok(!created.error && created.data.user, label + " synthetic create");
  const client = createClient(url, anon, opts);
  const login = await client.auth.signInWithPassword({ email, password });
  assert.ok(!login.error && login.data.session && login.data.user?.id === created.data.user.id, label + " sign in");
  record(label + " synthetic Auth sign-in");
  return { id: created.data.user.id, email, token: login.data.session.access_token, client };
}
function sqlFile(path) {
  try {
    execFileSync("docker", ["exec","-i","supabase_db_vwce-vault-local-h4h5","psql","-U","supabase_admin","-d","postgres","-X","-v","ON_ERROR_STOP=1"],
      { input: readFileSync(path), stdio: ["pipe","ignore","pipe"] });
  } catch (error) {
    // SQL runs only against synthetic local fixtures; omit raw rows/detail and credentials.
    const line = String(error.stderr ?? "").split("\n").find(l => /ERROR:/.test(l));
    console.error("SQL candidate failure in " + path + ": " + (line?.slice(0, 240) ?? "no SQL error line"));
    throw new Error("local SQL execution failed");
  }
}
async function waitForMembershipApi() {
  for (let i = 0; i < 30; i++) {
    const r = await request(service, "vault_memberships", { filter: { limit: "1" } });
    if (r.status === 200 && Array.isArray(r.data)) { record("PostgREST membership schema cache ready"); return; }
    if (r.data?.code !== "PGRST205" && r.data?.code !== "42P01") {
      throw new Error("unexpected membership API readiness response: HTTP " + r.status);
    }
    await new Promise(resolve => setTimeout(resolve, 500));
  }
  throw new Error("membership schema cache not ready");
}
async function ownerCrud(owner, phase) {
  for (const table of tables) {
    const id = rowId + "-" + phase.replaceAll(" ", "-");
    rows(await request(owner.token, table, { method: "POST", body: payload(owner, id) }), 1, phase + " owner " + table + " INSERT");
    rows(await request(owner.token, table, { method: "PATCH", filter: scope(owner, id), body: { data: { id, edited: true } } }), 1, phase + " owner " + table + " UPDATE");
    rows(await request(owner.token, table, { method: "DELETE", filter: scope(owner, id) }), 1, phase + " owner " + table + " DELETE");
  }
}
const tables = ["app_settings","goals","transactions","annual_checklists","monthly_snapshots"];
const rowId = "mu2-" + stamp;
const scope = (owner, id = rowId) => ({ user_id: "eq." + owner.id, id: "eq." + id });
const memberScope = (owner, member) => ({ owner_user_id: "eq." + owner.id, member_user_id: "eq." + member.id });
const payload = (owner, id = rowId) => ({ user_id: owner.id, id, data: { id, amount: 123, synthetic: true }, version: 1 });
const snapshot = new Map();
async function unchanged(owner, phase) {
  for (const table of tables) {
    const r = await request(owner.token, table, { filter: scope(owner) });
    rows(r, 1, phase + " " + table + " owner row exists");
    check(JSON.stringify(r.data[0]) === snapshot.get(table), phase + " " + table + " exact owner row unchanged");
  }
}
async function verifyMemberDenied(owner, member, phase) {
  for (const table of tables) {
    const filter = scope(owner);
    const create = payload(owner, rowId + "-forged");
    denied(await request(member.token, table, { method: "POST", body: create }), phase + " " + table + " INSERT denied");
    denied(await request(member.token, table, { method: "PATCH", filter, body: { data: { overwritten: true } } }), phase + " " + table + " UPDATE denied");
    denied(await request(member.token, table, { method: "PATCH", filter, body: { deleted_at: new Date().toISOString() } }), phase + " " + table + " tombstone denied");
    denied(await request(member.token, table, { method: "DELETE", filter }), phase + " " + table + " DELETE denied");
    denied(await request(member.token, table, { method: "POST", filter: { on_conflict: "user_id,id" }, body: { ...payload(owner), data: { restore: true } }, merge: true }), phase + " " + table + " UPSERT/restore denied");
  }
}
let owner, member, stranger;
try {
  owner = await identity("owner");
  member = await identity("member");
  stranger = await identity("unrelated-third");
  for (const table of tables) {
    rows(await request(owner.token, table, { method: "POST", body: payload(owner) }), 1, "owner " + table + " pre-MU2 insert");
    const r = await request(owner.token, table, { filter: scope(owner) });
    rows(r, 1, "owner " + table + " pre-MU2 read");
    snapshot.set(table, JSON.stringify(r.data[0]));
  }
  sqlFile("scripts/mu2-membership-candidate.sql");
  record("guarded MU2 applied after H5 003 and existing owner rows");
  sqlFile("scripts/mu2-catalog-check.sql");
  record("MU2 catalog, RLS and least-privilege grants verified");
  await waitForMembershipApi();
  await unchanged(owner, "upgrade");
  for (const table of tables) {
    rows(await request(member.token, table, { filter: scope(owner) }), 0, "unrelated " + table + " denied");
    anonymousDenied(await request(anon, table, { filter: scope(owner) }), "anonymous " + table + " read denied");
    anonymousDenied(await request(anon, table, { method: "POST", body: payload(owner, rowId + "-anon") }), "anonymous " + table + " write denied");
  }
  const ms = memberScope(owner, member);
  const invited = { owner_user_id: owner.id, member_user_id: member.id, role: "member", status: "invited" };
  denied(await request(member.token, "vault_memberships", { method: "POST", body: invited }), "member cannot self-invite");
  denied(await request(owner.token, "vault_memberships", { method: "POST", body: invited }), "owner cannot bypass trusted invitation path");
  rows(await request(service, "vault_memberships", { method: "POST", body: invited }), 1, "trusted synthetic invitation fixture");
  rows(await request(member.token, "transactions", { filter: scope(owner) }), 0, "invited status cannot read");
  denied(await request(member.token, "vault_memberships", { method: "PATCH", filter: ms, body: { status: "active", role: "admin" } }), "invited member cannot activate/promote");
  denied(await request(owner.token, "vault_memberships", { method: "PATCH", filter: ms, body: { status: "active" } }), "owner cannot bypass trusted activation");
  rows(await request(service, "vault_memberships", { method: "PATCH", filter: ms, body: { status: "active", activated_at: new Date().toISOString() } }), 1, "trusted synthetic activation");
  for (const table of tables) {
    const r = await request(member.token, table, { filter: scope(owner) });
    rows(r, 1, "active member " + table + " shared SELECT");
    check(JSON.stringify(r.data[0]) === snapshot.get(table), "active member " + table + " same owner data");
  }
  rows(await request(member.token, "profiles", { filter: { id: "eq." + owner.id } }), 0, "owner private profile not shared");
  rows(await request(member.token, "vault_memberships", { filter: ms }), 1, "member own membership status visible");
  denied(await request(member.token, "vault_memberships", { method: "PATCH", filter: ms, body: { role: "admin" } }), "active member cannot self-promote");
  denied(await request(member.token, "vault_memberships", { method: "PATCH", filter: ms, body: { status: "revoked" } }), "member cannot manage membership");
  denied(await request(member.token, "vault_memberships", { method: "DELETE", filter: ms }), "member cannot delete membership");
  for (const table of tables) {
    const updated = { id: rowId, amount: 456, synthetic: true, revision: 2 };
    rows(await request(owner.token, table, { method: "PATCH", filter: scope(owner), body: { data: updated, version: 2 } }), 1, "owner updates " + table);
    const actual = await request(owner.token, table, { filter: scope(owner) });
    rows(actual, 1, "updated owner row " + table);
    snapshot.set(table, JSON.stringify(actual.data[0]));
    const shared = await request(member.token, table, { filter: scope(owner) });
    rows(shared, 1, "member sees updated " + table);
    check(JSON.stringify(shared.data[0]) === snapshot.get(table), "member sees exact new owner row " + table);
    rows(await request(stranger.token, table, { filter: scope(owner) }), 0, "third account cannot read active shared " + table);
    anonymousDenied(await request(anon, table, { filter: scope(owner) }), "anonymous cannot read active shared " + table);
    for (const [method, body, filter, merge] of [
      ["POST", payload(owner, rowId + "-anon-active"), {}, false],
      ["PATCH", { data: { forged: true } }, scope(owner), false],
      ["PATCH", { deleted_at: new Date().toISOString() }, scope(owner), false],
      ["DELETE", undefined, scope(owner), false],
      ["POST", payload(owner), { on_conflict: "user_id,id" }, true],
    ]) anonymousDenied(await request(anon, table, { method, body, filter, merge }), "anonymous " + table + " " + method + " denied");
  }
  await verifyMemberDenied(owner, stranger, "unrelated third");
  rows(await request(stranger.token, "vault_memberships", { filter: ms }), 0, "third cannot see membership");
  denied(await request(stranger.token, "vault_memberships", { method: "PATCH", filter: ms, body: { role: "admin" } }), "third cannot promote member");
  denied(await request(stranger.token, "vault_memberships", { method: "POST", body: { ...invited, member_user_id: stranger.id } }), "third cannot self-invite");
  await verifyMemberDenied(owner, member, "active");
  await unchanged(owner, "after member attacks");
  await ownerCrud(owner, "active member");
  rows(await request(member.token, "transactions", { method: "POST", body: payload(member) }), 1, "member retains own independent vault");
  rows(await request(owner.token, "transactions", { filter: scope(member) }), 0, "sharing not reciprocal");

  rows(await request(owner.token, "vault_memberships", { method: "PATCH", filter: ms, body: { role: "admin" } }), 1, "owner role change authorized");
  const adminRow = rowId + "-admin";
  rows(await request(member.token, "transactions", { method: "POST", body: payload(owner, adminRow) }), 1, "active admin permitted insert");
  rows(await request(member.token, "transactions", { method: "PATCH", filter: scope(owner, adminRow), body: { data: { id: adminRow, edited: true } } }), 1, "active admin permitted update");
  denied(await request(member.token, "transactions", { method: "PATCH", filter: scope(owner, adminRow), body: { user_id: member.id } }), "admin cannot reassign vault owner");
  rows(await request(member.token, "transactions", { method: "DELETE", filter: scope(owner, adminRow) }), 1, "active admin permitted delete");
  denied(await request(member.token, "vault_memberships", { method: "POST", body: { owner_user_id: owner.id, member_user_id: owner.id, role: "member", status: "active" } }), "admin cannot create owner-root membership");
  rows(await request(owner.token, "vault_memberships", { method: "PATCH", filter: ms, body: { role: "member" } }), 1, "owner demotes admin to member");
  await verifyMemberDenied(owner, member, "demoted same JWT");

  rows(await request(owner.token, "vault_memberships", { method: "PATCH", filter: ms, body: { status: "revoked" } }), 1, "owner revokes membership");
  const stillValid = await member.client.auth.getUser(member.token);
  check(!stillValid.error && stillValid.data.user?.id === member.id, "old member JWT still valid in Auth after revoke");
  for (const table of tables) rows(await request(member.token, table, { filter: scope(owner) }), 0, "revoked same JWT " + table + " SELECT denied");
  await verifyMemberDenied(owner, member, "revoked same JWT");
  denied(await request(member.token, "vault_memberships", { method: "PATCH", filter: ms, body: { status: "active" } }), "revoked member cannot reactivate");
  await unchanged(owner, "after revoke");
  await ownerCrud(owner, "revoked member");
  // Trusted reactivation is fixture-only; prove rollback removes active access.
  rows(await request(service, "vault_memberships", { method: "PATCH", filter: ms, body: { status: "active", activated_at: new Date().toISOString(), revoked_at: null } }), 1, "trusted synthetic reactivation");
  rows(await request(member.token, "transactions", { filter: scope(owner) }), 1, "member access before rollback");
  // Release candidate: never expose raw owner JSON to a member. Test after all
  // legacy MU5 assertions, before the existing owner-only rollback.
  const projectedFields = {
    app_settings: { planName: "Synthetic plan", contributionY2: 120, vwceReturn: 0.05, endDate: "2042-12-31", trackInAppCash: false },
    transactions: { amount: 123, type: "buy", date: "2026-11-01", createdAt: "2026-11-01T00:00:00Z", updatedAt: "2026-11-01T00:00:00Z", instrumentIsin: "IE000VAHT5T0" },
    monthly_snapshots: { year: 2026, month: 11, totalValue: 123 },
    goals: { name: "Synthetic goal", dueDate: "2042-12-31", amount: 500 },
  };
  for (const [table, fields] of Object.entries(projectedFields)) {
    const data = { id: rowId, ...fields, notes: "PRIVATE_SENTINEL", emergency: { contact: "PRIVATE_SENTINEL" }, externalRef: "PRIVATE_SENTINEL" };
    rows(await request(owner.token, table, { method: "PATCH", filter: scope(owner), body: { data } }), 1, "projection owner fixture " + table);
    const current = await request(owner.token, table, { filter: scope(owner) });
    rows(current, 1, "projection owner fixture read " + table);
    snapshot.set(table, JSON.stringify(current.data[0]));
    const tomb = rowId + "-tombstone";
    rows(await request(owner.token, table, { method: "POST", body: { ...payload(owner,tomb), deleted_at: new Date().toISOString() } }), 1, "projection tombstone fixture " + table);
  }
  sqlFile("scripts/mu5-projection-candidate.sql");
  const projection = (token, domain, overrides = {}) => request(token, "rpc/vault_member_projection", { method: "POST", body: { p_owner: owner.id, p_domain: domain, p_offset: 0, p_limit: 500, ...overrides } });
  let probe;
  for (let i=0; i<30; i++) {
    probe=await projection(member.token,"transactions");
    if (probe.status===200) break;
    if (probe.data?.code!=="PGRST202") break;
    await new Promise(resolve=>setTimeout(resolve,500));
  }
  rows(probe,1,"projection RPC ready; tombstone excluded");
  for (const table of tables) {
    rows(await request(member.token,table,{filter:scope(owner)}),0,"projection raw "+table+" denied");
  }
  for (const [table, fields] of Object.entries(projectedFields)) {
    const r=await projection(member.token,table);
    rows(r,1,"projection "+table+" only live row");
    assert.deepEqual(r.data[0].data,{id:rowId,...fields,...(table==="transactions"?{notes:""}:{})},"projection exact allowlist "+table);
    record("projection exact allowlist "+table);
    check(!JSON.stringify(r.data).includes("PRIVATE_SENTINEL"),"projection no private data "+table);
    const outside=await projection(stranger.token,table);
    check(outside.status===403 && outside.data?.code==="42501","projection unrelated denied "+table);
    const anonResult=await projection(anon,table);
    check([401,403].includes(anonResult.status),"projection anonymous denied "+table);
  }
  check((await projection(member.token,"annual_checklists")).status===400,"projection unsupported domain denied");
  check((await projection(member.token,"transactions",{p_limit:501})).status===400,"projection excessive page denied");
  denied(await request(owner.token,"vault_memberships",{method:"PATCH",filter:ms,body:{role:"admin"}}),"projection owner cannot grant shared admin");
  await verifyMemberDenied(owner,member,"projection");
  await ownerCrud(owner,"projection");
  rows(await request(owner.token,"vault_memberships",{method:"PATCH",filter:ms,body:{status:"revoked"}}),1,"projection revoke");
  const revoked=await projection(member.token,"transactions");
  check(revoked.status===403 && revoked.data?.code==="42501","projection revoked same JWT denied");
  await unchanged(owner,"projection");
  // Consent milestone: replace fixture-only activation with verified two-party enrollment.
  sqlFile("scripts/mu6-enrollment-candidate.sql");
  const enroll=(token,action,peer,invitation=null)=>request(token,"rpc/vault_enrollment",{method:"POST",body:{p_action:action,p_peer:peer,p_invitation:invitation}});
  let invite;
  for(let i=0;i<30;i++){
    invite=await enroll(owner.token,"invite",member.id);
    if(invite.data?.code!=="PGRST202") break;
    await new Promise(resolve=>setTimeout(resolve,500));
  }
  check(invite.status===200 && typeof invite.data==="string","consent verified owner invitation");
  const invitation=invite.data;
  check((await enroll(owner.token,"invite",member.id)).data===invitation,"consent idempotent invitation retry");
  denied(await enroll(owner.token,"invite",owner.id),"consent no self invite");
  denied(await enroll(owner.token,"invite",stranger.id),"consent one live recipient");
  anonymousDenied(await enroll(anon,"accept",owner.id,invitation),"consent anonymous denied");
  denied(await enroll(stranger.token,"accept",owner.id,invitation),"consent unrelated recipient denied");
  denied(await enroll(member.token,"accept",owner.id,randomUUID()),"consent wrong invitation denied");
  denied(await enroll(owner.token,"accept",member.id,invitation),"consent owner cannot accept for recipient");
  denied(await request(service,"vault_memberships",{method:"PATCH",filter:ms,body:{status:"active",activated_at:new Date().toISOString()}}),"consent fixture service activation removed");
  denied(await request(owner.token,"vault_memberships",{method:"PATCH",filter:ms,body:{status:"active"}}),"consent owner raw activation denied");
  denied(await projection(member.token,"transactions"),"consent invitation grants no read");
  const accepted=await enroll(member.token,"accept",owner.id,invitation);
  check(accepted.status===200 && accepted.data===invitation,"consent recipient accepts");
  check((await enroll(member.token,"accept",owner.id,invitation)).data===invitation,"consent acceptance retry idempotent");
  rows(await projection(member.token,"transactions"),1,"consent active projection");
  await verifyMemberDenied(owner,member,"consent");
  rows(await request(owner.token,"vault_memberships",{method:"PATCH",filter:ms,body:{status:"revoked"}}),1,"consent owner revokes");
  denied(await projection(member.token,"transactions"),"consent same JWT loses read");
  denied(await enroll(member.token,"accept",owner.id,invitation),"consent revoked invitation cannot replay");
  for(let i=0;i<2;i++){
    const newer=await enroll(owner.token,"invite",member.id);
    check(newer.status===200 && newer.data!==invitation,"consent fresh invitation "+i);
    denied(await enroll(member.token,"accept",owner.id,invitation),"consent previous invitation invalid "+i);
    rows(await request(owner.token,"vault_memberships",{method:"PATCH",filter:ms,body:{status:"revoked"}}),1,"consent cancel invitation "+i);
  }
  check((await enroll(owner.token,"invite",member.id)).status===429,"consent invitation rate limit");
  await unchanged(owner,"consent");
  sqlFile("scripts/mu6-enrollment-rollback-candidate.sql");
  record("consent rollback closes enrollment without broad grants");
  sqlFile("scripts/mu5-projection-rollback-candidate.sql");
  record("projection removed without reopening raw shared access");
  sqlFile("scripts/mu2-rollback-candidate.sql");
  record("atomic rollback applied");
  for (const table of tables) rows(await request(member.token, table, { filter: scope(owner) }), 0, "rollback same JWT " + table + " SELECT denied");
  await verifyMemberDenied(owner, member, "rollback");
  await unchanged(owner, "rollback");
  for (const table of tables) {
    const id = rowId + "-owner-crud";
    rows(await request(owner.token, table, { method: "POST", body: payload(owner, id) }), 1, "rollback owner " + table + " INSERT");
    rows(await request(owner.token, table, { method: "PATCH", filter: scope(owner, id), body: { data: { id, edited: true } } }), 1, "rollback owner " + table + " UPDATE");
    rows(await request(owner.token, table, { method: "DELETE", filter: scope(owner, id) }), 1, "rollback owner " + table + " DELETE");
  }
  // Fresh forward-only release rehearsal: no raw shared policies, no active pair at install.
  sqlFile("scripts/mu6-release-reset-disposable.sql");
  // PG17 rehearses the exact manual hosted install on the matching local baseline.
  // The disposable runner already refuses all non-loopback API/DB targets.
  const hostedRehearsal=String(evidence.postgresMajor)==="17";
  if(hostedRehearsal){
    const localCore=readFileSync("scripts/mu6-release-schema-candidate.sql","utf8").split("create schema mu2_private;")[1];
    const hostedCore=readFileSync("supabase/ops/family-release-install.sql","utf8").split("create schema mu2_private;")[1];
    const peerInstall=readFileSync("supabase/ops/family-peer-install.sql","utf8");
    const peerCore=peerInstall.slice(peerInstall.indexOf("create function mu2_private.family_peer()"),peerInstall.indexOf("commit;"));
    check(Boolean(localCore)&&Boolean(peerCore)&&localCore===hostedCore.replace("commit;\nnotify pgrst",peerCore+"commit;\nnotify pgrst"),"release hosted and local SQL core identical");
    fixture("grant truncate on public.profiles,public.app_settings,public.goals,public.transactions,public.annual_checklists,public.monthly_snapshots to anon,authenticated;");
    sqlFile("supabase/ops/family-release-install.sql");
    sqlFile("supabase/ops/family-peer-install.sql");
    record("release exact manual hosted install rehearsed on disposable PG17");
  } else sqlFile("scripts/mu6-release-schema-candidate.sql");
  // The release intentionally grants no service-role access to memberships.
  let releaseReady=false;
  for(let i=0;i<30;i++){
    const probe=await request(owner.token,"vault_memberships",{filter:{limit:"1"}});
    if(probe.status===200&&Array.isArray(probe.data)){releaseReady=true;break;}
    await new Promise(resolve=>setTimeout(resolve,500));
  }
  check(releaseReady,"release owner membership schema ready");
  const releaseEnroll=(token,action,peer,invitation=null)=>request(token,"rpc/vault_enrollment",{method:"POST",body:{p_action:action,p_peer:peer,p_invitation:invitation}});
  const releaseRead=(token)=>request(token,"rpc/vault_member_projection",{method:"POST",body:{p_owner:owner.id,p_domain:"transactions",p_offset:0,p_limit:500}});
  let unavailable;
  for(let i=0;i<30;i++){unavailable=await releaseEnroll(owner.token,"invite",member.id);if(unavailable.data?.code!=="PGRST202")break;await new Promise(resolve=>setTimeout(resolve,500));}
  denied(unavailable,"release dormant install denies invitations");
  denied(await releaseRead(member.token),"release dormant install denies projection");
  const familyScope=(token)=>request(token,"rpc/vault_family_scope",{method:"GET"});
  const familyPeer=(token)=>request(token,"rpc/vault_family_peer",{method:"GET"});
  anonymousDenied(await familyPeer(anon),"release anonymous peer denied");
  check((await familyPeer(owner.token)).data===null,"release dormant peer hidden");
  rows(await familyScope(owner.token),0,"release dormant scope locks");
  anonymousDenied(await familyScope(anon),"release anonymous scope denied");
  const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
  assert.ok(uuid.test(owner.id)&&uuid.test(member.id),"synthetic UUIDs");
  function fixture(sql){
    execFileSync("docker",["exec","-i","supabase_db_vwce-vault-local-h4h5","psql","-U","supabase_admin","-d","postgres","-X","-v","ON_ERROR_STOP=1"],{input:sql,stdio:["pipe","ignore","pipe"]});
  }
  fixture("insert into mu2_private.family_release(owner_id,member_id,enabled) values ('"+owner.id+"','"+member.id+"',false);");
  denied(await releaseEnroll(owner.token,"invite",member.id),"release disabled pair denies invite");
  check((await familyScope(owner.token)).data?.[0]?.kind==="owner","release disabled owner keeps owner scope");
  check((await familyScope(member.token)).data?.[0]?.kind==="locked","release disabled member locked");
  rows(await familyScope(stranger.token),0,"release third account has no scope");
  fixture("update mu2_private.family_release set enabled=true;");
  check((await familyPeer(owner.token)).data===member.id,"release verified owner receives exact peer");
  check((await familyPeer(member.token)).data===null,"release member cannot look up peer");
  check((await familyPeer(stranger.token)).data===null,"release stranger cannot look up peer");
  denied(await releaseEnroll(owner.token,"invite",stranger.id),"release exact recipient only");
  denied(await releaseEnroll(stranger.token,"invite",member.id),"release exact owner only");
  const parallel=await Promise.all([releaseEnroll(owner.token,"invite",member.id),releaseEnroll(owner.token,"invite",member.id)]);
  check(parallel.every(x=>x.status===200&&typeof x.data==="string")&&parallel[0].data===parallel[1].data,"release concurrent invitation idempotence");
  const oldInvite=parallel[0].data;
  fixture("update public.vault_memberships set expires_at=now()-interval '1 second';");
  denied(await releaseEnroll(member.token,"accept",owner.id,oldInvite),"release expired invitation denied");
  const renewed=await releaseEnroll(owner.token,"invite",member.id);
  check(renewed.status===200&&typeof renewed.data==="string"&&renewed.data!==oldInvite,"release expired invite can renew");
  denied(await releaseEnroll(member.token,"accept",owner.id,oldInvite),"release old invitation denied");
  denied(await releaseRead(member.token),"release consent required before projection");
  const invitedScope=await familyScope(member.token);
  check(invitedScope.data?.[0]?.kind==="invited"&&invitedScope.data?.[0]?.invitation_id===renewed.data,"release exact member receives invitation scope");
  denied(await releaseEnroll(stranger.token,"accept",owner.id,renewed.data),"release third party cannot consent");
  const accepts=await Promise.all([releaseEnroll(member.token,"accept",owner.id,renewed.data),releaseEnroll(member.token,"accept",owner.id,renewed.data)]);
  check(accepts.every(x=>x.status===200&&x.data===renewed.data),"release concurrent acceptance idempotence");
  rows(await releaseRead(member.token),1,"release accepted projection");
  check((await familyScope(member.token)).data?.[0]?.kind==="member","release accepted member scope");
  // This is a synthetic local Auth session only. Expiry or session removal
  // must invalidate the old JWT at the projection and consent boundary.
  fixture("update auth.sessions set not_after=now()-interval '1 second' where user_id='"+member.id+"';");
  denied(await releaseRead(member.token),"release expired session denies existing JWT");
  rows(await familyScope(member.token),0,"release expired session has no scope");
  denied(await releaseEnroll(member.token,"accept",owner.id,renewed.data),"release expired session denies consent");
  fixture("update auth.sessions set not_after=null where user_id='"+member.id+"';");
  rows(await releaseRead(member.token),1,"release verified session restored for fixture");
  for(const table of tables) rows(await request(member.token,table,{filter:scope(owner)}),0,"release raw "+table+" denied");
  await verifyMemberDenied(owner,member,"release");
  await unchanged(owner,"release");
  fixture("update mu2_private.family_release set enabled=false;");
  denied(await releaseRead(member.token),"release kill switch denies existing JWT");
  check((await familyScope(member.token)).data?.[0]?.kind==="locked","release kill switch member locked");
  denied(await releaseEnroll(member.token,"accept",owner.id,renewed.data),"release kill switch denies consent");
  fixture("update mu2_private.family_release set enabled=true;");
  rows(await request(owner.token,"vault_memberships",{method:"PATCH",filter:ms,body:{status:"revoked"}}),1,"release owner revokes");
  denied(await releaseRead(member.token),"release revoked projection denied");
  // Rehearse the exact additive hosted installer after the existing release,
  // preserving the preceding regression matrix and testing the old API bypass.
  sqlFile("supabase/ops/family-email-link-install.sql");
  const emailInvite=(token,email)=>request(token,"rpc/vault_email_invite",{method:"POST",body:{p_email:email}});
  const emailAccept=(token,secret)=>request(token,"rpc/vault_accept_email_link",{method:"POST",body:{p_owner:owner.id,p_secret:secret}});
  let emailReady;
  for(let i=0;i<30;i++){
    emailReady=await emailInvite(owner.token,stranger.email);
    if(emailReady.data?.code!=="PGRST202")break;
    await new Promise(resolve=>setTimeout(resolve,500));
  }
  denied(emailReady,"email link refuses unconfigured recipient");
  const anonymousInvite=await emailInvite(anon,member.email);
  check([401,403].includes(anonymousInvite.status)&&anonymousInvite.data?.code==="42501","email link anonymous issue denied");
  denied(await emailInvite(member.token,owner.email),"email link member cannot issue");
  // Reset only the synthetic rate fixture so this matrix can exercise renewal.
  fixture("delete from mu2_private.enrollment_rate;");
  const firstLink=await emailInvite(owner.token,member.email);
  check(firstLink.status===200&&/^[0-9a-f]{64}$/.test(firstLink.data),"email link issued for exact verified recipient");
  const linkScope=await familyScope(member.token);
  check(linkScope.data?.[0]?.kind==="invited"&&uuid.test(linkScope.data[0].invitation_id),"email link pending scope is not a secret");
  denied(await releaseEnroll(member.token,"accept",owner.id,linkScope.data[0].invitation_id),"email link legacy acceptance denied");
  denied(await emailAccept(member.token,"0".repeat(64)),"email link incorrect proof denied");
  denied(await emailAccept(stranger.token,firstLink.data),"email link forwarded to other account denied");
  denied(await releaseRead(member.token),"email link no read before acceptance");
  fixture("update mu2_private.family_link_proofs set issued_at=now()-interval '11 seconds';");
  const secondLink=await emailInvite(owner.token,member.email);
  check(secondLink.status===200&&/^[0-9a-f]{64}$/.test(secondLink.data)&&secondLink.data!==firstLink.data,"email link resend rotates secret");
  denied(await emailAccept(member.token,firstLink.data),"email link old proof denied");
  const redeemed=await emailAccept(member.token,secondLink.data);
  check(redeemed.status===200&&redeemed.data===linkScope.data[0].invitation_id,"email link verified recipient accepts once");
  denied(await emailAccept(member.token,secondLink.data),"email link replay denied");
  rows(await releaseRead(member.token),1,"email link read-only access works after consent");
  rows(await request(owner.token,"vault_memberships",{method:"PATCH",filter:ms,body:{status:"revoked"}}),1,"email link owner revokes");
  denied(await releaseRead(member.token),"email link revoke blocks projection");
  sqlFile(hostedRehearsal?"supabase/ops/family-release-shutdown.sql":"scripts/mu6-release-shutdown-candidate.sql");
  denied(await releaseRead(member.token),"release shutdown denies projection");
  await unchanged(owner,"release shutdown");
  await ownerCrud(owner,"release shutdown");
  evidence.result = "PASS";
} catch (error) {
  // Only assertion labels; do not print credentials, raw responses or SQL error content.
  const name = error?.code === "ERR_ASSERTION" ? error.message : (error?.message?.startsWith("membership schema cache") || error?.message?.startsWith("unexpected membership API") ? error.message : "local runner/SQL failure (inspect workflow step)");
  cases.push({ name, status: "FAIL" });
  console.error("FAIL: " + name);
  process.exitCode = 1;
} finally {
  evidence.total = cases.length;
  writeFileSync("mu5-evidence.json", JSON.stringify(evidence, null, 2) + "\n", { mode: 0o600 });
}
