import { expect,test } from "@playwright/test";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
// Manual-only: the public price-history file was withdrawn, so the two
// valuation points this synthetic test needs live here as fixture constants
// (same dates and prices the test used before: VWCE 164.36 on 2026-08-03
// and 168.90 on 2026-10-30).
const first={date:"2026-08-03",price:164.36};
const close={date:"2026-10-30",price:168.9};
test.use({viewport:{width:390,height:844},serviceWorkers:"allow",acceptDownloads:true});
const normalize=(s:string)=>s.replace(/\s+/g," ").trim();
test("annual report: real PDF download with offline cached data and iOS share-file path",async({page,context,browserName},info)=>{
  expect(first).toBeTruthy();expect(close).toBeTruthy();
  await page.clock.setFixedTime(new Date("2026-10-31T12:00:00Z"));
  await page.addInitScript(()=>{
    localStorage.setItem("vwce-locale","vi");
    const global=window as typeof window & {__pdfDrawn:string[];__shared?:{name:string;type:string;size:number;signature:string;content?:string};__sharePdf?:boolean};
    global.__pdfDrawn=[];

    Object.defineProperty(navigator,"canShare",{configurable:true,value:(data:ShareData)=>Boolean(global.__sharePdf&&data.files?.[0])});
    Object.defineProperty(navigator,"share",{configurable:true,value:async(data:ShareData)=>{
      const f=data.files?.[0];if(!f)throw Error("Missing file");
      global.__shared={name:f.name,type:f.type,size:f.size,signature:await f.slice(0,8).text(),content:f.type==="text/plain"?await f.text():undefined};
    }});
  });
  // Serve the fixture points through the local preview server (vite preview
  // serves dist/) so the service worker caches them like the old public file.
  // page.route cannot reach fetches the service worker handles, so the file
  // must exist on disk where the server can serve it.
  const fixturePath=new URL("../dist/data/price-history/IE00BK5BQT80.json",import.meta.url);
  mkdirSync(new URL("../dist/data/price-history/",import.meta.url),{recursive:true});
  writeFileSync(fixturePath,JSON.stringify({schemaVersion:1,isin:"IE00BK5BQT80",currency:"EUR",points:[first,close]}));
  await page.goto("./");
  await page.getByRole("button",{name:"Bắt đầu",exact:true}).click();
  await expect(page.locator(".ovb2")).toBeVisible();
  // Synthetic ledger only; fixture points supply both valuations.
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
    // The fixture is served by the local preview server, so the service
    // worker caches it like the old public file did.
    return urls.some(x=>x.endsWith("/annual-report-font.ttf"))&&urls.some(x=>x.endsWith("/annual-report-export.js"))&&urls.some(x=>x.endsWith("/annual-report-copy.json"))&&urls.some(x=>x.endsWith("/IE00BK5BQT80.json"))&&routes.some(x=>x.includes("/AnnualReport-"));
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
  await page.screenshot({path:info.outputPath("annual-report-"+browserName+".png"),fullPage:true});
  const path=info.outputPath("annual-report-"+browserName+".pdf");await file.saveAs(path);
  const bytes=readFileSync(path);expect(bytes.subarray(0,8).toString()).toBe("%PDF-1.4");expect(bytes.includes(Buffer.from("%%EOF"))).toBe(true);
  expect(bytes.includes(Buffer.from("/Subtype /CIDFontType2"))).toBe(true);
  expect(bytes.includes(Buffer.from("/ToUnicode"))).toBe(true);
  expect(bytes.includes(Buffer.from("/Filter /DCTDecode"))).toBe(false);
  const pdfjs=await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task=pdfjs.getDocument({data:new Uint8Array(bytes),useSystemFonts:false});
  const doc=await task.promise;let extracted="";
  try{expect(doc.numPages).toBe(1);const p=await doc.getPage(1);const content=await p.getTextContent();extracted=normalize(content.items.map(item=>"str" in item?item.str:"").join(" "));}
  finally{await task.destroy();}
  for(const metric of metrics){expect(extracted).toContain(normalize(metric.label));expect(extracted).toContain(normalize(metric.value));}
  for(const value of await page.locator(".ar-table tbody td").allTextContents())expect(extracted).toContain(normalize(value));
  expect(extracted).toContain("So sánh từng năm (Jahresvergleich)");
  const txtDownload=page.waitForEvent("download");
  await page.getByRole("button",{name:"TXT",exact:true}).click();
  const txt=await txtDownload;expect(txt.suggestedFilename()).toBe("vwce-annual-report-2026.txt");
  const txtPath=info.outputPath("annual-report-"+browserName+".txt");await txt.saveAs(txtPath);
  const txtText=normalize(readFileSync(txtPath,"utf8"));
  for(const metric of metrics){expect(txtText).toContain(normalize(metric.label));expect(txtText).toContain(normalize(metric.value));}
  // Browser share API contract with the generated real File, no physical iPhone claim.
  await page.evaluate(()=>{(window as any).__sharePdf=true;});
  await button.click();
  await expect.poll(()=>page.evaluate(()=>(window as any).__shared)).toMatchObject({name:"vwce-annual-report-2026.pdf",type:"application/pdf",signature:"%PDF-1.4"});
  await page.getByRole("button",{name:"TXT",exact:true}).click();
  await expect.poll(()=>page.evaluate(()=>(window as any).__shared)).toMatchObject({name:"vwce-annual-report-2026.txt",type:"text/plain"});
  const shared=await page.evaluate(()=>(window as any).__shared.content as string);for(const metric of metrics)expect(normalize(shared)).toContain(normalize(metric.label));
  await context.setOffline(false);
  rmSync(fixturePath,{force:true});
});
