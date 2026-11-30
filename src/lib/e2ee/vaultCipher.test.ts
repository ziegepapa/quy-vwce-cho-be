import { describe, it, expect } from "vitest";
import { generateVaultSecret, importVaultSecret, sealVaultJson, openVaultJson, type VaultCipherContext } from "./vaultCipher";
const context:VaultCipherContext={purpose:"owner-row",vaultId:"test-vault",domain:"transactions",recordId:"synthetic-1",revision:1,keyId:"owner-v1"};
async function key(){const s=generateVaultSecret();try{return await importVaultSecret(s);}finally{s.fill(0);}}
describe("experimental E2EE envelope",()=>{
  it("round trips arbitrary JSON without cleartext in the envelope",async()=>{
    const k=await key(),value={amount:123.45,notes:"synthetic-private-Đức",tags:["a",null]};
    expect(k.extractable).toBe(false);
    const e=await sealVaultJson(k,context,value);
    expect(JSON.stringify(e)).not.toContain(value.notes);
    expect(await openVaultJson(k,context,e)).toEqual(value);
    expect((await sealVaultJson(k,context,value)).iv).not.toBe(e.iv);
  });
  it("rejects wrong key, tampering and replay in a different context",async()=>{
    const k=await key(),e=await sealVaultJson(k,context,{amount:1});
    await expect(openVaultJson(await key(),context,e)).rejects.toThrow();
    await expect(openVaultJson(k,context,{...e,ct:(e.ct[0]==="A"?"B":"A")+e.ct.slice(1)})).rejects.toThrow();
    for(const c of [{...context,purpose:"member-projection" as const},{...context,vaultId:"other"},{...context,domain:"goals"},{...context,recordId:"other"},{...context,revision:2},{...context,keyId:"owner-v2"}]){
      await expect(openVaultJson(k,c,e)).rejects.toThrow();
    }
  });
  it("fails closed on malformed envelope or invalid key material",async()=>{
    const k=await key();
    await expect(importVaultSecret(new Uint8Array(31))).rejects.toThrow();
    await expect(openVaultJson(k,context,{v:0,alg:"A256GCM",iv:"x",ct:"x"})).rejects.toThrow();
    await expect(sealVaultJson(k,{...context,revision:-1},{x:1})).rejects.toThrow();
    await expect(sealVaultJson(k,context,undefined)).rejects.toThrow();
  });
});
