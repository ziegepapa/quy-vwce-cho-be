import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { getSettings, listTransactions } from "../lib/db";
import { isSecurityBuy, isValidAsOfDate } from "../lib/instrument";
import { useLocale } from "../lib/locale";
import { buildAnnualPortfolioReport, type AnnualPortfolioReport } from "./annualPortfolioReport";
import { loadPriceHistories } from "./portfolioPriceHistory";
import { CPI_SOURCE, CPI_AS_OF, CPI_LATEST, purchasingPowerAt } from "../data/germanyCpi";
import "../styles/annual-report.css";

export default function AnnualReport() {
  const {locale}=useLocale(),de=locale==="de";
  const [data,setData]=useState<{transactions:Awaited<ReturnType<typeof listTransactions>>; cash:boolean; closes:{instrumentIsin:string;asOf:string;price:number}[]} | null>(null);
  const [failed,setFailed]=useState(false),[retry,setRetry]=useState(0),[selected,setSelected]=useState<number|null>(null);
  useEffect(()=>{
    let live=true; setFailed(false);
    void Promise.all([getSettings(),listTransactions(),loadPriceHistories()]).then(([settings,transactions,histories])=>{
      if(live)setData({transactions,cash:settings.trackInAppCash===true,closes:[...histories].flatMap(([instrumentIsin,points])=>points.map(({date,price})=>({instrumentIsin,asOf:date,price})))});
    }).catch(()=>{if(live)setFailed(true);});
    return()=>{live=false;};
  },[retry]);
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
  if(!result)return <section className="ar-page" role="status" aria-busy="true"><h1>{title}</h1><p>{de?"Bericht wird geladen":"Đang tải báo cáo"}</p></section>;
  const year=result.years.includes(selected??0)?selected!:currentYear,report=result.rows.find(x=>x.year===year)!.report,total=result.total;
  const valuationMonth=report.through.slice(0,7);
  const real=purchasingPowerAt(report.closing,result.baseMonth,valuationMonth);
  const latestReal=result.cpiReport&&valuationMonth>CPI_LATEST?purchasingPowerAt(result.cpiReport.closing,result.baseMonth,CPI_LATEST):null;
  const status=(q:AnnualPortfolioReport)=>q.status==="available"?(q.current?(de?"Vorläufig":"Tạm tính"):(de?"Historisch berechnet":"Tính từ dữ liệu lịch sử")):q.status==="missing_prices"?(de?"Historische Kurse fehlen":"Thiếu giá lịch sử"):q.status==="invalid_ledger"?(de?"Buchungen prüfen":"Cần kiểm tra giao dịch"):q.status==="unsupported_cash"?(de?"Geldflüsse nicht eindeutig":"Dòng tiền chưa rõ"):(de?"Keine Buchungen":"Chưa có giao dịch");
  const items:[string,string,string][]=[
    [de?"Anfangswert":"Đầu kỳ (Anfangswert)",money(report.opening),de?"Depotwert zu Beginn.":"Giá trị quỹ lúc bắt đầu kỳ."],
    [de?"Einzahlungen":"Tiền góp (Einzahlungen)",money(report.contributed),de?"Zuflüsse in diesem Zeitraum.":"Số tiền bạn bỏ thêm trong kỳ."],
    [de?"Entnahmen":"Tiền rút (Entnahmen)",money(report.withdrawn),de?"Abflüsse in diesem Zeitraum.":"Số tiền đã rút khỏi quỹ."],
    [de?"Endwert":"Cuối kỳ (Endwert)",money(report.closing),de?"Wert am Ende des Berichtszeitraums.":"Giá trị quỹ cuối kỳ."],
    [de?"Gewinn / Verlust":"Lãi / lỗ (Gewinn / Verlust)",money(report.gain),de?"Endwert minus Anfangswert und Nettozuflüsse.":"Tăng giảm thật sau khi loại tiền góp/rút."],
    [de?"Zeitraumrendite · TWR":"Hiệu suất kỳ (Jahresrendite · TWR)",pct(report.twrPct),de?"Verkettete Rendite mit Tagesendkursen an Geldflusstagen; ohne Kurse keine TWR.":"Loại ảnh hưởng dòng tiền, ghép lợi suất bằng giá đóng cửa ngày góp/rút (quy ước cuối ngày); thiếu giá thì không tính."],
    [de?"XIRR · annualisiert":"Hiệu suất cá nhân (XIRR · quy năm)",pct(report.xirrPct),de?"Geldgewichtete Rendite ACT/365; kein Ergebnis bei nicht eindeutiger Lösung.":"Tính theo số tiền và ngày góp/rút thật, quy năm; kỳ ngắn có thể dao động mạnh."],
    [de?"Modified Dietz · ca.":"Hiệu suất gần đúng (Modified Dietz)",pct(report.returnPct),de?"Näherung mit zeitgewichteten Geldflüssen, nicht annualisiert.":"Ước tính theo thời gian vốn tham gia; không quy năm."],
    [de?"Erfasste Gebühren":"Phí đã ghi (Gebühren)",money(report.fees),de?"Nur gebuchte Kosten.":"Chỉ các khoản phí đã nhập."],
    [de?"Erfasste Steuern":"Thuế đã ghi (Steuern)",money(report.taxes),de?"Nur erfasste Steuern, keine Steuerberechnung.":"Chỉ khoản thuế đã nhập, không tính thuế Đức."],
    [de?"Inflationsbereinigt":"Sức mua thực (Inflationsbereinigt)",money(real),de?`Kaufkraft in EUR von ${result.baseMonth||"—"}; VPI ${valuationMonth} nötig.`:`Quy về sức mua tháng bắt đầu ${result.baseMonth||"—"}; cần CPI tháng ${valuationMonth}.`],
  ];
  if(real===null&&latestReal!==null)items.push([de?"Letzte verfügbare Kaufkraft":"Sức mua tại mốc CPI gần nhất",money(latestReal),de?`Nur Depotwert zum ${result.cpiReport!.through}, nicht der heutige Wert.`:`Dùng giá trị quỹ tại ${result.cpiReport!.through}, không phải giá trị hôm nay.`]);
  const totalItems:[string,string,string][]=[
    [de?"Gesamtrendite · TWR":"Từ khi bắt đầu (Gesamtrendite · TWR)",pct(total.twrPct),de?"Kumuliert, nicht annualisiert.":"Tăng trưởng tích lũy, không quy năm."],
    [de?"Gesamtrendite · XIRR p.a.":"Từ khi bắt đầu (XIRR · quy năm)",pct(total.xirrPct),de?"Persönliche geldgewichtete Jahresrendite.":"Lợi suất cá nhân bình quân theo dòng tiền."],
    [de?"Gesamter Gewinn / Verlust":"Tổng lãi / lỗ",money(total.gain),de?"Wertänderung seit Beginn ohne Nettozuflüsse.":"Toàn bộ lãi/lỗ từ khi bắt đầu, loại tiền góp/rút."],
  ];
  const dates=`${de?"Kurse Anfang / Ende":"Ngày giá đầu / cuối"}: ${report.openingPriceDates.join(", ")||"—"} / ${report.closingPriceDates.join(", ")||"—"}`;
  const cpiLine=`Destatis · VPI/CPI Deutschland (2020=100) · ${CPI_LATEST} · ${CPI_AS_OF}`;
  function download(){
    const lines=[title+" "+year,report.from+" – "+report.through,status(report),dates,...items.map(x=>x.join(" | ")),...totalItems.map(x=>x.join(" | ")),cpiLine,CPI_SOURCE,"",de?"Jahr | Einzahlungen | Gewinn | TWR | XIRR p.a.":"Năm | Góp | Lãi/lỗ | TWR | XIRR/năm",...result!.rows.map(({year,report:q})=>[year,status(q),money(q.contributed),money(q.gain),pct(q.twrPct),pct(q.xirrPct)].join(" | "))];
    const url=URL.createObjectURL(new Blob([lines.join("\n")+"\n"],{type:"text/plain;charset=utf-8"}));
    const a=document.createElement("a");a.href=url;a.download=`vwce-annual-report-${year}.txt`;a.click();URL.revokeObjectURL(url);
  }
  const metrics=(rows:typeof items)=><dl className="ar-metrics">{rows.map(([label,value,note])=><div key={label}><dt>{label}</dt><dd>{value}</dd><p>{note}</p></div>)}</dl>;
  return <section className="ar-page" aria-label={title}>
    <Link to="/">{de?"‹ Übersicht":"‹ Tổng quan"}</Link><header><h1>{title}</h1><p>{de?"Reale Buchungen und historische EUR-Schlusskurse. Keine Prognose.":"Giao dịch thật và giá đóng cửa EUR. Không phải dự báo."}</p></header>
    <div className="ar-controls"><label>{de?"Jahr":"Năm"} <select value={year} onChange={e=>setSelected(Number(e.target.value))}>{result.years.map(y=><option key={y}>{y}</option>)}</select></label><button onClick={download}>{de?"Bericht exportieren":"Xuất báo cáo"}</button></div>
    <section className="ar-card"><h2>{year} · {status(report)}</h2><p>{report.from} – {report.through}</p><p>{dates}</p>{metrics(items)}<p><a href={CPI_SOURCE} target="_blank" rel="noreferrer">{cpiLine}</a>. {de?"Fehlende Monatswerte bleiben offen; keine geschätzte Inflation.":"Thiếu CPI tháng thì để trống, không giả định lạm phát."}</p></section>
    <section className="ar-card"><h2>{de?"Seit Beginn":"Từ khi bắt đầu (Gesamtrendite)"}</h2><p>{total.from} – {total.through} · {status(total)}</p>{metrics(totalItems)}</section>
    <section className="ar-card"><h2>{de?"Jahresvergleich":"So sánh từng năm (Jahresvergleich)"}</h2><div className="ar-table" tabIndex={0}><table><thead><tr>{[de?"Jahr":"Năm",de?"Einzahlungen":"Góp",de?"Gewinn":"Lãi/lỗ","TWR","XIRR p.a."].map(label=><th key={label}>{label}</th>)}</tr></thead><tbody>{result.rows.map(({year:y,report:q})=><tr key={y}><th scope="row"><button onClick={()=>setSelected(y)}>{y}</button><small>{status(q)}</small></th><td>{money(q.contributed)}</td><td>{money(q.gain)}</td><td>{pct(q.twrPct)}</td><td>{pct(q.xirrPct)}</td></tr>)}</tbody></table></div></section>
  </section>;
}
