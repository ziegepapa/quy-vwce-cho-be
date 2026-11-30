// Experimental migration preparation: read-only, no sync or database mutations.
// Never use this as a cutover authorization. A write freeze and server/local
// reconciliation must be independently verified before publishing.
import type { BackupPayload, BackupPortableDomain } from "../types";
import { BACKUP_PORTABLE_DOMAINS, BACKUP_SCHEMA_VERSION, DEXIE_DB_VERSION } from "../types";
import { APP_RELEASE_VERSION } from "../appVersion";
import { validateBackupPayload } from "../backupSchema";
import type { VwceDB } from "../db.m01a";

const memberFields={
  settings:["id","planName","contributionY2","vwceReturn","endDate","trackInAppCash"],
  transactions:["id","date","type","amount","unitPrice","quantity","fee","tax","goalId","createdAt","updatedAt","instrumentIsin"],
  monthlySnapshots:["id","year","month","totalValue"],
  goals:["id","name","dueDate","amount"],
} as const;
function project(row:object,fields:readonly string[]) {
  const values=row as Record<string,unknown>;
  return Object.fromEntries(fields.filter(key=>typeof values[key]==="string"||typeof values[key]==="boolean"||(typeof values[key]==="number"&&Number.isFinite(values[key]))).map(key=>[key,values[key]]));
}
export function prepareEncryptedSnapshot(input:unknown) {
  const valid=validateBackupPayload(input);
  if(!valid.ok || valid.payload.schemaVersion!==BACKUP_SCHEMA_VERSION || !valid.payload.metadata)throw new Error("Unverified vault snapshot");
  const owner=valid.payload;
  // Do not leak arbitrary transaction notes, child identity, depot statement
  // PDFs, local quotes, checklists, tombstones, private fields or backup metadata.
  const member={
    schemaVersion:1,
    settings:owner.settings.map(row=>project(row,memberFields.settings)),
    transactions:owner.transactions.map(row=>({...project(row,memberFields.transactions),notes:""})),
    monthlySnapshots:owner.monthlySnapshots.map(row=>project(row,memberFields.monthlySnapshots)),
    goals:owner.goals.map(row=>project(row,memberFields.goals)),
  };
  return {owner,member};
}

export async function captureMigrationSnapshot(db:VwceDB,userId:string):Promise<ReturnType<typeof prepareEncryptedSnapshot>> {
  if(!userId)throw new Error("Verified owner required");
  return db.transaction("r",[db.settings,db.goals,db.transactions,db.annualChecklists,db.monthlySnapshots,db.instruments,db.quotes,db.quoteCandidates,db.quotePreferences,db.outbox,db.conflicts,db.syncMeta],async()=>{
    const [pending,conflicts,metas]=await Promise.all([db.outbox.count(),db.conflicts.filter(c=>!c.resolved).count(),db.syncMeta.toArray()]);
    if(pending||conflicts||metas.some(m=>m.userId!==userId)||!metas.some(m=>m.userId===userId&&m.recoveryState==="complete"))throw new Error("Resolve synchronization and recovery before migration");
    const [settings,goalsAll,txAll,annualChecklists,monthlySnapshots,instruments,quotes,quoteCandidates,quotePreferences]=await Promise.all([
      db.settings.toArray(),db.goals.toArray(),db.transactions.toArray(),db.annualChecklists.toArray(),db.monthlySnapshots.toArray(),db.instruments.toArray(),db.quotes.toArray(),db.quoteCandidates.toArray(),db.quotePreferences.toArray()
    ]);
    if(settings.length!==1||settings[0].id!=="settings")throw new Error("Unexpected vault settings identity");
    const payload:BackupPayload={
      schemaVersion:BACKUP_SCHEMA_VERSION,exportedAt:new Date().toISOString(),settings,
      goals:goalsAll.filter(g=>!g.deletedAt),transactions:txAll.filter(t=>!t.deletedAt),
      deletedGoals:goalsAll.filter(g=>!!g.deletedAt),deletedTransactions:txAll.filter(t=>!!t.deletedAt),
      annualChecklists,monthlySnapshots,instruments,quotes,quoteCandidates,quotePreferences
    };
    payload.metadata={
      backupSchemaVersion:BACKUP_SCHEMA_VERSION,appReleaseVersion:APP_RELEASE_VERSION,dexieSchemaVersion:DEXIE_DB_VERSION,
      supportedDomains:[...BACKUP_PORTABLE_DOMAINS],
      recordCounts:Object.fromEntries(BACKUP_PORTABLE_DOMAINS.map(domain=>[domain,payload[domain]?.length??0])) as Record<BackupPortableDomain,number>
    };
    return prepareEncryptedSnapshot(payload);
  });
}
