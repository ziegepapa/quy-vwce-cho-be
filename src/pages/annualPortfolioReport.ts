import { applyTransaction, emptyPortfolio, getPosition, type PortfolioState } from "../lib/calc";
import { calendarDaysBetween, isSecurityBuy, isSecuritySell, isValidAsOfDate, normalizeIsin, resolveInstrumentIsin } from "../lib/instrument";
import { classifyTransactionAgainstHoldings, compareTransactionReplayOrder } from "../lib/transactionValidation";
import type { Quote, Transaction } from "../lib/types";

export type Close = Pick<Quote, "instrumentIsin" | "asOf" | "price"> & { source?: Quote["source"] };
type Valuation = { value: number | null; dates: string[] };
export type AnnualPortfolioReport = {
  from: string; through: string; current: boolean;
  status: "available" | "missing_prices" | "invalid_ledger" | "unsupported_cash" | "empty";
  opening: number | null; closing: number | null;
  contributed: number | null; withdrawn: number | null;
  gain: number | null; returnPct: number | null;
  fees: number | null; taxes: number | null;
  twrPct?: number | null; xirrPct?: number | null;
  openingPriceDates: string[]; closingPriceDates: string[];
};

// Close data are dated EUR observations, not live/intraday or hypothetical prices.
// A four-calendar-day window covers typical weekend/year-end holiday gaps;
// actual observation dates remain visible. Missing/stale quotes fail closed.
const MAX_CLOSE_AGE_DAYS = 4;
const previousDay = (day: string) => {
  const d = new Date(day + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
};
const money = (value: number) => Math.round(value * 100) / 100;

/** Read-only, calendar-period performance. Modified Dietz is an approximation,
 * not TWR/XIRR or an annualized forecast. Security-only mode treats purchases
 * as deposits and net sale proceeds as withdrawals; cash mode counts only
 * external cash_in/cash_out. Unclassified cash adjustments fail closed.
 */
export function buildAnnualPortfolioReport(input: {
  year: number; today: string; transactions: readonly Transaction[];
  closes: readonly Close[]; trackInAppCash?: boolean | null; sinceInception?: boolean;
}): AnnualPortfolioReport {
  const current = input.year === Number(input.today.slice(0, 4));
  const through = current ? input.today : `${input.year}-12-31`;
  const firstYear = input.transactions.filter(t => !t.deletedAt && isValidAsOfDate(t.date) && t.date <= through).reduce((min,t) => Math.min(min, Number(t.date.slice(0,4))), input.year);
  const prior = `${(input.sinceInception ? firstYear : input.year) - 1}-12-31`;
  const report: AnnualPortfolioReport = {
    from: prior, through, current, status: "empty", opening: null, closing: null,
    contributed: null, withdrawn: null, gain: null, returnPct: null, fees: null, taxes: null,
    openingPriceDates: [], closingPriceDates: [],
  };
  if (!isValidAsOfDate(input.today) || !isValidAsOfDate(through) || through > input.today) return report;
  const live = input.transactions.filter(t => !t.deletedAt);
  if (live.some(t => !isValidAsOfDate(t.date))) return { ...report, status: "invalid_ledger" };
  const rows = live.filter(t => t.date <= through).slice().sort(compareTransactionReplayOrder);
  if (!rows.length) return report;
  const cash = input.trackInAppCash === true;
  const flows: { date: string; amount: number }[] = [];
  const boundaries = new Map<string,{ before: PortfolioState; after: PortfolioState; flow: number; inFlow: number; outFlow: number }>();
  let opening = emptyPortfolio(), state = emptyPortfolio(), unsupportedCash = false;
  for (const tx of rows) {
    const isin = resolveInstrumentIsin(tx);
    const checked = classifyTransactionAgainstHoldings(tx, isin ? getPosition(state, isin).qty : undefined);
    if (checked.status !== "accepted") return { ...report, status: "invalid_ledger" };
    const t = checked.normalized;
    if (t.type === "adjust" || (!cash && ["tax", "fee", "safe_interest"].includes(t.type))) {
      unsupportedCash = true;
    }
    const before = state;
    state = applyTransaction(state, t);
    if (t.date <= prior) { opening = state; continue; }
    let flow = 0;
    if (cash) {
      if (t.type === "cash_in") flow = t.amount;
      if (t.type === "cash_out") flow = -t.amount;
    } else {
      if (isSecurityBuy(t.type)) flow = t.amount;
      if (isSecuritySell(t.type)) flow = -(t.amount - (t.fee ?? 0) - (t.tax ?? 0));
    }
    if (flow) flows.push({ date: t.date, amount: flow });
    const day = boundaries.get(t.date) ?? { before, after: state, flow: 0, inFlow: 0, outFlow: 0 };
    day.after = state; day.flow += flow; day.inFlow += Math.max(0, flow); day.outFlow += Math.max(0, -flow); boundaries.set(t.date, day);
    if (cash && state.cashBalance < -0.005) unsupportedCash = true;
  }
  if (unsupportedCash || (cash && (opening.cashBalance < -0.005 || state.cashBalance < -0.005))) return { ...report, status: "unsupported_cash", fees: money(state.totalFees-opening.totalFees), taxes: money(state.totalTax-opening.totalTax) };
  const closes = input.closes.filter(q => isValidAsOfDate(q.asOf) && Number.isFinite(q.price) && q.price > 0);
  function valueAt(portfolio: PortfolioState, cutoff: string, exact = false): Valuation {
    let value = cash ? portfolio.cashBalance : 0;
    const dates = new Set<string>();
    for (const [isin, position] of Object.entries(portfolio.positions)) {
      if (position.qty <= 0) continue;
      // Manual mark wins only when admissible at this particular boundary.
      // No future/stale marks, or marks preceding a subsequent trade.
      // Exact-day TWR boundaries remain exact; missing data is not invented.
      const latest = closes.filter(q => normalizeIsin(q.instrumentIsin) === isin && q.asOf <= cutoff
        && calendarDaysBetween(q.asOf, cutoff) <= (exact ? 0 : MAX_CLOSE_AGE_DAYS)
        && !rows.some(t => t.date > q.asOf && t.date <= cutoff && resolveInstrumentIsin(t) === isin && (isSecurityBuy(t.type) || isSecuritySell(t.type))))
        .sort((a, b) => Number(b.source === "manual") - Number(a.source === "manual") || b.asOf.localeCompare(a.asOf))[0];
      if (!latest) return { value: null, dates: [] };
      dates.add(latest.asOf);
      value += position.qty * latest.price;
    }
    return { value, dates: [...dates].sort() };
  }
  const start = valueAt(opening, prior);
  const end = valueAt(state, through);
  if (start.value === 0 && flows.length && !rows.some(t => t.date <= prior)) {
    // First investment year: report the invested period, not an extrapolation
    // over the months before the first contribution.
    report.from = previousDay(flows[0].date);
  }
  const contributed = flows.reduce((sum, f) => sum + Math.max(f.amount, 0), 0);
  const withdrawn = flows.reduce((sum, f) => sum + Math.max(-f.amount, 0), 0);
  Object.assign(report, {
    opening: start.value === null ? null : money(start.value),
    closing: end.value === null ? null : money(end.value),
    openingPriceDates: start.dates, closingPriceDates: end.dates,
    contributed: money(contributed), withdrawn: money(withdrawn),
    fees: money(state.totalFees - opening.totalFees), taxes: money(state.totalTax - opening.totalTax),
  });
  if (start.value === null || end.value === null) return { ...report, status: "missing_prices" };
  const gain = end.value - start.value - contributed + withdrawn;
  const days = calendarDaysBetween(report.from, through);
  const weightedCapital = start.value + flows.reduce((sum, f) =>
    sum + f.amount * (days > 0 ? calendarDaysBetween(f.date, through) / days : 0), 0);
  const flowBoundaries = [...boundaries].filter(([, day]) => day.inFlow || day.outFlow);
  let factor = 1, lastValue = start.value, twrValid = true;
  for (const [date, day] of flowBoundaries) {
    // Same-day closing marks around external flows. No stale fill at flow boundaries.
    const before = valueAt(day.before, date, true).value;
    const after = valueAt(day.after, date, true).value;
    if (before === null || after === null || (day.inFlow && day.outFlow)) { twrValid = false; break; }
    if (day.flow < 0) {
      // End-of-day withdrawal: include proceeds in pre-withdrawal wealth, even on full liquidation.
      if (lastValue <= 0 || after < 0) { twrValid = false; break; }
      factor *= (after-day.flow)/lastValue;
    } else {
      if (lastValue > 0) factor *= before / lastValue;
      else if (before > 0.005) { twrValid = false; break; }
      const funded=before+day.flow;
      if (funded<=0.005 || after<0) { twrValid=false; break; }
      factor *= after/funded;
    }
    lastValue = after;
  }
  if (lastValue > 0) factor *= end.value / lastValue;
  else if (end.value > 0.005) twrValid = false;
  const twrPct = twrValid && (start.value > 0 || contributed > 0) && Number.isFinite(factor) && factor >= 0 ? (factor-1)*100 : null;
  const xirrPct = solveXirr([{date: report.from, amount: -start.value}, ...flows.map(f => ({date: f.date, amount: -f.amount})), {date: through, amount: end.value}]);
  // A non-positive denominator cannot give a meaningful Dietz return.
  return { ...report, status: "available", gain: money(gain), twrPct, xirrPct,
    returnPct: days > 0 && weightedCapital > 0.005 && Number.isFinite(gain / weightedCapital)
      ? 100 * gain / weightedCapital : null };
}

/** Presentation is loaded with the report engine, not the offline overview. */
export function presentAnnualPortfolioReport(report: AnnualPortfolioReport, locale: "vi" | "de") {
  const de = locale === "de";
  const reportMoney = (value: number | null) => value === null ? "—" : new Intl.NumberFormat(de ? "de-DE" : "vi-VN", { style: "currency", currency: "EUR" }).format(value);
  const reportRows: [string, string][] = report ? [
    [de ? "Anfangswert" : "Tài sản đầu kỳ", reportMoney(report.opening)],
    [de ? "Einzahlungen" : "Tiền góp", reportMoney(report.contributed)],
    [de ? "Entnahmen" : "Tiền rút", reportMoney(report.withdrawn)],
    [de ? "Endwert" : "Tài sản cuối kỳ", reportMoney(report.closing)],
    [de ? "Gewinn / Verlust" : "Lãi / lỗ", reportMoney(report.gain)],
    [de ? "Zeitraumrendite (ca.)" : "Hiệu suất kỳ (xấp xỉ)", report.returnPct === null ? "—" : new Intl.NumberFormat(de ? "de-DE" : "vi-VN", { style: "percent", maximumFractionDigits: 2, signDisplay: "exceptZero" }).format(report.returnPct / 100)],
    [de ? "Erfasste Gebühren" : "Phí đã ghi", reportMoney(report.fees)],
    [de ? "Erfasste Steuern" : "Thuế đã ghi", reportMoney(report.taxes)],
  ] : [];
  const reportStatus = !report ? "" : report.status === "missing_prices" ? (de ? "Historische Kurse fehlen oder sind zu alt." : "Thiếu giá lịch sử hoặc giá quá cũ.") : report.status === "invalid_ledger" ? (de ? "Buchungen müssen geprüft werden." : "Cần kiểm tra giao dịch.") : report.status === "unsupported_cash" ? (de ? "Geldflüsse nicht eindeutig zuordenbar." : "Chưa xác định được dòng tiền.") : report.status === "empty" ? (de ? "Noch keine Buchungen." : "Chưa có giao dịch.") : (de ? "Modified Dietz · nicht annualisiert · erfasste Kosten enthalten." : "Modified Dietz · không quy đổi năm · đã tính chi phí ghi nhận.");
  const reportPeriod = report ? `${report.current ? (de ? "Laufendes Jahr · vorläufig" : "Năm hiện tại · tạm tính") : (de ? "Historisch berechnet" : "Tính lại từ dữ liệu lịch sử")} · ${report.from} – ${report.through}` : "";
  const reportDates = report ? `${de ? "Kursdaten Anfang / Ende" : "Ngày giá đầu / cuối"}: ${report.openingPriceDates.join(", ") || "—"} / ${report.closingPriceDates.join(", ") || "—"}` : "";
  return { reportRows, reportStatus, reportPeriod, reportDates };
}
export type AnnualReportPresentation = ReturnType<typeof presentAnnualPortfolioReport>;

/** ACT/365, annualized. Non-conventional cash flows can have multiple IRRs: return null rather than choose a root. */
export function solveXirr(flows: readonly {date:string;amount:number}[]): number | null {
  const grouped = new Map<string,number>();
  for (const f of flows) { if (!isValidAsOfDate(f.date) || !Number.isFinite(f.amount)) return null; grouped.set(f.date,(grouped.get(f.date)??0)+f.amount); }
  const series = [...grouped].filter(([,v])=>Math.abs(v)>1e-8).sort(([a],[b])=>a.localeCompare(b));
  if (series.length<2 || series[0][1]>=0 || series.at(-1)![1]<=0 || series.slice(1).filter(([,v],i)=>Math.sign(v)!==Math.sign(series[i][1])).length!==1) return null;
  const start = series[0][0];
  const npv = (logRate:number) => series.reduce((sum,[date,amount])=>sum+amount*Math.exp(-logRate*calendarDaysBetween(start,date)/365),0);
  let lo=-20, hi=20; if (!(npv(lo)>0 && npv(hi)<0)) return null;
  for(let i=0;i<100;i++){const mid=(lo+hi)/2;if(npv(mid)>0)lo=mid;else hi=mid;}
  const result=Math.expm1((lo+hi)/2)*100; return Number.isFinite(result)?result:null;
}
