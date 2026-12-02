import { expect,test } from "@playwright/test";
import { readFileSync } from "node:fs";
const history=JSON.parse(readFileSync(new URL("../public/data/price-history/IE00BK5BQT80.json",import.meta.url),"utf8"));
const first=history.points.find((q:{date:string})=>q.date==="2026-08-03");
const close=history.points.find((q:{date:string})=>q.date==="2026-10-30");
test.use({viewport:{width:390,height:844},serviceWorkers:"allow",acceptDownloads:true});
const normalize=(s:string)=>s.replace(/\s+/g," ").trim();
test("annual report: real PDF download with offline cached data and iOS share-file path",async({page,context,browserName},info)=>{
  expect(first).toBeTruthy();expect(close).toBeTruthy();
  await page.clock.setFixedTime(new Date("2026-10-31T12:00:00Z"));
  await page.addInitScript(()=>{
    localStorage.setItem("vwce-locale","vi");
    const global=window as typeof window & {__pdfDrawn:string[];__shared?:{name:string;type:string;size:number;signature:string};__sharePdf?:boolean};
    global.__pdfDrawn=[];
    const original=CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText=function(text,x,y,maxWidth){global.__pdfDrawn.push(text);return maxWidth===undefined?original.call(this,text,x,y):original.call(this,text,x,y,maxWidth);};
    Object.defineProperty(navigator,"canShare",{configurable:true,value:(data:ShareData)=>Boolean(global.__sharePdf&&data.files?.[0]?.type==="application/pdf")});
    Object.defineProperty(navigator,"share",{configurable:true,value:async(data:ShareData)=>{
      const f=data.files?.[0];if(!f)throw Error("Missing file");
      global.__shared={name:f.name,type:f.type,size:f.size,signature:await f.slice(0,8).text()};
    }});
  });
  await page.goto("./");
  await page.getByRole("button",{name:"Bắt đầu",exact:true}).click();
  await expect(page.locator(".ovb2")).toBeVisible();
  // Synthetic ledger only; public dated price observations supply both valuations.
  await page.evaluate(({date,price})=>new Promise<void>((resolve,reject)=>{
    const req=indexedDB.open("quy_vwce_cho_be");
    req.onerror=()=>reject(req.error);
    req.onsuccess=()=>{const db=req.result,tx=db.transaction("transactions","readwrite");tx.oncomplete=()=>{db.close();resolve();};tx.onabort=()=>reject(tx.error);
      tx.objectStore("transactions").put({id:"pdf-proof-buy",type:"buy_vwce",instrumentIsin:"IE00BK5BQT80",date,amount:price,quantity:1,unitPrice:price,fee:0,tax:0,notes:"Synthetic PDF fixture",source:"manual",createdAt:date+"T10:00:00Z",updatedAt:date+"T10:00:00Z"});
    };
  }),{date:first.date,price:first.price});
  await page.evaluate(()=>navigator.serviceWorker.ready.then(()=>true));
  await expect.poll(()=>page.evaluate(()=>Boolean(navigator.serviceWorker.controller))).toBe(true);
  await page.goto("./#/annual-report");
  const button=page.getByRole("button",{name:"Xuất báo cáo PDF"});
  await expect(button).toBeVisible();
  const metrics=await page.locator(".ar-metrics div").evaluateAll(rows=>rows.map(row=>({label:row.querySelector("dt")!.textContent!,value:row.querySelector("dd")!.textContent!})));
  expect(metrics.length).toBeGreaterThanOrEqual(14);
  const closeValue=metrics.find(x=>x.label==="Cuối kỳ (Endwert)")!.value;
  expect(normalize(closeValue)).toBe(normalize(new Intl.NumberFormat("vi-VN",{style:"currency",currency:"EUR"}).format(close.price)));
  expect(metrics.find(x=>x.label==="Sức mua thực (Inflationsbereinigt)")!.value).not.toBe("—");
  expect(metrics.find(x=>x.label.includes("Jahresrendite · TWR"))!.value).not.toBe("—");
  expect(metrics.find(x=>x.label.includes("XIRR · quy năm"))!.value).not.toBe("—");
  await expect.poll(()=>page.evaluate(async()=>{
    const names=await caches.keys();
    const publicCache=names.find(n=>n==="vault-annual-public-v1");
    const routeCache=names.find(n=>n==="vault-annual-route-v1");
    if(!publicCache||!routeCache)return false;
    const urls=(await (await caches.open(publicCache)).keys()).map(q=>q.url);
    const routes=(await (await caches.open(routeCache)).keys()).map(q=>q.url);
    return urls.some(x=>x.endsWith("/annual-report-export.js"))&&urls.some(x=>x.endsWith("/annual-report-copy.json"))&&urls.some(x=>x.endsWith("/IE00BK5BQT80.json"))&&routes.some(x=>x.includes("/AnnualReport-"));
  })).toBe(true);
  // Real offline reload (not just a page that happened to be open).
  await context.setOffline(true);
  await page.reload({waitUntil:"domcontentloaded"});
  await expect(button).toBeVisible();
  const offlineMetrics=await page.locator(".ar-metrics div").evaluateAll(rows=>rows.map(row=>({label:row.querySelector("dt")!.textContent!,value:row.querySelector("dd")!.textContent!})));
  expect(offlineMetrics).toEqual(metrics);
  await page.evaluate(()=>{(window as any).__pdfDrawn=[];});
  const download=page.waitForEvent("download");
  await button.click();
  const file=await download;
  expect(file.suggestedFilename()).toBe("vwce-annual-report-2026.pdf");
  const path=info.outputPath("annual-report-"+browserName+".pdf");await file.saveAs(path);
  const bytes=readFileSync(path);expect(bytes.subarray(0,8).toString()).toBe("%PDF-1.4");expect(bytes.includes(Buffer.from("%%EOF"))).toBe(true);
  expect(bytes.includes(Buffer.from("/Filter /DCTDecode"))).toBe(true);
  const text=normalize((await page.evaluate(()=>(window as any).__pdfDrawn as string[])).join(" "));
  for(const metric of metrics)expect(text).toContain(normalize(metric.label+" • "+metric.value));
  for(const value of await page.locator(".ar-table tbody td").allTextContents())expect(text).toContain(normalize(value));
  // Browser share API contract with the generated real File, no physical iPhone claim.
  await page.evaluate(()=>{(window as any).__sharePdf=true;});
  await button.click();
  await expect.poll(()=>page.evaluate(()=>(window as any).__shared)).toMatchObject({name:"vwce-annual-report-2026.pdf",type:"application/pdf",signature:"%PDF-1.4"});
  await context.setOffline(false);
});
