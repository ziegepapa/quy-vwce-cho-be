import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
const assets=readdirSync("dist/assets");
const sw=readFileSync("dist/sw.js","utf8");
const match=sw.match(/precacheAndRoute\(\[([\s\S]*?)\]/);
assert.ok(match,"missing precache manifest");
const manifest=match[1];
for(const prefix of ["LocalSharingGate-"]){
  for(const extension of [".js"]){
    const file=assets.find(x=>x.startsWith(prefix)&&x.endsWith(extension));
    assert.ok(file&&manifest.includes(file),"offline authorization gate asset not precached: "+extension);
  }
}
for(const prefix of ["LocalMemberManagement-","SharedMemberVault-","FamilyAccessScreen-","mu4SharedReader-"]){
 const chunk=assets.find(x=>x.startsWith(prefix)&&x.endsWith(".js"));
 assert.ok(chunk,"missing enabled online feature chunk "+prefix);
 assert.ok(!manifest.includes(chunk),"online-only chunk in precache "+prefix);
}
console.log("PASS offline gate retained; only network-dependent family chunks excluded");
