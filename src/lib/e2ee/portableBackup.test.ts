import "fake-indexeddb/auto";
import { afterEach,describe,it,expect } from "vitest";
import { VwceDB,db } from "../db.m01a";
import { defaultSettings } from "../defaults";
import { captureMigrationSnapshot } from "./migrationSnapshot";
import { createVaultKeyring } from "./vaultKeyring";
import { createPortableBackup,openPortableBackup,portableDigest,restoreIntoEmptyRehearsal } from "./portableBackup";
const id="synthetic-owner",now="2026-11-30T12:00:00Z";
const instances:VwceDB[]=[];
function fresh(){const t=new VwceDB("vwce-e2ee-rehearsal-"+crypto.randomUUID());instances.push(t);return t;}
afterEach(async()=>{for(const t of instances.splice(0))await t.delete();});
async function fixture(){
  const source=fresh();
  await source.settings.put({...defaultSettings(),childName:"private-child",planName:"family-plan"});
  await source.transactions.bulkPut([
    {id:"live",date:"2026-11-30",type:"cash_in",amount:123.45,notes:"private-note",createdAt:now,updatedAt:now,source:"manual"},
    {id:"deleted",date:"2026-11-30",type:"cash_in",amount:10,notes:"private-deleted",createdAt:now,updatedAt:now,source:"manual",deletedAt:now}
  ]);
  await source.syncMeta.put({id:"user_"+id,userId:id,lastPulledAt:now,lastPushedAt:now,migrateWizardDone:true,migrateWizardSkipped:false,recoveryState:"complete",updatedAt:now});
  const snapshot=(await captureMigrationSnapshot(source,id)).owner;
  const k=await createVaultKeyring({vaultId:id,epoch:1});
  const backup=await createPortableBackup(id,1,k.keys,k.ownerEnvelope,snapshot);
  return {source,snapshot,k,backup};
}
describe("Independent encrypted backup restore",()=>{
  it("recovers every portable domain and tombstone from file and separate code on an empty device",async()=>{
    const {source,snapshot,k,backup}=await fixture();
    const wire=JSON.stringify(backup);
    expect(wire).not.toMatch(/private-child|private-note|private-deleted|123\.45|VWCE-R1-/);
    const opened=await openPortableBackup(JSON.parse(wire),id,k.recoveryCode);
    expect(opened.digest).toBe(await portableDigest(snapshot));
    const target=fresh();
    await restoreIntoEmptyRehearsal(target,opened.snapshot);
    expect(await target.transactions.toArray()).toEqual(await source.transactions.toArray());
    expect(await target.settings.toArray()).toEqual(await source.settings.toArray());
    expect(await target.outbox.count()).toBe(0);
    expect(await target.syncMeta.count()).toBe(0);
    expect(await source.transactions.count()).toBe(2);
    await expect(restoreIntoEmptyRehearsal(target,opened.snapshot)).rejects.toThrow("empty");
    expect(await target.transactions.count()).toBe(2);
    await expect(restoreIntoEmptyRehearsal(db,opened.snapshot)).rejects.toThrow("isolated");
  });
  it("rejects a wrong code, different account, tampering and incomplete current-schema input",async()=>{
    const {k,backup,snapshot}=await fixture();
    const other=await createVaultKeyring({vaultId:id,epoch:1});
    await expect(openPortableBackup(backup,id,other.recoveryCode)).rejects.toThrow();
    await expect(openPortableBackup(backup,"stranger",k.recoveryCode)).rejects.toThrow();
    const altered=structuredClone(backup);
    altered.cipher.ct=(altered.cipher.ct[0]==="A"?"B":"A")+altered.cipher.ct.slice(1);
    await expect(openPortableBackup(altered,id,k.recoveryCode)).rejects.toThrow();
    const target=fresh();
    await expect(restoreIntoEmptyRehearsal(target,{...snapshot,deletedTransactions:undefined})).rejects.toThrow();
    expect(await target.transactions.count()).toBe(0);
  });
});
