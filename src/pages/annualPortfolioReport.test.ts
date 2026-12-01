import { describe, expect, it } from "vitest";
import { buildAnnualPortfolioReport } from "./annualPortfolioReport";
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
