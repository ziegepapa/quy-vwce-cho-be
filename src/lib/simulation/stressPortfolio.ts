import type { ProjectOutput } from "./engine";
export type StressPortfolio = {date:string;base:number;down30:number;down40:number};
export function stressPortfolio(out: ProjectOutput,date:string): StressPortfolio | null {
  if (!Number.isFinite(out.terminal)||out.terminal<0) return null;
  const cash=out.sleeveEnds?.filter(s=>s.id==="cash").reduce((n,s)=>n+s.terminal,0)??0;
  if (!Number.isFinite(cash)||cash<0||cash>out.terminal+.01) return null;
  const equity=Math.max(0,out.terminal-cash); const money=(n:number)=>Math.round(n*100)/100;
  return {date,base:out.terminal,down30:money(cash+equity*.7),down40:money(cash+equity*.6)};
}
