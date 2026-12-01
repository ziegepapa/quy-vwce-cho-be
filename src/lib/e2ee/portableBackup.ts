// Encrypted portable migration backup. No server, no clear or overwrite of live data.
// The recovery code must be kept separately, never embedded in the exported file.
import { BACKUP_PORTABLE_DOMAINS, BACKUP_SCHEMA_VERSION, type BackupPayload } from "../types";
import type { VwceDB } from "../db.m01a";
import { prepareEncryptedSnapshot } from "./migrationSnapshot";
import { sealVaultJson, openVaultJson, type VaultCipherEnvelope, type VaultCipherContext } from "./vaultCipher";
import { recoverOwnerKeys, type OwnerKeyEnvelope, type OwnerKeys } from "./vaultKeyring";

export type PortableEncryptedBackup = {
  format:"vwce-vault-encrypted-backup";version:1;vaultId:string;epoch:number;
  keys:OwnerKeyEnvelope;cipher:VaultCipherEnvelope;
};
const exact=(value:unknown,keys:string):value is Record<string,unknown>=>!!value&&typeof value==="object"&&!Array.isArray(value)&&Object.keys(value).sort().join(",")===keys;
function context(vaultId:string,epoch:number):VaultCipherContext {
  if(typeof vaultId!=="string"||!vaultId||vaultId.length>128||!Number.isSafeInteger(epoch)||epoch<1)throw new Error("Invalid backup binding");
  return {purpose:"owner-row",vaultId,domain:"portable-backup",recordId:"vault",revision:epoch,keyId:"owner-v"+epoch};
}
function normalized(value:unknown):unknown {
  if(Array.isArray(value))return value.map(normalized);
  if(value&&typeof value==="object")return Object.fromEntries(Object.keys(value).sort().map(key=>[key,normalized((value as Record<string,unknown>)[key])]));
  return value;
}
function checked(input:unknown):BackupPayload{
  const owner=prepareEncryptedSnapshot(input).owner;
  if(owner.schemaVersion!==BACKUP_SCHEMA_VERSION||owner.settings.length!==1||owner.settings[0].id!=="settings"||BACKUP_PORTABLE_DOMAINS.some(d=>!Array.isArray(owner[d])))throw new Error("Incomplete migration backup");
  if(owner.transactions.some(t=>!!t.deletedAt)||owner.goals.some(g=>!!g.deletedAt))throw new Error("Invalid live backup rows");
  return owner;
}
export function canonicalPortableData(input:unknown):string{
  const owner=checked(input);
  const domains=BACKUP_PORTABLE_DOMAINS.map(domain=>{
    const rows=(owner[domain]??[]) as unknown as Record<string,unknown>[];
    const field=domain==="instruments"?"isin":"id";
    return [domain,rows.slice().sort((a,b)=>{const x=String(a[field]),y=String(b[field]);return x<y?-1:x>y?1:0;})];
  });
  return JSON.stringify(normalized({schemaVersion:owner.schemaVersion,domains}));
}
export async function portableDigest(input:unknown):Promise<string>{
  const bytes=new TextEncoder().encode(canonicalPortableData(input));
  try{return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),x=>x.toString(16).padStart(2,"0")).join("");}
  finally{bytes.fill(0);}
}
export async function createPortableBackup(vaultId:string,epoch:number,keys:OwnerKeys,envelope:OwnerKeyEnvelope,input:unknown):Promise<PortableEncryptedBackup>{
  const snapshot=checked(input),ctx=context(vaultId,epoch);
  const digest=await portableDigest(snapshot);
  const cipher=await sealVaultJson(keys.owner,ctx,{snapshot,digest});
  return {format:"vwce-vault-encrypted-backup",version:1,vaultId,epoch,keys:envelope,cipher};
}
export async function openPortableBackup(input:unknown,expectedVault:string,recoveryCode:string):Promise<{snapshot:BackupPayload;digest:string;epoch:number}>{
  if(!exact(input,"cipher,epoch,format,keys,vaultId,version")||input.format!=="vwce-vault-encrypted-backup"||input.version!==1||input.vaultId!==expectedVault||typeof input.epoch!=="number")throw new Error("Invalid encrypted backup");
  const ctx=context(expectedVault,input.epoch);
  if(!exact(input.keys,"owner,projection,v")||input.keys.v!==1)throw new Error("Invalid wrapped backup keys");
  const keys=await recoverOwnerKeys({vaultId:expectedVault,epoch:input.epoch},recoveryCode,input.keys as OwnerKeyEnvelope);
  const value=await openVaultJson(keys.owner,ctx,input.cipher);
  if(!exact(value,"digest,snapshot")||typeof value.digest!=="string")throw new Error("Invalid encrypted backup contents");
  const snapshot=checked(value.snapshot);
  const digest=await portableDigest(snapshot);
  if(digest!==value.digest)throw new Error("Encrypted backup digest mismatch");
  return {snapshot,digest,epoch:input.epoch};
}
// Independent local recovery rehearsal. It deliberately refuses the real vault
// database and refuses any nonempty target. All writes and checks are atomic.
export async function restoreIntoEmptyRehearsal(target:VwceDB,input:unknown):Promise<void>{
  if(!/^vwce-e2ee-rehearsal-[a-zA-Z0-9-]+$/.test(target.name))throw new Error("Only an isolated rehearsal database may be restored");
  const p=checked(input),expected=canonicalPortableData(p);
  const stores=[target.settings,target.goals,target.transactions,target.annualChecklists,target.monthlySnapshots,target.instruments,target.quotes,target.quoteCandidates,target.quotePreferences,target.outbox,target.conflicts,target.syncMeta,target.appMetadata];
  await target.transaction("rw",stores,async()=>{
    if((await Promise.all(stores.map(s=>s.count()))).some(n=>n!==0))throw new Error("Recovery target must be empty");
    await target.settings.bulkAdd(p.settings);
    await target.goals.bulkAdd([...p.goals,...(p.deletedGoals??[])]);
    await target.transactions.bulkAdd([...p.transactions,...(p.deletedTransactions??[])]);
    await target.annualChecklists.bulkAdd(p.annualChecklists);
    await target.monthlySnapshots.bulkAdd(p.monthlySnapshots);
    await target.instruments.bulkAdd(p.instruments??[]);
    await target.quotes.bulkAdd(p.quotes??[]);
    await target.quoteCandidates.bulkAdd(p.quoteCandidates??[]);
    await target.quotePreferences.bulkAdd(p.quotePreferences??[]);
    const [settings,goals,transactions,annualChecklists,monthlySnapshots,instruments,quotes,quoteCandidates,quotePreferences]=await Promise.all([
      target.settings.toArray(),target.goals.toArray(),target.transactions.toArray(),target.annualChecklists.toArray(),target.monthlySnapshots.toArray(),target.instruments.toArray(),target.quotes.toArray(),target.quoteCandidates.toArray(),target.quotePreferences.toArray()
    ]);
    const restored={...p,settings,goals:goals.filter(g=>!g.deletedAt),deletedGoals:goals.filter(g=>!!g.deletedAt),transactions:transactions.filter(t=>!t.deletedAt),deletedTransactions:transactions.filter(t=>!!t.deletedAt),annualChecklists,monthlySnapshots,instruments,quotes,quoteCandidates,quotePreferences};
    if(canonicalPortableData(restored)!==expected)throw new Error("Restored data mismatch");
  });
}
