import { describe, expect, it } from "vitest";
import { buildAnnualPortfolioReport, solveXirr } from "./annualPortfolioReport";
import { VALL_ISIN, VWCE_ISIN, type Transaction } from "../lib/types";

const tx = (id: string, date: string, type: Transaction["type"], amount: number, extra: Partial<Transaction> = {}): Transaction =>
  ({ id, date, type, amount, notes: "", createdAt: date, updatedAt: date, ...extra });
const quote = (instrumentIsin: string, asOf: string, price: number) => ({ instrumentIsin, asOf, price });
const old = tx("a", "2026-11-02", "buy_vwce", 100, { quantity: 1 });
const closes = [quote(VWCE_ISIN, "2026-12-30", 100), quote(VWCE_ISIN, "2027-12-30", 108)];
const base = { year: 2027, today: "2028-01-05", transactions: [old], closes };

describe("annual portfolio report", () => {
  it("uses last recorded closes within the boundary window, not a future price", () => {
    const report = buildAnnualPortfolioReport({ ...base, closes: [...closes, quote(VWCE_ISIN, "2028-01-02", 300)] });
    expect(report).toMatchObject({ opening: 100, closing: 108, gain: 8, returnPct: 8, contributed: 0, current: false, status: "available", closingPriceDates: ["2027-12-30"] });
  });
  it("separates deposits from investment gain and handles both ETFs", () => {
    const report = buildAnnualPortfolioReport({ ...base, transactions: [old, tx("b", "2027-07-01", "buy_security", 100, { instrumentIsin: VALL_ISIN, quantity: 20 })], closes: [...closes, quote(VALL_ISIN, "2027-12-30", 5)] });
    expect(report).toMatchObject({ opening: 100, closing: 208, contributed: 100, gain: 8 });
    expect(report.returnPct).toBeCloseTo(5.33, 1);
  });
  it("never fills a missing historical valuation with a later or stale price", () => {
    const report = buildAnnualPortfolioReport({ ...base, closes: [closes[0], quote(VWCE_ISIN, "2028-01-02", 108)] });
    expect(report).toMatchObject({ status: "missing_prices", closing: null, gain: null, returnPct: null });
  });
  it("treats net sale proceeds as a withdrawal in securities-only mode", () => {
    const report = buildAnnualPortfolioReport({ ...base, transactions: [old, tx("b", "2027-07-01", "sell_vwce", 110, { quantity: 1, fee: 1, tax: 2 })] });
    expect(report).toMatchObject({ closing: 0, withdrawn: 107, gain: 7, fees: 1, taxes: 2 });
  });
  it("does not double count deposit and buy in cash-first mode", () => {
    const report = buildAnnualPortfolioReport({ ...base, trackInAppCash: true, transactions: [tx("d", "2026-11-01", "cash_in", 100), old, tx("e", "2027-07-01", "cash_in", 100), tx("f", "2027-07-02", "buy_vwce", 100, { quantity: 1 })] });
    expect(report).toMatchObject({ opening: 100, closing: 216, contributed: 100, gain: 16 });
  });
  it("marks a current partial year and does not annualize its return", () => {
    const report = buildAnnualPortfolioReport({ year: 2026, today: "2026-12-01", transactions: [old], closes: [quote(VWCE_ISIN, "2026-11-30", 105)] });
    expect(report).toMatchObject({ current: true, from: "2026-11-01", through: "2026-12-01", opening: 0, closing: 105, gain: 5, contributed: 100 });
    expect(report.returnPct).toBeCloseTo(5.17, 1);
  });
  it("does not silently exclude invalid transactions, include deleted rows, or count future trades", () => {
    const invalid = tx("bad", "2027-04-01", "sell_vwce", 100, { quantity: 2 });
    expect(buildAnnualPortfolioReport({ ...base, transactions: [old, invalid] }).status).toBe("invalid_ledger");
    expect(buildAnnualPortfolioReport({ ...base, transactions: [old, { ...invalid, deletedAt: "2027-05-01" }, tx("future", "2028-01-01", "buy_vwce", 100, { quantity: 1 })] }).gain).toBe(8);
  });
  it("does not invent a return for ambiguous cash adjustments or zero weighted capital", () => {
    expect(buildAnnualPortfolioReport({ ...base, transactions: [old, tx("adjust", "2027-07-01", "adjust", 100, { notes: "unknown flow" })] }).status).toBe("unsupported_cash");
    const report = buildAnnualPortfolioReport({ year: 2027, today: "2027-07-01", transactions: [tx("b", "2027-07-01", "buy_vwce", 100, { quantity: 1 })], closes: [quote(VWCE_ISIN, "2027-07-01", 100)] });
    expect(report.returnPct).toBeNull();
  });
});

describe("dated return metrics", () => {
  it("chains same-day valuations rather than counting a deposit as return", () => {
    const report=buildAnnualPortfolioReport({...base, transactions:[old,tx("b","2027-07-01","buy_vwce",110,{quantity:1})],closes:[...closes,quote(VWCE_ISIN,"2027-07-01",110)]});
    expect(report.twrPct).toBeCloseTo(8,8);
    expect(report.xirrPct).not.toBeNull();
    expect(report.gain).toBe(6);
  });
  it("leaves TWR unavailable without same-day marks while XIRR and Dietz remain", () => {
    const report=buildAnnualPortfolioReport({...base,transactions:[old,tx("b","2027-07-01","buy_vwce",100,{quantity:1})]});
    expect(report.twrPct).toBeNull(); expect(report.xirrPct).not.toBeNull(); expect(report.returnPct).not.toBeNull();
  });
  it("supports inception returns and rejects a close predating the last trade", () => {
    const all=buildAnnualPortfolioReport({...base,sinceInception:true,closes:[...closes,quote(VWCE_ISIN,"2026-11-02",100)]});
    expect(all.twrPct).toBeCloseTo(8,8); expect(all.contributed).toBe(100); expect(all.opening).toBe(0);
    const later=buildAnnualPortfolioReport({...base,transactions:[old,tx("late","2027-12-31","buy_vwce",100,{quantity:1})]});
    expect(later.status).toBe("missing_prices");
  });
  it("solves dated annualized IRR and refuses ambiguous roots", () => {
    expect(solveXirr([{date:"2026-01-01",amount:-100},{date:"2027-01-01",amount:110}])).toBeCloseTo(10,8);
    expect(solveXirr([{date:"2026-01-01",amount:-100},{date:"2027-01-01",amount:230},{date:"2028-01-01",amount:-132}])).toBeNull();
    expect(solveXirr([{date:"2026-01-01",amount:-100},{date:"2026-01-01",amount:110}])).toBeNull();
  });
});

it("does not mistake liquidation proceeds net of recorded tax and fees for total loss",()=>{
  const report=buildAnnualPortfolioReport({...base,transactions:[old,tx("sale","2027-07-01","sell_vwce",110,{quantity:1,fee:1,tax:2})],closes:[...closes,quote(VWCE_ISIN,"2027-07-01",110)]});
  expect(report.twrPct).toBeCloseTo(7,8);expect(report.gain).toBe(7);
});
it("keeps explicitly recorded charges even when securities-only external cash is ambiguous",()=>{
  const report=buildAnnualPortfolioReport({...base,transactions:[old,tx("tax","2027-07-01","tax",3),tx("fee","2027-07-02","fee",1)]});
  expect(report.status).toBe("unsupported_cash");expect(report.taxes).toBe(3);expect(report.fees).toBe(1);expect(report.gain).toBeNull();
});

describe("manual-only dated marks",()=>{
  const manual=(instrumentIsin:string,asOf:string,price:number)=>({...quote(instrumentIsin,asOf,price),source:"manual" as const});
  const ledger=[old,tx("vall","2026-11-02","buy_security",100,{instrumentIsin:VALL_ISIN,quantity:20})];
  it("values both ETFs without history and preserves missing exact-day TWR",()=>{
    const report=buildAnnualPortfolioReport({year:2026,today:"2026-12-05",transactions:ledger,closes:[manual(VWCE_ISIN,"2026-12-04",171.23),manual(VALL_ISIN,"2026-12-04",4.567)]});
    expect(report).toMatchObject({status:"available",opening:0,closing:262.57,closingPriceDates:["2026-12-04"],twrPct:null});
    expect(report.xirrPct).not.toBeNull();
  });
  it("prefers an eligible manual mark and falls back to history outside its date window",()=>{
    expect(buildAnnualPortfolioReport({...base,closes:[...closes,manual(VWCE_ISIN,"2027-12-29",125)]}).closing).toBe(125);
    expect(buildAnnualPortfolioReport({...base,closes:[...closes,manual(VWCE_ISIN,"2028-01-02",125)]}).closing).toBe(108);
    expect(buildAnnualPortfolioReport({...base,closes:[...closes,manual(VWCE_ISIN,"2027-12-20",125)]}).closing).toBe(108);
    expect(buildAnnualPortfolioReport({...base,closes:[manual(VWCE_ISIN,"2028-01-02",125)]}).status).toBe("missing_prices");
  });
  it("does not use a manual mark before a subsequent trade",()=>{
    expect(buildAnnualPortfolioReport({...base,transactions:[old,tx("late","2027-12-31","buy_vwce",100,{quantity:1})],closes:[...closes,manual(VWCE_ISIN,"2027-12-30",125)]}).status).toBe("missing_prices");
  });
});
