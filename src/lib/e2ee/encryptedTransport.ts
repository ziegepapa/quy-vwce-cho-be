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

// Disposable candidate key-package API. Recovery and pairing codes stay on devices.
export function createEncryptedKeyTransport(rpc:Rpc){
  async function call(name:string,params:Record<string,unknown>={}){
    const {data,error}=await rpc(name,params);
    if(error)throw new Error("Encrypted key request failed");
    return data;
  }
  async function booleanResult(name:string,params:Record<string,unknown>){
    const result=await call(name,params);
    if(typeof result!=="boolean")throw new Error("Invalid encrypted key response");
    return result;
  }
  function object(value:unknown,keys:string):Record<string,unknown>|null{
    if(value===null)return null;
    if(!value||typeof value!=="object"||Array.isArray(value)||Object.keys(value).sort().join(",")!==keys)throw new Error("Invalid key package");
    return value as Record<string,unknown>;
  }
  function epoch(value:unknown):number{
    if(typeof value!=="number"||!Number.isSafeInteger(value)||value<1||value>2147483647)throw new Error("Invalid key epoch");
    return value;
  }
  return {
    // Bootstrap (revision 0, epoch 1) or rotate (revision >0, next epoch).
    // Caller must verify the new recovery code and durable snapshot first.
    async commitEpoch(vaultId:string,newEpoch:number,expectedRevision:number,keys:OwnerKeys,ownerEnvelope:OwnerKeyEnvelope,ownerData:unknown,memberData:unknown){
      epoch(newEpoch);
      if(!Number.isSafeInteger(expectedRevision)||expectedRevision<0||expectedRevision>=Number.MAX_SAFE_INTEGER||(expectedRevision===0)!==(newEpoch===1))throw new Error("Invalid epoch transition");
      const revision=expectedRevision+1;
      const [owner,projection]=await Promise.all([
        sealVaultJson(keys.owner,context(vaultId,newEpoch,revision,false),ownerData),
        sealVaultJson(keys.projection,context(vaultId,newEpoch,revision,true),memberData)
      ]);
      if(!await booleanResult("vault_e2ee_commit_epoch",{p_expected:expectedRevision,p_epoch:newEpoch,p_owner:owner,p_projection:projection,p_keys:ownerEnvelope}))throw new VaultRevisionConflict();
      return revision;
    },
    pair:(newEpoch:number,memberId:string,invitationId:string,keys:MemberKeyEnvelope)=>booleanResult("vault_e2ee_pair",{p_epoch:epoch(newEpoch),p_member:memberId,p_invitation:invitationId,p_keys:keys}),
    async readOwnerKeys(){
      const value=object(await call("vault_e2ee_owner_keys"),"epoch,keys");
      if(!value)return null;
      const keys=object(value.keys,"owner,projection,v");
      if(!keys||keys.v!==1)throw new Error("Invalid owner package");
      return {epoch:epoch(value.epoch),keys:keys as OwnerKeyEnvelope};
    },
    async readMemberKeys(){
      const value=object(await call("vault_e2ee_member_keys"),"epoch,invitationId,keys,memberId,vaultId");
      if(!value)return null;
      const keys=object(value.keys,"projection,v");
      if(!keys||keys.v!==1||typeof value.vaultId!=="string"||typeof value.memberId!=="string"||typeof value.invitationId!=="string")throw new Error("Invalid member package");
      return {epoch:epoch(value.epoch),vaultId:value.vaultId,memberId:value.memberId,invitationId:value.invitationId,keys:keys as MemberKeyEnvelope};
    }
  };
}
