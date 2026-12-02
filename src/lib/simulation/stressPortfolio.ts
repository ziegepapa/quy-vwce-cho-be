import { MAX_YEARS, type ProjectOutput } from "./engine";
import { isValidAsOfDate } from "../instrument";
export type StressPortfolio = {date:string;base:number;down30:number;down40:number};
export function stressPortfolio(out: ProjectOutput,date:string): StressPortfolio | null {
  if (!Number.isFinite(out.terminal)||out.terminal<0) return null;
  const cash=out.sleeveEnds?.filter(s=>s.id==="cash").reduce((n,s)=>n+s.terminal,0)??0;
  if (!Number.isFinite(cash)||cash<0||cash>out.terminal+.01) return null;
  const equity=Math.max(0,out.terminal-cash); const money=(n:number)=>Math.round(n*100)/100;
  return {date,base:out.terminal,down30:money(cash+equity*.7),down40:money(cash+equity*.6)};
}

/** Only complete monthly periods before the date; no extra future contribution. */
export function monthsBeforeUse(today:string,target:string):number|null {
  if(!isValidAsOfDate(today)||!isValidAsOfDate(target)||target<today)return null;
  const [y,m,d]=today.split("-").map(Number),[ty,tm,td]=target.split("-").map(Number);
  const n=(ty-y)*12+tm-m-(td<d?1:0);return n>=0&&n<=MAX_YEARS*12?n:null;
}
