// Server-side price operations only. No imports into the PWA.
import fs from "node:fs";
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";
import { dateStringInTz, hourInTz, isValidAsOfDate } from "./time.mjs";

export const TZ = "Europe/Berlin";
const ISINS = ["IE000VAHT5T0", "IE00BK5BQT80"];
const dateShift = (iso, days) => {
  const d = new Date(iso + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

// FWB calendar: weekend, Jan 1, Good Friday, Easter Monday, May 1,
// Dec 24/25/26/31. Source: Deutsche Boerse trading calendar (2026-2032).
// Other German public holidays are not necessarily exchange holidays.
function easter(year) {
  const a=year%19,b=Math.floor(year/100),c=year%100,d=Math.floor(b/4),e=b%4;
  const f=Math.floor((b+8)/25),g=Math.floor((b-f+1)/3);
  const h=(19*a+b-d-g+15)%30,i=Math.floor(c/4),k=c%4;
  const l=(32+2*e+2*i-h-k)%7,m=Math.floor((a+11*h+22*l)/451);
  const n=h+l-7*m+114;
  return new Date(Date.UTC(year,Math.floor(n/31)-1,n%31+1)).toISOString().slice(0,10);
}
export function isTradingDate(iso) {
  if (!isValidAsOfDate(iso)) return false;
  const d = new Date(iso + "T12:00:00Z"), weekday = d.getUTCDay();
  if (weekday === 0 || weekday === 6) return false;
  if (["01-01","05-01","12-24","12-25","12-26","12-31"].includes(iso.slice(5))) return false;
  const e = easter(d.getUTCFullYear());
  return iso !== dateShift(e,-2) && iso !== dateShift(e,1);
}
export function expectedSession(now) {
  let day = dateStringInTz(now,TZ);
  if (hourInTz(now,TZ) < 18) day = dateShift(day,-1);
  while (!isTradingDate(day)) day = dateShift(day,-1);
  return day;
}
export function requirePublicationWindow(now) {
  if (!Number.isFinite(now.getTime()) || hourInTz(now,TZ) < 18)
    throw new Error("EARLY_RUN: no price fetch/publication before 18:00 Europe/Berlin");
  return expectedSession(now);
}
export function quoteEconomics(doc) {
  if (doc?.schemaVersion !== 2 || !Array.isArray(doc.quotes) || doc.quotes.length !== ISINS.length)
    throw new Error("SOURCE_INVALID: expected exactly two live ETF quote rows");
  return ISINS.map(isin => {
    const rows = doc.quotes.filter(q => q.instrumentIsin === isin);
    const q = rows[0];
    if (rows.length !== 1 || q.currency !== "EUR" || q.venue !== "XETRA" ||
        typeof q.price !== "number" || !Number.isFinite(q.price) || q.price <= 0 ||
        !/^\d{4}-\d{2}-\d{2}$/.test(q.asOf) || !isTradingDate(q.asOf))
      throw new Error("SOURCE_INVALID: " + isin);
    return {isin, asOf:q.asOf, price:q.price};
  });
}
export function requireFresh(doc, expected) {
  const rows = quoteEconomics(doc);
  if (rows.some(q => q.asOf !== expected))
    throw new Error("MISSING_CLOSED_SESSION: expected "+expected+"; got "+rows.map(q=>q.isin+"="+q.asOf).join(", "));
  return rows;
}
export function economicDigest(doc) {
  return createHash("sha256").update(JSON.stringify(quoteEconomics(doc))).digest("hex");
}
export function publicationBranch(doc, expected, runId) {
  requireFresh(doc, expected);
  if (!/^\d+$/.test(String(runId))) throw new Error("invalid run ID");
  return "chore/price-"+expected+"-"+economicDigest(doc).slice(0,16)+"-"+runId;
}
export function publicationStatus(candidate, main, pages) {
  const wanted = economicDigest(candidate);
  if (economicDigest(main) !== wanted) return "UNPUBLISHED_MAIN";
  if (economicDigest(pages) !== wanted) return "UNPUBLISHED_PAGES";
  return "PUBLISHED";
}
const load = file => JSON.parse(fs.readFileSync(file,"utf8"));
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const [mode, ...args] = process.argv.slice(2);
    if (mode === "window") console.log(requirePublicationWindow(new Date(args[0] || Date.now())));
    else if (mode === "candidate") console.log(JSON.stringify(requireFresh(load(args[0]),args[1])));
    else if (mode === "digest") console.log(economicDigest(load(args[0])));
    else if (mode === "branch") console.log(publicationBranch(load(args[0]),args[1],args[2]));
    else if (mode === "status") {
      const status = publicationStatus(load(args[0]),load(args[1]),load(args[2]));
      console.log(status);
      if (status !== "PUBLISHED") process.exitCode = 1;
    } else throw new Error("unknown price-ops command");
  } catch (e) { console.error(e.message); process.exitCode = 1; }
}
