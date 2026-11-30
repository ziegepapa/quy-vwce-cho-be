// Experimental E2EE building block. Not wired to production sync or storage.
// A non-extractable CryptoKey is required; keys and cleartext never go into logs.
export type VaultCipherContext = {
  purpose: "owner-row" | "member-projection" | "key-wrap";
  vaultId: string;
  domain: string;
  recordId: string;
  revision: number;
  keyId: string;
};
export type VaultCipherEnvelope = { v: 1; alg: "A256GCM"; iv: string; ct: string };
const MAX_PLAINTEXT = 8 * 1024 * 1024;
const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });
function aad(c: VaultCipherContext) {
  if (!["owner-row","member-projection","key-wrap"].includes(c.purpose) ||
      !Number.isSafeInteger(c.revision) || c.revision < 0 ||
      ![c.vaultId,c.domain,c.recordId,c.keyId].every(v => typeof v === "string" && v.length > 0 && v.length <= 256)) {
    throw new Error("Invalid vault cipher context");
  }
  return encoder.encode(JSON.stringify(["vwce-vault-e2ee",1,c.purpose,c.vaultId,c.domain,c.recordId,c.revision,c.keyId]));
}
function b64(bytes: Uint8Array) {
  let s = "";
  for (let i=0;i<bytes.length;i+=8192) s+=String.fromCharCode(...bytes.subarray(i,i+8192));
  return btoa(s).split("+").join("-").split("/").join("_").replace(/=+$/g,"");
}
function unb64(value: string, max: number): Uint8Array<ArrayBuffer> {
  if (typeof value !== "string" || value.length > Math.ceil(max * 4 / 3) || !/^[A-Za-z0-9_-]+$/.test(value) || value.length % 4 === 1) throw new Error("Invalid vault envelope");
  const raw=atob(value.replace(/-/g,"+").replace(/_/g,"/").padEnd(Math.ceil(value.length/4)*4,"="));
  const result=Uint8Array.from(raw,c=>c.charCodeAt(0));
  if (result.length>max || b64(result)!==value) throw new Error("Invalid vault envelope");
  return result;
}
function assertKey(key: CryptoKey) {
  if (key.type!=="secret" || key.extractable || key.algorithm.name!=="AES-GCM" || (key.algorithm as AesKeyAlgorithm).length!==256) throw new Error("Invalid vault key");
}
export function generateVaultSecret(): Uint8Array<ArrayBuffer> {
  return crypto.getRandomValues(new Uint8Array(32));
}
export async function importVaultSecret(secret: Uint8Array<ArrayBuffer>): Promise<CryptoKey> {
  if (secret.byteLength!==32) throw new Error("Invalid vault secret");
  return crypto.subtle.importKey("raw",secret,{name:"AES-GCM"},false,["encrypt","decrypt"]);
}
export async function sealVaultJson(key: CryptoKey, context: VaultCipherContext, value: unknown): Promise<VaultCipherEnvelope> {
  assertKey(key);
  const serialized=JSON.stringify(value);
  if (serialized===undefined) throw new Error("Invalid vault value");
  const plaintext=encoder.encode(serialized);
  if (plaintext.length>MAX_PLAINTEXT) throw new Error("Vault value too large");
  const iv=crypto.getRandomValues(new Uint8Array(12));
  try {
    const ct=await crypto.subtle.encrypt({name:"AES-GCM",iv,additionalData:aad(context),tagLength:128},key,plaintext);
    return {v:1,alg:"A256GCM",iv:b64(iv),ct:b64(new Uint8Array(ct))};
  } finally { plaintext.fill(0); }
}
export async function openVaultJson(key: CryptoKey, context: VaultCipherContext, envelope: unknown): Promise<unknown> {
  assertKey(key);
  if (!envelope || typeof envelope!=="object") throw new Error("Invalid vault envelope");
  const e=envelope as Partial<VaultCipherEnvelope>;
  if (e.v!==1 || e.alg!=="A256GCM" || typeof e.iv!=="string" || typeof e.ct!=="string") throw new Error("Invalid vault envelope");
  const iv=unb64(e.iv,12), ct=unb64(e.ct,MAX_PLAINTEXT+16);
  if (iv.length!==12 || ct.length<16) throw new Error("Invalid vault envelope");
  const plaintext=new Uint8Array(await crypto.subtle.decrypt({name:"AES-GCM",iv,additionalData:aad(context),tagLength:128},key,ct));
  try { return JSON.parse(decoder.decode(plaintext)); }
  finally { plaintext.fill(0); }
}
