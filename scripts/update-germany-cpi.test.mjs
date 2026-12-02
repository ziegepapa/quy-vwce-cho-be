import {test} from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {parseOfficial,decide,readSnapshot,previousMonth,FILE} from "./update-germany-cpi.mjs";
const src=await readFile(new URL("./fixtures/germany-cpi-oct-2026.txt",import.meta.url),"utf8"),old=readSnapshot(src);
const table=(value=126.5,next=null,basis="2020=100")=>'<table><caption>Consumer price index for Germany '+basis+'</caption><tr><th>Year, month</th><th>Consumer price index overall</th></tr><tr><th rowspan="2">2026</th><th>Oct (October)</th><td>'+value.toFixed(1)+'</td></tr>'+(next===null?'':'<tr><th>Nov (November)</th><td>'+next.toFixed(1)+'</td></tr>')+'</table>';
const source=(t,date="November 17, 2026")=>t.repeat(3)+"<p>As at "+date+"</p>";
test("official snapshot is parsed and no duplicate is generated",()=>{
  assert.equal(old.latest,"2026-10");assert.equal(old.values.get(old.latest),126.5);
  const result=decide(src,parseOfficial(source(table())),"2026-12-02");
  assert.equal(result.decision,"noop");assert.equal(result.verified,126.5);assert.equal(result.content,undefined);
});
test("appends only previous month, no fabricated data; warns on abnormal change",()=>{
  for(const [value,expected] of [[125.9,"normal"],[135,"draft"]]){
    const result=decide(src,parseOfficial(source(table(126.5,value),"December 10, 2026")),"2026-12-11");
    assert.equal(result.decision,expected);const updated=readSnapshot(result.content);
    assert.equal(updated.latest,"2026-11");assert.equal(updated.values.get("2026-11"),value);
    for(const [key,n] of old.values)assert.equal(updated.values.get(key),n);
  }
});
test("wrong basis, disagreeing tables, changed prior index, future month fail closed",()=>{
  assert.throws(()=>parseOfficial(source(table(126.5,null,"2025=100"))));
  assert.throws(()=>parseOfficial(table()+table(126.6)+table()+"<p>As at November 17, 2026</p>"));
  assert.throws(()=>decide(src,parseOfficial(source(table(126.6))),"2026-12-02"));
  assert.throws(()=>decide(src,parseOfficial(source(table(126.5,125.9),"December 10, 2026")),"2026-11-18"));
  assert.equal(previousMonth("2027-01-11"),"2026-12");
});

test("recognizes raw official abbreviated month cells (HTML abbr rather than browser accessibility expansion)",()=>{const html=source(table().replace("Oct (October)",'<abbr title="October">Oct</abbr>'));assert.equal(parseOfficial(html).values.get("2026-10"),126.5);});

test("a historical revision blocks normal auto-merge and preserves prior published values",()=>{
  const html=source(table(126.5,125.9).replace("</table>",'<tr><th>2021</th><th>Feb</th><td>101.7</td></tr></table>'),"December 10, 2026");
  const result=decide(src,parseOfficial(html),"2026-12-11");assert.equal(result.decision,"draft");assert.equal(readSnapshot(result.content).values.get("2021-02"),101.6);
});
