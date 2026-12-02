import { readFile,writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
export const SOURCE="https://www.destatis.de/EN/Themes/Economy/Prices/Consumer-Price-Index/Tables/Consumer-prices-12-divisions.html";
export const FILE="src/data/germanyCpi.ts";
const months=["January","February","March","April","May","June","July","August","September","October","November","December"];
const clean=s=>s.replace(/<[^>]*>/g," ").replace(/&(?:nbsp|#160|#xA0);/gi," ").replace(/&amp;/g,"&").replace(/\s+/g," ").trim();
const monthKey=(year,month)=>year+"-"+String(month).padStart(2,"0");
export function previousMonth(iso){const d=new Date(iso+"T00:00:00Z");if(!Number.isFinite(d.getTime()))throw Error("invalid date");d.setUTCDate(1);d.setUTCMonth(d.getUTCMonth()-1);return d.toISOString().slice(0,7);}
export function readSnapshot(src){
  const latest=src.match(/export const CPI_LATEST="(\d{4}-\d{2})";/)?.[1];
  const date=src.match(/export const CPI_AS_OF="(\d{4}-\d{2}-\d{2})";/)?.[1];
  const body=src.match(/const years: Record<string,number\[\]> = (\{[\s\S]*?\});/)?.[1];
  if(!latest||!date||!body)throw Error("Unexpected snapshot schema");
  const years=JSON.parse(body),values=new Map();
  for(const [year,arr] of Object.entries(years)){
    if(!/^\d{4}$/.test(year)||!Array.isArray(arr)||arr.length<1||arr.length>12||arr.some(n=>!Number.isFinite(n)||n<50||n>500))throw Error("Invalid snapshot series");
    arr.forEach((value,i)=>values.set(monthKey(year,i+1),value));
  }
  if([...values.keys()].sort().at(-1)!==latest)throw Error("Snapshot latest mismatch");
  return {latest,date,years,values,body};
}
export function parseOfficial(html){
  const tables=[...html.matchAll(/<table\b[^>]*>[\s\S]*?<\/table>/gi)].map(m=>m[0]);
  const candidates=[];
  for(const table of tables){
    const label=clean(table);
    if(!/Consumer price index for Germany/i.test(label)||!/2020\s*=\s*100/.test(label)||!/Year,\s*month/i.test(label)||!/overall/i.test(label))continue;
    const map=new Map();let year="";
    for(const row of table.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)){
      const cells=[...row[1].matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)].map(x=>clean(x[1]));
      if(/^\d{4}$/.test(cells[0]??""))year=cells.shift();
      const month=months.findIndex(m=>cells[0]===m||cells[0]?.endsWith("("+m+")")||cells[0]?.replace(/\.$/,"")===m.slice(0,3)||m==="September"&&cells[0]==="Sept");
      if(month<0)continue;
      if(!year||!/^1?\d{2,3}\.\d$/.test(cells[1]??""))throw Error("Unrecognized official monthly row");
      const key=monthKey(year,month+1),value=Number(cells[1]);
      if(map.has(key)||value<50||value>500)throw Error("Invalid official value");
      map.set(key,value);
    }
    if(map.size)candidates.push(map);
  }
  if(candidates.length!==3)throw Error("Expected three matching national VPI index tables, 2020=100");
  const canonical=candidates[0];
  if(candidates.some(m=>m.size!==canonical.size||[...canonical].some(([k,v])=>m.get(k)!==v)))throw Error("Official tables disagree");
  const dates=[...clean(html).matchAll(/As at\s+([A-Za-z]+)\s+(\d{1,2}),\s*(\d{4})/g)].map(m=>monthKey(m[3],months.indexOf(m[1])+1)+"-"+m[2].padStart(2,"0"));
  if(!dates.length||new Set(dates).size!==1||!Number.isFinite(Date.parse(dates[0])))throw Error("Missing or inconsistent official publication date");
  return {values:canonical,asOf:dates[0]};
}
export function decide(src,official,today){
  const old=readSnapshot(src),target=previousMonth(today),latest=[...official.values.keys()].sort().at(-1);
  if(!official.values.has(old.latest)||official.values.get(old.latest)!==old.values.get(old.latest))throw Error("Latest stored CPI does not match official table; manual correction required: stored "+old.latest+"="+old.values.get(old.latest)+"; official="+String(official.values.get(old.latest))+"; latest="+latest+"; as of="+official.asOf+"; recent="+JSON.stringify([...official.values].sort(([a],[b])=>b.localeCompare(a)).slice(0,6)));
  const revisions=[...old.values].filter(([key,value])=>official.values.has(key)&&official.values.get(key)!==value).map(([key,value])=>({month:key,stored:value,official:official.values.get(key)}));
  if(latest>target||official.asOf>today)throw Error("Unexpected future official data");
  if(!official.values.has(target)||target<=old.latest)return {decision:"noop",old:old.latest,target,verified:old.values.get(old.latest),latest,asOf:official.asOf,revisions};
  const [year,month]=target.split("-"),arr=old.years[year]??[];
  if(previousMonth(target+"-01")!==old.latest||arr.length!==Number(month)-1||latest!==target)throw Error("Missing intermediate month; manual reconciliation required");
  if(official.asOf.slice(0,7)!==today.slice(0,7))throw Error("Publication date does not match current month");
  const value=official.values.get(target),previous=old.values.get(old.latest);
  const warnings=[...revisions.map(x=>"historical revision "+JSON.stringify(x))];
  if(Math.abs(value/previous-1)>.03)warnings.push("monthly movement exceeds 3%");
  old.years[year]=[...arr,value];
  const body="{\n"+Object.entries(old.years).map(([y,values])=>'  "'+y+'":['+values.map(n=>n.toFixed(1)).join(",")+']').join(",\n")+"\n}";
  const content=src.replace(old.body,body).replace('CPI_LATEST="'+old.latest+'"','CPI_LATEST="'+target+'"').replace('CPI_AS_OF="'+old.date+'"','CPI_AS_OF="'+official.asOf+'"');
  return {decision:warnings.length?"draft":"normal",old:old.latest,target,value,asOf:official.asOf,warnings,content};
}
async function main(){
  const dry=process.argv.includes("--dry-run"),today=new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Berlin",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
  const res=await fetch(SOURCE,{signal:AbortSignal.timeout(30000),redirect:"error",headers:{"User-Agent":"Vault CPI monthly public statistics reader"}});
  if(!res.ok)throw Error("Destatis HTTP "+res.status);
  const decision=decide(await readFile(FILE,"utf8"),parseOfficial(await res.text()),today);
  const {content,...meta}=decision;
  console.log(JSON.stringify(meta,null,2));
  if(!dry&&content){await writeFile(FILE,content);await writeFile(process.env.CPI_DECISION_FILE??"/tmp/vault-cpi-decision.json",JSON.stringify(meta));}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main().catch(e=>{console.error("CPI stopped:",e.message);process.exitCode=1;});
