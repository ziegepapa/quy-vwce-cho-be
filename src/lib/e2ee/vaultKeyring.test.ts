import { describe,it,expect } from "vitest";
import { createVaultKeyring,recoverOwnerKeys,createMemberPairing,openMemberPairing } from "./vaultKeyring";
import { sealVaultJson,openVaultJson,type VaultCipherContext } from "./vaultCipher";

const binding={vaultId:"synthetic-vault",epoch:1};
const ownerContext:VaultCipherContext={purpose:"owner-row",vaultId:binding.vaultId,domain:"transactions",recordId:"synthetic",revision:1,keyId:"owner-v1"};
const projectionContext:VaultCipherContext={...ownerContext,purpose:"member-projection",keyId:"projection-v1"};

describe("vault recovery and member key isolation",()=>{
  it("recovers both independent owner keys on a new device without exposing raw keys",async()=>{
    const k=await createVaultKeyring(binding);
    expect(k.keys.owner.extractable).toBe(false);
    expect(k.keys.projection.extractable).toBe(false);
    const recovered=await recoverOwnerKeys(binding,k.recoveryCode,k.ownerEnvelope);
    const row=await sealVaultJson(k.keys.owner,ownerContext,{amount:1});
    const projected=await sealVaultJson(k.keys.projection,projectionContext,{total:1});
    expect(await openVaultJson(recovered.owner,ownerContext,row)).toEqual({amount:1});
    expect(await openVaultJson(recovered.projection,projectionContext,projected)).toEqual({total:1});
    await expect(openVaultJson(recovered.projection,ownerContext,row)).rejects.toThrow();
    expect(JSON.stringify(k.ownerEnvelope)).not.toContain(k.recoveryCode);
  });
  it("shares only the member projection key and rejects using pairing code for owner recovery",async()=>{
    const k=await createVaultKeyring(binding);
    const p=await createMemberPairing(binding,k.recoveryCode,k.ownerEnvelope);
    expect(Object.keys(p.memberEnvelope).sort()).toEqual(["projection","v"]);
    const member=await openMemberPairing(binding,p.pairingCode,p.memberEnvelope);
    const projected=await sealVaultJson(k.keys.projection,projectionContext,{total:1});
    const owner=await sealVaultJson(k.keys.owner,ownerContext,{amount:1});
    expect(await openVaultJson(member,projectionContext,projected)).toEqual({total:1});
    await expect(openVaultJson(member,ownerContext,owner)).rejects.toThrow();
    await expect(recoverOwnerKeys(binding,p.pairingCode,k.ownerEnvelope)).rejects.toThrow();
    await expect(openMemberPairing(binding,k.recoveryCode,p.memberEnvelope)).rejects.toThrow();
    await expect(openMemberPairing(binding,p.pairingCode,k.ownerEnvelope)).rejects.toThrow();
  });
  it("fails closed for other vaults, epochs, wrong codes and swapped keys",async()=>{
    const k=await createVaultKeyring(binding);
    const other=await createVaultKeyring(binding);
    await expect(recoverOwnerKeys(binding,other.recoveryCode,k.ownerEnvelope)).rejects.toThrow();
    await expect(recoverOwnerKeys({...binding,epoch:2},k.recoveryCode,k.ownerEnvelope)).rejects.toThrow();
    await expect(recoverOwnerKeys({...binding,vaultId:"other"},k.recoveryCode,k.ownerEnvelope)).rejects.toThrow();
    await expect(recoverOwnerKeys(binding,k.recoveryCode,{...k.ownerEnvelope,owner:k.ownerEnvelope.projection})).rejects.toThrow();
    const p=await createMemberPairing(binding,k.recoveryCode,k.ownerEnvelope);
    await expect(openMemberPairing({...binding,epoch:2},p.pairingCode,p.memberEnvelope)).rejects.toThrow();
    await expect(openMemberPairing(binding,"VWCE-M1-invalid",p.memberEnvelope)).rejects.toThrow();
  });
});
