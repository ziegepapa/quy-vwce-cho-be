import {describe,it,expect} from "vitest";
import {CPI_LATEST,purchasingPowerAt} from "../data/germanyCpi";
import {stressPortfolio,monthsBeforeUse} from "../lib/simulation/stressPortfolio";
import {projectEnd} from "../lib/simulation/engine";
describe("actual inflation and crash stress",()=>{
it("uses official monthly index ratio, never extrapolates",()=>{expect(purchasingPowerAt(1000,"2026-08","2026-10")).toBeCloseTo(994.47,2);const next=new Date(CPI_LATEST+"-01T00:00:00Z");next.setUTCMonth(next.getUTCMonth()+1);expect(purchasingPowerAt(1000,"2026-08",next.toISOString().slice(0,7))).toBeNull();expect(purchasingPowerAt(null,"2026-08","2026-10")).toBeNull();});
it("shocks securities, not cash",()=>{expect(stressPortfolio({terminal:1000,contributed:0,interest:0,yearEnds:[],sleeveEnds:[{id:"cash",terminal:200},{id:"VWCE",terminal:500},{id:"VALL",terminal:300}]},"2042-06-01")).toEqual({date:"2042-06-01",base:1000,down30:760,down40:680});});
it("uses complete months before the configured date",()=>{expect(monthsBeforeUse("2026-12-02","2027-01-01")).toBe(0);expect(monthsBeforeUse("2026-12-02","2027-02-02")).toBe(2);expect(monthsBeforeUse("2026-12-02","2026-11-01")).toBeNull();const out=projectEnd({years:0,months:2,monthlyContribution:100,annualReturn:0,initialBalance:100,lumpSum:0,annualContributionGrowth:0,ter:0});expect(out.terminal).toBe(300);});
});

it("does not apply annual shock to cash or invent a return for invalid input",()=>{expect(stressPortfolio({terminal:100,contributed:0,interest:0,yearEnds:[],sleeveEnds:[{id:"cash",terminal:100}]},"2030")).toEqual({date:"2030",base:100,down30:100,down40:100});expect(monthsBeforeUse("2026-12-02","2067-01-02")).toBeNull();});
