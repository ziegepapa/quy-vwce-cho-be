// Experimental key lifecycle. No production wiring, storage, or network access.
// Recovery codes are independent of login credentials. Transfer member codes
// out of band only after verifying the recipient. Never log any of these values.
import { generateVaultSecret, importVaultSecret, sealVaultJson, openVaultJson, type VaultCipherEnvelope, type VaultCipherContext } from "./vaultCipher";

type Binding = { vaultId: string; epoch: number };
type Slot = "owner" | "projection";
export type OwnerKeyEnvelope = { v: 1; owner: VaultCipherEnvelope; projection: VaultCipherEnvelope };
export type MemberKeyEnvelope = { v: 1; projection: VaultCipherEnvelope };
export type OwnerKeys = { owner: CryptoKey; projection: CryptoKey };

function encodeSecret(raw: Uint8Array): string {
  return btoa(String.fromCharCode(...raw)).split("+").join("-").split("/").join("_").replace(/=+$/g,"");
}
function decodeSecret(value: unknown): Uint8Array<ArrayBuffer> {
  if(typeof value !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(value)) throw new Error("Invalid recovery secret");
  const raw=Uint8Array.from(atob(value.replace(/-/g,"+").replace(/_/g,"/")+"="),c=>c.charCodeAt(0));
  if(raw.length!==32 || encodeSecret(raw)!==value) {raw.fill(0);throw new Error("Invalid recovery secret");}
  return raw;
}
function context(binding: Binding, slot: Slot, mode: "recovery" | "pairing"): VaultCipherContext {
  if(!Number.isSafeInteger(binding.epoch) || binding.epoch<1 || !binding.vaultId || binding.vaultId.length>128) throw new Error("Invalid key binding");
  return {purpose:"key-wrap",vaultId:binding.vaultId,domain:mode,recordId:slot,revision:binding.epoch,keyId:slot+"-v"+binding.epoch};
}
async function wrapper(secret: Uint8Array<ArrayBuffer>, binding: Binding, slot: Slot, mode: "recovery" | "pairing") {
  const c=context(binding,slot,mode);
  const source=await crypto.subtle.importKey("raw",secret,"HKDF",false,["deriveKey"]);
  return crypto.subtle.deriveKey({name:"HKDF",hash:"SHA-256",salt:new TextEncoder().encode("vwce-vault-keywrap-v1"),info:new TextEncoder().encode(JSON.stringify([c.vaultId,c.domain,c.recordId,c.revision]))},source,{name:"AES-GCM",length:256},false,["encrypt","decrypt"]);
}
async function wrap(secret: Uint8Array<ArrayBuffer>, raw: Uint8Array<ArrayBuffer>, binding: Binding, slot: Slot, mode: "recovery" | "pairing") {
  return sealVaultJson(await wrapper(secret,binding,slot,mode),context(binding,slot,mode),{key:encodeSecret(raw)});
}
async function unwrap(secret: Uint8Array<ArrayBuffer>, envelope: VaultCipherEnvelope, binding: Binding, slot: Slot, mode: "recovery" | "pairing") {
  const value=await openVaultJson(await wrapper(secret,binding,slot,mode),context(binding,slot,mode),envelope);
  if(!value || typeof value!=="object" || Object.keys(value).length!==1 || !("key" in value)) throw new Error("Invalid key payload");
  return decodeSecret(value.key);
}
function decodeCode(code: string, mode: "recovery" | "pairing") {
  const prefix=mode==="recovery"?"VWCE-R1-":"VWCE-M1-";
  if(typeof code!=="string" || !code.startsWith(prefix)) throw new Error("Wrong code type");
  return decodeSecret(code.slice(prefix.length));
}
export async function createVaultKeyring(binding: Binding): Promise<{keys:OwnerKeys;recoveryCode:string;ownerEnvelope:OwnerKeyEnvelope}> {
  context(binding,"owner","recovery");
  const recovery=generateVaultSecret(), owner=generateVaultSecret(), projection=generateVaultSecret();
  try {
    const ownerEnvelope:OwnerKeyEnvelope={v:1,owner:await wrap(recovery,owner,binding,"owner","recovery"),projection:await wrap(recovery,projection,binding,"projection","recovery")};
    return {keys:{owner:await importVaultSecret(owner),projection:await importVaultSecret(projection)},recoveryCode:"VWCE-R1-"+encodeSecret(recovery),ownerEnvelope};
  } finally {recovery.fill(0);owner.fill(0);projection.fill(0);}
}
export async function recoverOwnerKeys(binding: Binding, code: string, envelope: OwnerKeyEnvelope): Promise<OwnerKeys> {
  if(envelope?.v!==1) throw new Error("Invalid owner envelope");
  const recovery=decodeCode(code,"recovery");
  let owner: Uint8Array<ArrayBuffer>|undefined, projection: Uint8Array<ArrayBuffer>|undefined;
  try {
    owner=await unwrap(recovery,envelope.owner,binding,"owner","recovery");
    projection=await unwrap(recovery,envelope.projection,binding,"projection","recovery");
    return {owner:await importVaultSecret(owner),projection:await importVaultSecret(projection)};
  } finally {recovery.fill(0);owner?.fill(0);projection?.fill(0);}
}
// Owner must explicitly present recovery code to generate a separate, one-use
// pairing package. Caller must enforce consent, expiry and server-side single use.
export async function createMemberPairing(binding: Binding, recoveryCode: string, ownerEnvelope: OwnerKeyEnvelope): Promise<{pairingCode:string;memberEnvelope:MemberKeyEnvelope}> {
  if(ownerEnvelope?.v!==1) throw new Error("Invalid owner envelope");
  const recovery=decodeCode(recoveryCode,"recovery"), pairing=generateVaultSecret();
  let raw: Uint8Array<ArrayBuffer>|undefined;
  try {
    raw=await unwrap(recovery,ownerEnvelope.projection,binding,"projection","recovery");
    return {pairingCode:"VWCE-M1-"+encodeSecret(pairing),memberEnvelope:{v:1,projection:await wrap(pairing,raw,binding,"projection","pairing")}};
  } finally {recovery.fill(0);pairing.fill(0);raw?.fill(0);}
}
export async function openMemberPairing(binding: Binding, code: string, envelope: MemberKeyEnvelope): Promise<CryptoKey> {
  if(envelope?.v!==1 || Object.keys(envelope).sort().join(",")!=="projection,v") throw new Error("Invalid member envelope");
  const pairing=decodeCode(code,"pairing");
  let raw: Uint8Array<ArrayBuffer>|undefined;
  try {raw=await unwrap(pairing,envelope.projection,binding,"projection","pairing");return await importVaultSecret(raw);}
  finally {pairing.fill(0);raw?.fill(0);}
}
