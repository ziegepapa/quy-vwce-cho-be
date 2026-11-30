import { describe,it,expect } from "vitest";
import { createVaultKeyring,createMemberPairing,openMemberPairing } from "./vaultKeyring";
import { publishEncryptedRevision,readEncryptedOwner,readEncryptedMember,createEncryptedTransport,VaultRevisionConflict,type EncryptedRevision,type EncryptedRevisionTransport } from "./encryptedTransport";
const binding={vaultId:"synthetic-vault",epoch:1};
const pair={...binding,memberId:"11111111-1111-4111-8111-111111111111",invitationId:"22222222-2222-4222-8222-222222222222"};
function fixture(){
  let current:EncryptedRevision|null=null;
  const transport:EncryptedRevisionTransport={
    readOwner:async()=>current,
    readMember:async()=>current?{epoch:current.epoch,revision:current.revision,projection:current.projection}:null,
    compareAndSwap:async(expected,next)=>{
      if((current?.revision??0)!==expected)return false;
      current=structuredClone(next);return true;
    }
  };
  return transport;
}
describe("encrypted sync revision boundary",()=>{
  it("publishes only ciphertext, restores the exact owner snapshot and the separate member projection",async()=>{
    const k=await createVaultKeyring(binding),t=fixture();
    const owner={transactions:[{id:"synthetic",amount:123.45,notes:"private-only"}],settings:{childName:"synthetic-child"}};
    const member={transactions:[{id:"synthetic",amount:123.45}]};
    expect(await publishEncryptedRevision(t,binding.vaultId,1,0,k.keys,owner,member)).toBe(1);
    expect(JSON.stringify(await t.readOwner())).not.toContain("private-only");
    expect(await readEncryptedOwner(t,binding.vaultId,1,1,k.keys)).toEqual({revision:1,data:owner});
    const p=await createMemberPairing(pair,k.recoveryCode,k.ownerEnvelope);
    const mk=await openMemberPairing(pair,p.pairingCode,p.memberEnvelope);
    expect(await readEncryptedMember(t,binding.vaultId,1,1,mk)).toEqual({revision:1,data:member});
    await expect(readEncryptedOwner(t,binding.vaultId,1,1,{owner:mk,projection:mk})).rejects.toThrow();
  });
  it("prevents stale writes, mismatched epochs and rollback beneath locally trusted revision",async()=>{
    const k=await createVaultKeyring(binding),t=fixture();
    const race=await Promise.allSettled([publishEncryptedRevision(t,binding.vaultId,1,0,k.keys,{a:1},{a:1}),publishEncryptedRevision(t,binding.vaultId,1,0,k.keys,{a:2},{a:2})]);
    expect(race.filter(x=>x.status==="fulfilled")).toHaveLength(1);
    const loser=race.find(x=>x.status==="rejected");
    expect(loser?.status==="rejected"&&loser.reason).toBeInstanceOf(VaultRevisionConflict);
    await expect(readEncryptedOwner(t,binding.vaultId,1,2,k.keys)).rejects.toThrow();
    await expect(readEncryptedOwner(t,binding.vaultId,2,1,k.keys)).rejects.toThrow();
    await expect(readEncryptedOwner(fixture(),binding.vaultId,1,1,k.keys)).rejects.toThrow();
    expect(await publishEncryptedRevision(t,binding.vaultId,1,1,k.keys,{a:3},{a:3})).toBe(2);
  });
  it("sends only allowed ciphertext RPC parameters and rejects unsafe response shapes",async()=>{
    const k=await createVaultKeyring(binding);
    const seen:unknown[]=[];
    const t=createEncryptedTransport(async(name,params)=>{seen.push({name,params});return {data:true,error:null};});
    await publishEncryptedRevision(t,binding.vaultId,1,0,k.keys,{secret:"unique-private-plaintext"},{total:20});
    const sent=seen[0] as {name:string;params:Record<string,unknown>};
    expect(sent.name).toBe("vault_e2ee_publish");
    expect(Object.keys(sent.params).sort()).toEqual(["p_epoch","p_expected","p_owner","p_projection"]);
    expect(JSON.stringify(seen)).not.toContain("unique-private-plaintext");
    const bad=createEncryptedTransport(async()=>({data:{epoch:1,revision:1,projection:{},owner:{}},error:null}));
    await expect(bad.readMember()).rejects.toThrow();
  });
});
