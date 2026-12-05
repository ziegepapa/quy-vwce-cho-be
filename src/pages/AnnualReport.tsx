import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { getSettings, listTransactions, listQuoteSelectionStates } from "../lib/db";
import { isSecurityBuy, isValidAsOfDate } from "../lib/instrument";
import { useLocale } from "../lib/locale";
import { buildAnnualPortfolioReport, type AnnualPortfolioReport, type Close } from "./annualPortfolioReport";
import { loadPriceHistories } from "./portfolioPriceHistory";
import { CPI_SOURCE, CPI_AS_OF, CPI_LATEST, cpiIndex, purchasingPowerAt } from "../data/germanyCpi";
import "../styles/annual-report.css";

type ReportCopy = {metrics:[string,string][]; inflation:string;inflationNote:string;latest:string;latestNote:string;s0:string;s1:string;s2:string;s3:string;s4:string;s5:string;s6:string;s7:string;s8:string;s9:string;s10:string;s11:string;s12:string;s13:string;s14:string;s15:string;s16:string;s17:string;priceStartEmpty:string;priceStartMissing:string;priceEndEmpty:string;priceEndMissing:string};
let exportModule:ReturnType<typeof loadExporter>|undefined;
const loadExporter=()=>import(/* @vite-ignore */ import.meta.env.BASE_URL+"data/annual-report-export.js");
const exporter=()=>exportModule??=(loadExporter().catch((e:unknown)=>{exportModule=undefined;throw e;}));
async function loadReportCopy(locale:"de"|"vi"):Promise<ReportCopy>{
  void exporter().then(m=>m.prepareReportExport()).catch(()=>undefined);
  const res=await fetch(import.meta.env.BASE_URL+"data/annual-report-copy.json",{cache:"no-cache"});
  if(!res.ok)throw Error("report copy unavailable");
  const c=(await res.json())?.[locale];
  if(!c||!Array.isArray(c.metrics)||c.metrics.length!==13||!c.metrics.every((m:unknown)=>Array.isArray(m)&&m.length===2&&m.every(s=>typeof s==="string"))||!["inflation","inflationNote","latest","latestNote","s0","s1","s2","s3","s4","s5","s6","s7","s8","s9","s10","s11","s12","s13","s14","s15","s16","s17","priceStartEmpty","priceStartMissing","priceEndEmpty","priceEndMissing"].every(k=>typeof c[k]==="string"))throw Error("invalid report copy");
  return c;
}

export default function AnnualReport() {
  const {locale}=useLocale(),de=locale==="de";
  const [data,setData]=useState<{transactions:Awaited<ReturnType<typeof listTransactions>>; cash:boolean; closes:Close[]} | null>(null);
  const [copy,setCopy]=useState<ReportCopy|null>(null);
  const [failed,setFailed]=useState(false),[retry,setRetry]=useState(0),[selected,setSelected]=useState<number|null>(null);
  useEffect(()=>{
    let live=true; setFailed(false);setCopy(null);
    void Promise.all([getSettings(),listTransactions(),loadPriceHistories(),loadReportCopy(de?"de":"vi"),listQuoteSelectionStates()]).then(([settings,transactions,histories,c,quoteStates])=>{
      const closes:Close[]=[...histories].flatMap(([instrumentIsin,points])=>points.map(({date,price})=>({instrumentIsin,asOf:date,price})));
      for(const state of quoteStates){
        const manual=state.manual??(state.effective?.source==="manual"?state.effective:undefined);
        if(manual?.currency==="EUR"&&isValidAsOfDate(manual.asOf)&&Number.isFinite(manual.price)&&manual.price>0)
          closes.push({instrumentIsin:manual.instrumentIsin,asOf:manual.asOf,price:manual.price,source:"manual"});
      }
      if(live){setCopy(c);setData({transactions,cash:settings.trackInAppCash===true,closes});}
    }).catch(()=>{if(live)setFailed(true);});
    return()=>{live=false;};
  },[retry,de]);
  const today=new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Berlin",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date()), currentYear=Number(today.slice(0,4));
  const result=useMemo(()=>{
    if(!data)return null;
    const valid=data.transactions.filter(t=>!t.deletedAt&&isValidAsOfDate(t.date)&&t.date<=today);
    const first=valid.reduce((y,t)=>Math.min(y,Number(t.date.slice(0,4))),currentYear);
    const firstContribution=valid.filter(t=>data.cash?t.type==="cash_in":isSecurityBuy(t.type)).map(t=>t.date).sort()[0];
    const years=Array.from({length:currentYear-first+1},(_,i)=>currentYear-i);
    const build=(year:number,sinceInception=false)=>buildAnnualPortfolioReport({year,today,transactions:data.transactions,closes:data.closes,trackInAppCash:data.cash,sinceInception});
    const cpiEnd=new Date(Date.UTC(Number(CPI_LATEST.slice(0,4)),Number(CPI_LATEST.slice(5)),0)).toISOString().slice(0,10);
    const cpiReport=cpiEnd<today&&firstContribution&&firstContribution<=cpiEnd?buildAnnualPortfolioReport({year:Number(cpiEnd.slice(0,4)),today:cpiEnd,transactions:data.transactions,closes:data.closes,trackInAppCash:data.cash,sinceInception:true}):null;
    return {years,rows:years.map(year=>({year,report:build(year)})),total:build(currentYear,true),baseMonth:firstContribution?.slice(0,7)??"",cpiReport};
  },[data,today,currentYear]);
  const title=de?"Jahresbericht":"Báo cáo năm (Jahresbericht)";
  const money=(v:number|null|undefined)=>v==null?"—":new Intl.NumberFormat(de?"de-DE":"vi-VN",{style:"currency",currency:"EUR"}).format(v);
  const pct=(v:number|null|undefined)=>v==null?"—":new Intl.NumberFormat(de?"de-DE":"vi-VN",{style:"percent",maximumFractionDigits:2,signDisplay:"exceptZero"}).format(v/100);
  if(failed)return <section className="ar-page"><Link to="/">{de?"Zur Übersicht":"Về Tổng quan"}</Link><h1>{title}</h1><p role="alert">{de?"Bericht konnte nicht geladen werden.":"Không tải được báo cáo."}</p><button onClick={()=>setRetry(n=>n+1)}>{de?"Erneut versuchen":"Thử lại"}</button></section>;
  if(!result||!copy)return <section className="ar-page" role="status" aria-busy="true"><h1>{title}</h1><p>{de?"Bericht wird geladen":"Đang tải báo cáo"}</p></section>;
  const c=copy;
  const metric=(i:number,value:string):[string,string,string]=>[c.metrics[i][0],value,c.metrics[i][1]];
  const year=result.years.includes(selected??0)?selected!:currentYear,report=result.rows.find(x=>x.year===year)!.report,total=result.total;
  const valuationMonth=report.through.slice(0,7);
  const real=purchasingPowerAt(report.closing,result.baseMonth,valuationMonth);
  const latestReal=result.cpiReport&&valuationMonth>CPI_LATEST?purchasingPowerAt(result.cpiReport.closing,result.baseMonth,CPI_LATEST):null;
  const status=(q:AnnualPortfolioReport)=>q.status==="available"?(q.current?(c.s0):(c.s1)):q.status==="missing_prices"?(c.s2):q.status==="invalid_ledger"?(c.s3):q.status==="unsupported_cash"?(c.s4):(c.s5);
  const items:[string,string,string][]=[
    metric(0,money(report.opening)),
    metric(1,money(report.contributed)),
    metric(2,money(report.withdrawn)),
    metric(3,money(report.closing)),
    metric(4,money(report.gain)),
    metric(5,pct(report.twrPct)),
    metric(6,pct(report.xirrPct)),
    metric(7,pct(report.returnPct)),
    metric(8,money(report.fees)),
    metric(9,money(report.taxes)),
    [c.inflation,money(real),c.inflationNote.replace("{base}",result.baseMonth||"—").replace("{month}",valuationMonth)],
  ];
  const equation=(nominal:number|null,month:string)=>{const base=cpiIndex(result.baseMonth),end=cpiIndex(month);return nominal===null||base===undefined||end===undefined?"":` ${money(nominal)} × ${base.toFixed(1).replace(".",",")} / ${end.toFixed(1).replace(".",",")}.`;};
  if(real!==null)items[items.length-1][2]+=equation(report.closing,valuationMonth);
  if(real===null&&latestReal!==null)items.push([c.latest,money(latestReal),c.latestNote.replace("{date}",result.cpiReport!.through)+equation(result.cpiReport!.closing,CPI_LATEST)]);
  const totalItems:[string,string,string][]=[
    metric(10,pct(total.twrPct)),
    metric(11,pct(total.xirrPct)),
    metric(12,money(total.gain)),
  ];
  const priceStart=report.openingPriceDates.join(", ")||(report.opening===0?c.priceStartEmpty:c.priceStartMissing);
  const priceEnd=report.closingPriceDates.join(", ")||(report.closing===0?c.priceEndEmpty:c.priceEndMissing);
  const dates=`${c.s6}: ${priceStart} / ${priceEnd}`;
  const cpiLine=`Destatis · VPI/CPI Deutschland (2020=100) · ${CPI_LATEST} · ${CPI_AS_OF}`;
  async function download(pdf=true){
    const lines=[title+" "+year,report.from+" – "+report.through,status(report),dates,...items.map(x=>x.join(" | ")),c.s13,total.from+" – "+total.through+" · "+status(total),...totalItems.map(x=>x.join(" | ")),cpiLine,CPI_SOURCE,c.s12,"",c.s14,c.s7,...result!.rows.map(({year,report:q})=>[year,status(q),money(q.contributed),money(q.gain),pct(q.twrPct),pct(q.xirrPct)].join(" | "))];
    try { await (await exporter()).saveReport(lines,`vwce-annual-report-${year}`,pdf); } catch { window.alert(de?"Export fehlgeschlagen":"Không xuất được báo cáo"); }
  }
  const metrics=(rows:typeof items)=><dl className="ar-metrics">{rows.map(([label,value,note])=><div key={label}><dt>{label}</dt><dd>{value}</dd><p>{note}</p></div>)}</dl>;
  return <section className="ar-page" aria-label={title}>
    <Link to="/">{c.s8}</Link><header><h1>{title}</h1><p>{c.s9}</p></header>
    <div className="ar-controls"><label>{c.s10} <select value={year} onChange={e=>setSelected(Number(e.target.value))}>{result.years.map(y=><option key={y}>{y}</option>)}</select></label><div className="ar-export"><button aria-label={`${c.s11} PDF`} onClick={()=>void download()}>PDF</button><button aria-label="TXT" onClick={()=>void download(false)}>TXT</button></div></div>
    <section className="ar-card"><h2>{year} · {status(report)}</h2><p>{report.from} – {report.through}</p><p>{dates}</p>{metrics(items)}<p><a href={CPI_SOURCE} target="_blank" rel="noreferrer">{cpiLine}</a>. {c.s12}</p></section>
    <section className="ar-card"><h2>{c.s13}</h2><p>{total.from} – {total.through} · {status(total)}</p>{metrics(totalItems)}</section>
    <section className="ar-card"><h2>{c.s14}</h2><div className="ar-table" tabIndex={0}><table><thead><tr>{[c.s15,c.s16,c.s17,"TWR","XIRR p.a."].map(label=><th key={label}>{label}</th>)}</tr></thead><tbody>{result.rows.map(({year:y,report:q})=><tr key={y}><th scope="row"><button onClick={()=>setSelected(y)}>{y}</button><small>{status(q)}</small></th><td>{money(q.contributed)}</td><td>{money(q.gain)}</td><td>{pct(q.twrPct)}</td><td>{pct(q.xirrPct)}</td></tr>)}</tbody></table></div></section>
  </section>;
}
