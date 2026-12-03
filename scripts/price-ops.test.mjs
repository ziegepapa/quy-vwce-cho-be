import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { expectedSession, requirePublicationWindow, requireFresh, economicDigest,
  publicationBranch, publicationStatus } from "./price/ops.mjs";
import { parseOnvistaAsPrimary } from "./price/providers/onvista.mjs";
import { loadRegistry } from "./price/registry.mjs";
import { runMultiAssetUpdate } from "./price/orchestrator.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)),"..");
const registry = loadRegistry(path.join(ROOT,"scripts/price-instruments.json"));
const vwce = registry.liveEnabled.find(i=>i.isin==="IE00BK5BQT80");
const now = new Date("2026-12-03T18:20:00+01:00");
const session = "2026-12-03";
function doc(date=session, v=170, a=4.5) {
  return {schemaVersion:2, generatedAt:"2026-12-03T17:20:00Z",quotes:[
    {instrumentIsin:"IE00BK5BQT80",currency:"EUR",venue:"XETRA",asOf:date,price:v},
    {instrumentIsin:"IE000VAHT5T0",currency:"EUR",venue:"XETRA",asOf:date,price:a}
  ]};
}
test("actual Berlin gate blocks the observed early slot; DST and holidays correct",()=>{
  assert.throws(()=>requirePublicationWindow(new Date("2026-12-02T15:10:04Z")),/EARLY_RUN/);
  assert.throws(()=>requirePublicationWindow(new Date("2026-07-06T15:59:59Z")),/EARLY_RUN/);
  assert.equal(requirePublicationWindow(now),session);
  assert.equal(requirePublicationWindow(new Date("2026-07-06T16:00:00Z")),"2026-07-06");
  assert.equal(expectedSession(new Date("2026-12-24T18:00:00+01:00")),"2026-12-23");
  assert.equal(expectedSession(new Date("2027-03-29T19:00:00+02:00")),"2027-03-25");
  assert.equal(expectedSession(new Date("2026-12-28T08:17:00+01:00")),"2026-12-23");
});
test("both ETFs required; no stale, mixed-date or invalid session success",()=>{
  assert.throws(()=>requireFresh(doc("2026-12-01"),session),/MISSING_CLOSED_SESSION/);
  const mixed=doc();mixed.quotes[1].asOf="2026-12-02";
  assert.throws(()=>requireFresh(mixed,session),/MISSING_CLOSED_SESSION/);
  assert.throws(()=>requireFresh(doc("2026-02-30"),session),/SOURCE_INVALID/);
  assert.throws(()=>requireFresh({schemaVersion:2,quotes:[]},session),/SOURCE_INVALID/);
});
test("same-day correction needs a new branch; status demands main AND Pages",()=>{
  const first=doc(),second=doc(session,171);
  assert.notEqual(publicationBranch(first,session,123),publicationBranch(second,session,123));
  assert.notEqual(publicationBranch(first,session,123),publicationBranch(first,session,124));
  assert.equal(economicDigest(first),economicDigest({...first,generatedAt:"later"}));
  assert.equal(publicationStatus(second,first,first),"UNPUBLISHED_MAIN");
  assert.equal(publicationStatus(second,second,first),"UNPUBLISHED_PAGES");
  assert.equal(publicationStatus(second,second,second),"PUBLISHED");
});
function snapshot(inst=vwce,{last=170,previousLast=169,datetimeLast="2026-12-03T17:35:00+01:00",datetimePreviousLast="2026-12-02T17:36:00+01:00"}={}) {
  return {instrument:{isin:inst.isin},quoteList:{list:[{market:{name:"Xetra",codeExchange:"GER"},isoCurrency:"EUR",last,previousLast,datetimeLast,datetimePreviousLast}]}};
}
test("strict Onvista rejects intraday, future, late retail and unzoned timestamps",()=>{
  assert.equal(parseOnvistaAsPrimary(snapshot(),now,vwce,true).asOf,session);
  for(const datetimeLast of ["2026-12-03T16:10:00+01:00","2026-12-03T19:00:00+01:00","2026-12-03T18:05:00+01:00"]) {
    assert.equal(parseOnvistaAsPrimary(snapshot(vwce,{datetimeLast}),now,vwce,true).asOf,"2026-12-02");
  }
  assert.throws(()=>parseOnvistaAsPrimary(snapshot(vwce,{datetimeLast:"2026-12-03T17:35:00"}),now,vwce,true),/unparseable/);
  assert.throws(()=>parseOnvistaAsPrimary(snapshot(vwce,{datetimeLast:"2026-12-03T16:10:00+01:00",datetimePreviousLast:"2026-12-03T17:35:00+01:00"}),now,vwce,true),/no verified closed quote/);
  const yearEnd = snapshot(vwce,{datetimeLast:"2026-12-30T14:06:00+01:00",datetimePreviousLast:"2026-12-29T17:36:00+01:00"});
  assert.equal(parseOnvistaAsPrimary(yearEnd,new Date("2026-12-30T19:00:00+01:00"),vwce,true).asOf,"2026-12-30");
});
test("publication mode fails closed before touching files when one ETF is stale",async()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"price-ops-"));
  try {
    const quotesPath=path.join(dir,"quotes.json");
    const broken={chart:{error:{code:"429"}}};
    const vall=registry.liveEnabled.find(i=>i.isin!=="IE00BK5BQT80");
    await assert.rejects(runMultiAssetUpdate({quotesPath,legacyPath:path.join(dir,"legacy.json"),historyPath:path.join(dir,"history"),
      now,publicationExpected:session,requireCloseTimestamp:true,
      bodiesByIsin:{
        [vwce.isin]:{yahooBody:broken,onvistaBody:snapshot()},
        [vall.isin]:{yahooBody:broken,onvistaBody:snapshot(vall,{last:4.5,previousLast:4.4,datetimeLast:"2026-12-03T16:10:00+01:00"})}
      }
    }),/MISSING_CLOSED_SESSION/);
    assert.equal(fs.existsSync(quotesPath),false);
  } finally {fs.rmSync(dir,{recursive:true,force:true})}
});
test("production workflow is post-close gated, uses strict fetch and verifies actual publication",()=>{
  const workflow=fs.readFileSync(path.join(ROOT,".github/workflows/update-vwce-price.yml"),"utf8");
  assert.match(workflow,/cron: "17 17-21 \* \* 1-5"/);
  assert.doesNotMatch(workflow,/cron: "17 8 /);
  assert.match(workflow,/ops\.mjs window/);
  assert.match(workflow,/update-quotes\.mjs --publication/);
  assert.match(workflow,/bash scripts\/price\/publish\.sh/);
  const shell=fs.readFileSync(path.join(ROOT,"scripts/price/publish.sh"),"utf8");
  assert.doesNotMatch(shell,/already merged; no new PR needed/);
  assert.match(shell,/--match-head-commit/);
  assert.match(shell,/UNPUBLISHED_PAGES/);
  execFileSync("bash",["-n",path.join(ROOT,"scripts/price/publish.sh")]);
});

// Exercise the real shell with local git repositories and offline mock
// GitHub/Pages commands. No credentials or external requests.
function exercise({candidate,original=doc(session,169),stalePages=false,failedCI=false}) {
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),"price-publish-"));
  const bare=path.join(temp,"origin.git"),work=path.join(temp,"work"),bin=path.join(temp,"bin");
  fs.mkdirSync(work);fs.mkdirSync(bin);
  const git=(args,cwd=work)=>execFileSync("git",args,{cwd,stdio:["ignore","pipe","pipe"]}).toString().trim();
  const write=(name,body,mode=0o644)=>fs.writeFileSync(name,body,{mode});
  try {
    git(["init","--bare",bare],temp);
    git(["init","-b","main"]);
    git(["config","user.email","test@example.invalid"]);git(["config","user.name","Offline test"]);
    fs.mkdirSync(path.join(work,"public/data/price-history"),{recursive:true});
    fs.mkdirSync(path.join(work,"scripts/price"),{recursive:true});
    for(const n of ["ops.mjs","time.mjs","publish.sh"])fs.copyFileSync(path.join(ROOT,"scripts/price",n),path.join(work,"scripts/price",n));
    write(path.join(work,"public/data/quotes.json"),JSON.stringify(original));
    write(path.join(work,"public/data/vwce-price.json"),"{}");
    write(path.join(work,"public/data/price-history/IE00BK5BQT80.json"),"{}");
    git(["add","."]);git(["commit","-m","base"]);git(["remote","add","origin",bare]);git(["push","-u","origin","main"]);
    // Old same-date branch was already merged. A new valid correction must
    // use a different branch instead of pushing onto that merged PR.
    git(["branch","chore/price-2026-12-03"]);git(["push","origin","chore/price-2026-12-03"]);
    write(path.join(work,"public/data/quotes.json"),JSON.stringify(candidate));
    write(path.join(bin,"sleep"),"#!/bin/sh\nexit 0\n",0o755);
    write(path.join(bin,"gh"),[
      "#!/usr/bin/env bash","set -euo pipefail",
      'case "$1 $2" in',
      '  "pr list") if [[ "$*" == *"--head"* ]]; then echo 99; else echo "[]"; fi;;',
      '  "pr create") echo created;;',
      '  "pr checks") echo "$MOCK_CHECKS";;',
      '  "pr merge") git push origin HEAD:main;;',
      '  *) echo unexpected gh "$*" >&2; exit 1;;',
      "esac"
    ].join("\n")+"\n",0o755);
    write(path.join(bin,"curl"),[
      "#!/usr/bin/env bash","set -euo pipefail",
      'while [[ "$1" != "-o" ]]; do shift; done; shift',
      'if [[ "$STALE_PAGES" == 1 ]]; then cp "$MOCK_ORIGINAL" "$1"; else git --git-dir="$MOCK_BARE" show main:public/data/quotes.json > "$1"; fi'
    ].join("\n")+"\n",0o755);
    const originalFile=path.join(temp,"original.json");write(originalFile,JSON.stringify(original));
    const checks=["test-build","edge-smoke","preview-smoke"].map(name=>({name,workflow:"Test and Deploy",state:failedCI&&name==="edge-smoke"?"FAILURE":"SUCCESS"}));
    const result=spawnSync("bash",["scripts/price/publish.sh"],{cwd:work,encoding:"utf8",timeout:30000,
      env:{...process.env,PATH:bin+":"+process.env.PATH,PRICE_EXPECTED_SESSION:session,GITHUB_RUN_ID:"123",GITHUB_RUN_ATTEMPT:"1",
      MOCK_CHECKS:JSON.stringify(checks),MOCK_BARE:bare,MOCK_ORIGINAL:originalFile,STALE_PAGES:stalePages?"1":"0"}});
    return {status:result.status,output:result.stdout+result.stderr,main:JSON.parse(git(["--git-dir",bare,"show","main:public/data/quotes.json"])),
      branches:git(["--git-dir",bare,"branch","--list"])};
  } finally {fs.rmSync(temp,{recursive:true,force:true})}
}
test("actual publication shell creates separate branch after old merged PR and proves both targets",()=>{
  const candidate=doc();
  const r=exercise({candidate});
  assert.equal(r.status,0,r.output);
  assert.match(r.output,/PUBLICATION_PASS asOf=2026-12-03/);
  assert.equal(economicDigest(r.main),economicDigest(candidate));
  assert.match(r.branches,/chore\/price-2026-12-03-[a-f0-9]{16}-123-1/);
});
test("actual publication shell fails if Pages stale even though main matches",()=>{
  const r=exercise({candidate:doc(),stalePages:true});
  assert.equal(r.status,1,r.output);
  assert.match(r.output,/UNPUBLISHED_PAGES/);
  assert.doesNotMatch(r.output,/PUBLICATION_PASS/);
});
test("actual publication shell refuses merge if edge-smoke red",()=>{
  const original=doc(session,169);
  const r=exercise({candidate:doc(),original,failedCI:true});
  assert.equal(r.status,1,r.output);
  assert.match(r.output,/PR CI failed/);
  assert.equal(economicDigest(r.main),economicDigest(original));
});
