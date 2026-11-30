import "fake-indexeddb/auto";
import { beforeEach,describe,it,expect } from "vitest";
import { db } from "../db.m01a";
import { defaultSettings } from "../defaults";
import { captureMigrationSnapshot,prepareEncryptedSnapshot } from "./migrationSnapshot";
import { createVaultKeyring,recoverOwnerKeys } from "./vaultKeyring";
import { publishEncryptedRevision,readEncryptedOwner,type EncryptedRevision,type EncryptedRevisionTransport } from "./encryptedTransport";
const id="synthetic-owner",now="2026-11-30T12:00:00Z";
beforeEach(async()=>{
  await db.delete();await db.open();
  await db.settings.put({...defaultSettings(),childName:"private-child",planName:"family-plan"});
  await db.transactions.put({id:"live",date:"2026-11-30",type:"cash_in",amount:123.45,notes:"private-note",createdAt:now,updatedAt:now,source:"manual"});
  await db.transactions.put({id:"deleted",date:"2026-11-30",type:"cash_in",amount:10,notes:"private-deleted",createdAt:now,updatedAt:now,source:"manual",deletedAt:now});
  await db.syncMeta.put({id:"user_"+id,userId:id,lastPulledAt:now,lastPushedAt:now,migrateWizardDone:true,migrateWizardSkipped:false,recoveryState:"complete",updatedAt:now});
});
describe("E2EE migration preparation",()=>{
  it("preserves owner snapshot and tombstones while strictly projecting member fields",async()=>{
    const snapshot=await captureMigrationSnapshot(db,id);
    expect(snapshot.owner.transactions).toHaveLength(1);
    expect(snapshot.owner.deletedTransactions).toHaveLength(1);
    expect(snapshot.owner.metadata?.recordCounts.deletedTransactions).toBe(1);
    expect(snapshot.member.transactions).toMatchObject([{id:"live",amount:123.45,notes:""}]);
    expect(JSON.stringify(snapshot.member)).not.toMatch(/private-child|private-note|private-deleted/);
    const k=await createVaultKeyring({vaultId:id,epoch:1});let row:EncryptedRevision|null=null;
    const t:EncryptedRevisionTransport={readOwner:async()=>row,readMember:async()=>null,compareAndSwap:async(expected,next)=>{if(expected!==0||row)return false;row=next;return true;}};
    await publishEncryptedRevision(t,id,1,0,k.keys,snapshot.owner,snapshot.member);
    const restored=await readEncryptedOwner(t,id,1,1,await recoverOwnerKeys({vaultId:id,epoch:1},k.recoveryCode,k.ownerEnvelope));
    expect(prepareEncryptedSnapshot(restored?.data)).toEqual(snapshot);
    expect(await db.transactions.count()).toBe(2);
  });
  it("blocks pending outbox, incomplete recovery and mismatched account before capture",async()=>{
    await expect(captureMigrationSnapshot(db,"stranger")).rejects.toThrow();
    await db.outbox.put({id:"pending",table:"transactions",entityId:"live",op:"delete",payload:null,version:1,createdAt:now,attempts:0});
    await expect(captureMigrationSnapshot(db,id)).rejects.toThrow();
    await db.outbox.clear();
    await db.syncMeta.update("user_"+id,{recoveryState:"required"});
    await expect(captureMigrationSnapshot(db,id)).rejects.toThrow();
    expect(await db.transactions.count()).toBe(2);
  });
});
