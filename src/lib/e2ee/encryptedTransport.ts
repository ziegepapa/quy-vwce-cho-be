// Experimental parallel encrypted transport. No production import or activation.
// Whole-vault CAS is intentional: never silently merge or overwrite on conflict.
import { sealVaultJson, openVaultJson, type VaultCipherContext, type VaultCipherEnvelope } from "./vaultCipher";
import type { OwnerKeys, OwnerKeyEnvelope, MemberKeyEnvelope } from "./vaultKeyring";

export type EncryptedRevision = { epoch:number; revision:number; owner:VaultCipherEnvelope; projection:VaultCipherEnvelope };
export type EncryptedMemberRevision = Pick<EncryptedRevision,"epoch"|"revision"|"projection">;
export type EncryptedRevisionTransport = {
  readOwner:()=>Promise<EncryptedRevision|null>;
  readMember:()=>Promise<EncryptedMemberRevision|null>;
  compareAndSwap:(expectedRevision:number, next:EncryptedRevision)=>Promise<boolean>;
};
export class VaultRevisionConflict extends Error {
  constructor(){super("Encrypted vault revision conflict");this.name="VaultRevisionConflict";}
}
function context(vaultId:string,epoch:number,revision:number,projection:boolean):VaultCipherContext {
  if(!Number.isSafeInteger(epoch)||epoch<1||!Number.isSafeInteger(revision)||revision<1)throw new Error("Invalid encrypted revision");
  return {purpose:projection?"member-projection":"owner-row",vaultId,domain:"snapshot",recordId:"vault",revision,keyId:(projection?"projection":"owner")+"-v"+epoch};
}
function assertRevision(row:{epoch:number;revision:number},epoch:number,minRevision:number) {
  if(row.epoch!==epoch||!Number.isSafeInteger(row.revision)||row.revision<1||row.revision<minRevision)throw new Error("Stale or invalid encrypted vault");
}
export async function publishEncryptedRevision(transport:EncryptedRevisionTransport,vaultId:string,epoch:number,expectedRevision:number,keys:OwnerKeys,ownerData:unknown,memberData:unknown) {
  if(!Number.isSafeInteger(expectedRevision)||expectedRevision<0||expectedRevision>=Number.MAX_SAFE_INTEGER)throw new Error("Invalid expected revision");
  const revision=expectedRevision+1;
  const [owner,projection]=await Promise.all([
    sealVaultJson(keys.owner,context(vaultId,epoch,revision,false),ownerData),
    sealVaultJson(keys.projection,context(vaultId,epoch,revision,true),memberData)
  ]);
  if(!await transport.compareAndSwap(expectedRevision,{epoch,revision,owner,projection}))throw new VaultRevisionConflict();
  return revision;
}
export async function readEncryptedOwner(transport:EncryptedRevisionTransport,vaultId:string,epoch:number,minRevision:number,keys:OwnerKeys) {
  const row=await transport.readOwner();
  if(!row){if(minRevision>0)throw new Error("Encrypted vault missing");return null;}
  assertRevision(row,epoch,minRevision);
  return {revision:row.revision,data:await openVaultJson(keys.owner,context(vaultId,epoch,row.revision,false),row.owner)};
}
export async function readEncryptedMember(transport:EncryptedRevisionTransport,vaultId:string,epoch:number,minRevision:number,key:CryptoKey) {
  const row=await transport.readMember();
  if(!row){if(minRevision>0)throw new Error("Encrypted projection missing");return null;}
  assertRevision(row,epoch,minRevision);
  return {revision:row.revision,data:await openVaultJson(key,context(vaultId,epoch,row.revision,true),row.projection)};
}
// RPC boundary deliberately accepts only ciphertexts and public revision
// metadata, never keys, pairing codes, or decrypted values.
type Rpc = (name:string,params:Record<string,unknown>)=>Promise<{data:unknown;error:unknown}>;
export function createEncryptedTransport(rpc:Rpc):EncryptedRevisionTransport {
  async function call(name:string,params:Record<string,unknown>={}) {
    const {data,error}=await rpc(name,params);
    if(error)throw new Error("Encrypted vault request failed");
    return data;
  }
  async function read(member:boolean) {
    const data=await call(member?"vault_e2ee_read_member":"vault_e2ee_read_owner");
    if(data===null)return null;
    if(!data||typeof data!=="object"||Array.isArray(data))throw new Error("Invalid encrypted response");
    const row=data as EncryptedRevision;
    const expected=member?"epoch,projection,revision":"epoch,owner,projection,revision";
    if(Object.keys(row).sort().join(",")!==expected)throw new Error("Invalid encrypted response");
    return row;
  }
  return {
    readOwner:()=>read(false),
    readMember:()=>read(true),
    compareAndSwap:async(expectedRevision,next)=>{
      const result=await call("vault_e2ee_publish",{p_expected:expectedRevision,p_epoch:next.epoch,p_owner:next.owner,p_projection:next.projection});
      if(typeof result!=="boolean")throw new Error("Invalid encrypted write response");
      return result;
    }
  };
}
export type EncryptedKeyPackages = { owner:OwnerKeyEnvelope; member?:MemberKeyEnvelope };
