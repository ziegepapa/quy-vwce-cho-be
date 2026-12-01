import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useLocale } from "../../lib/locale";
import { formatMoney } from "../../lib/calc";
import { IconInfo } from "../Icons";
import PortfolioSummary from "./PortfolioSummary";
import type { PortfolioHeartbeat } from "../../pages/portfolioHeartbeat";
import type { PortfolioDataHealth, PortfolioDataHealthIssue } from "../../pages/portfolioDataHealth";
import type { YearInReview } from "../../pages/yearInReview";
import type { AnnualPortfolioReport } from "../../pages/annualPortfolioReport";
import type { ValueHistoryPoint } from "../../lib/valueHistory";
import ValueHistoryChart from "../ValueHistoryChart";
import "../../styles/overview-ban2.css";

type OverviewMetric = "since-purchase-relative" | "since-purchase-absolute" | "daily-relative" | "daily-absolute";

const OVERVIEW_METRIC_STORAGE_KEY = "vwce.overview.metric.v1";
const OVERVIEW_METRICS: ReadonlyArray<{
  id: OverviewMetric;
  de: string;
  vi: string;
}> = [
  { id: "since-purchase-relative", de: "Seit Kauf (%)", vi: "Từ lúc mua (%)" },
  { id: "since-purchase-absolute", de: "Seit Kauf (€)", vi: "Từ lúc mua (€)" },
  { id: "daily-relative", de: "Tagesänderung (%)", vi: "So với phiên trước (%)" },
  { id: "daily-absolute", de: "Tagesänderung (€)", vi: "So với phiên trước (€)" },
];

function isOverviewMetric(value: string | null): value is OverviewMetric {
  return OVERVIEW_METRICS.some((metric) => metric.id === value);
}

function readOverviewMetric(): OverviewMetric {
  if (typeof window === "undefined") return "since-purchase-relative";
  try {
    const stored = window.localStorage.getItem(OVERVIEW_METRIC_STORAGE_KEY);
    if (isOverviewMetric(stored)) return stored;
  } catch {
    // The selector still works when local storage is unavailable.
  }
  return "since-purchase-relative";
}

function metricForHolding(
  holding: AllocationSlice,
  metric: OverviewMetric,
): { label: string | null; positive: boolean | null } {
  switch (metric) {
    case "since-purchase-relative":
      return { label: holding.pnlPctLabel, positive: holding.pnlPositive };
    case "since-purchase-absolute":
      return { label: holding.pnlLabel, positive: holding.pnlPositive };
    case "daily-relative":
      return { label: holding.dayChangePctLabel, positive: holding.dayChangePositive };
    case "daily-absolute":
      return { label: holding.dayChangeLabel, positive: holding.dayChangePositive };
  }
}


/** One allocation slice: numeric value + weight for the donut and the table. */
export type AllocationSlice = {
  isin: string;
  ticker: string;
  /** Full fund name, e.g. "Vanguard FTSE All-World". */
  name: string;
  /** Value in EUR (number, not formatted). */
  value: number;
  /** 0–100. */
  weightPct: number;
  /** Formatted shares, e.g. "1,9192". */
  shares: string;
  /** Formatted "170,44 €/cp", null when no price. */
  pricePerShare: string | null;
  /** Formatted "327,11 €". */
  valueLabel: string;
  pnlLabel: string | null;
  pnlPctLabel: string | null;
  dayChangeLabel: string | null;
  dayChangePctLabel: string | null;
  pnlPositive: boolean | null;
  dayChangePositive: boolean | null;
};

export type UpdateItem = {
  key: string;
  /** Formatted "16/10/2026". */
  dateLabel: string;
  title: string;
  detail: string;
};

type OverviewFrameProps = {
  assetsLabel: string;
  /** Formatted total, e.g. "446,58 €". */
  assets: string;
  valueComplete: boolean;
  /** Formatted lifetime contributions, e.g. "440,00 €". */
  contributedLabel: string;
  /** Formatted gain, e.g. "+6,58 €", null when unavailable. */
  gainLabel: string | null;
  /** Formatted gain pct, e.g. "+1,5%", null when unavailable. */
  gainPctLabel: string | null;
  gainPositive: boolean;
  fundCount: number;
  milestone: { targetLabel: string; progressPct: number; remainingLabel: string } | null;
  allocation: AllocationSlice[];
  valueHistory: ValueHistoryPoint[] | null;
  updates: UpdateItem[];
  heartbeat: PortfolioHeartbeat;
  dataHealth: PortfolioDataHealth;
  yearInReview: YearInReview;
  annualPortfolioReport?: AnnualPortfolioReport;
  yearReviewYears: number[];
  onYearReviewYearChange: (year: number) => void;
};

function overviewCopy(locale: "vi" | "de") {
  return locale === "de" ? {
    pageLabel: "Übersicht",
    contributedByYou: "Eingezahlt",
    realGain: "Realer Gewinn",
    noHistory: "Noch nicht genügend Daten für den Wertverlauf.",
    gainUnavailable: "Noch nicht bewertbar",
    fundCount: "Fonds",
    nextMilestone: "Nächster Meilenstein",
    noFixedTarget: "Kein festes Ziel — einfach weiter sparen.",
    milestone: "Meilenstein",
    reached: "Erreicht",
    remaining: "Noch",
    journeyTitle: "Langfristige Reise",
    journeyLine1: "beginnt mit kleinen Beträgen",
    journeyLine2: "Jeden Tag ein bisschen — die Zukunft wird ganz anders!",
    valueVsContributed: "Wertentwicklung",
    honestCaption: "Monatswerte auf Basis der verfügbaren Kurse.",
    valueLine: "Portfoliowert",
    contributedLine: "Eingezahlt",
    allocation: "Vermögensaufteilung",
    allocationSub: "Nach aktuellem Wert.",
    totalValue: "Gesamtwert",
    portfolio: "Portfolio",
    viewDetails: "Details ansehen →",
    fund: "Fonds",
    currentValue: "Aktueller Wert",
    metricLabel: "Kennzahl",
    metricOptionsLabel: "Kennzahl auswählen",
    weight: "Gewichtung",
    shares: "Anteile",
    recentUpdates: "Neueste Updates",
    viewFullHistory: "Vollständigen Verlauf ansehen →",
    attention: "Zu beachten",
    review: "Prüfen ›",
    yearReviewMissingNotes: (count: number) => count === 1 ? "1 Notiz fehlt" : `${count} Notizen fehlen`,
    healthIssue: (issue: PortfolioDataHealthIssue) => issue.code === "transaction_quality"
      ? `${issue.count} Datenpunkte prüfen`
      : issue.code === "missing_quotes"
        ? `Kurse für ${issue.count} Wertpapiere fehlen`
        : issue.code === "stale_quotes"
          ? `Kurse für ${issue.count} Wertpapiere aktualisieren`
          : "Backup noch nicht erfasst",
    rhythmQuality: (count: number) => `${count} Transaktion${count === 1 ? "" : "en"} prüfen`,
    rhythmMissingPrices: (count: number) => `Kurse für ${count} Wertpapier${count === 1 ? "" : "e"} fehlen`,
    rhythmStalePrices: (count: number) => `Kurse für ${count} Wertpapier${count === 1 ? "" : "e"} aktualisieren`,
    yearReview: "Jahresrückblick",
    yearReviewExport: "Bericht exportieren",
    yearReviewTransactions: "Buchungen",
    yearReviewFees: "Gebühren",
    reviewYear: "Prüfjahr",
  } : {
    pageLabel: "Tổng quan",
    contributedByYou: "Bạn đã góp",
    realGain: "Lãi / lỗ thực",
    noHistory: "Chưa đủ dữ liệu để hiển thị lịch sử giá trị.",
    gainUnavailable: "Chưa định giá",
    fundCount: "Số quỹ",
    nextMilestone: "Cột mốc tiếp theo",
    noFixedTarget: "Không có vạch đích cố định — cứ góp đều.",
    milestone: "Cột mốc",
    reached: "Đã đạt",
    remaining: "Còn lại",
    journeyTitle: "Hành trình dài hạn",
    journeyLine1: "bắt đầu từ những khoản nhỏ",
    journeyLine2: "Mỗi ngày một chút, tương lai sẽ rất khác!",
    valueVsContributed: "Diễn biến giá trị",
    honestCaption: "Giá trị theo tháng dựa trên dữ liệu giá hiện có.",
    valueLine: "Giá trị danh mục",
    contributedLine: "Đã góp",
    allocation: "Phân bổ tài sản",
    allocationSub: "Theo giá trị hiện tại.",
    totalValue: "Tổng giá trị",
    portfolio: "Danh mục đầu tư",
    viewDetails: "Xem chi tiết →",
    fund: "Quỹ",
    currentValue: "Giá trị hiện tại",
    metricLabel: "Chỉ số",
    metricOptionsLabel: "Chọn chỉ số",
    weight: "Tỷ trọng",
    shares: "Số cổ phần",
    recentUpdates: "Cập nhật gần nhất",
    viewFullHistory: "Xem lịch sử đầy đủ →",
    attention: "Cần chú ý",
    review: "Rà soát ›",
    yearReviewMissingNotes: (count: number) => count === 1 ? "1 ghi chú còn thiếu" : `${count} ghi chú còn thiếu`,
    healthIssue: (issue: PortfolioDataHealthIssue) => issue.code === "transaction_quality"
      ? `${issue.count} mục dữ liệu cần rà soát`
      : issue.code === "missing_quotes"
        ? `Thiếu giá cho ${issue.count} mã`
        : issue.code === "stale_quotes"
          ? `Cần cập nhật giá cho ${issue.count} mã`
          : "Chưa ghi nhận sao lưu",
    rhythmQuality: (count: number) => `${count} giao dịch cần rà soát`,
    rhythmMissingPrices: (count: number) => `Thiếu giá cho ${count} mã`,
    rhythmStalePrices: (count: number) => `Cần cập nhật giá cho ${count} mã`,
    yearReview: "Tổng kết năm",
    yearReviewExport: "Xuất báo cáo",
    yearReviewTransactions: "giao dịch",
    yearReviewFees: "Phí",
    reviewYear: "Năm",
  };
}

type AttentionItem = {
  key: string;
  label: string;
  href: string | null;
};

/** Merged attention list — same dedup logic as before, restyled. */
function buildAttentionItems(
  heartbeat: PortfolioHeartbeat,
  dataHealth: PortfolioDataHealth,
  text: ReturnType<typeof overviewCopy>,
): AttentionItem[] {
  const items: AttentionItem[] = [];
  const seen = new Set<string>();
  const byCode = new Map(dataHealth.issues.map((issue) => [issue.code, issue]));
  const heartbeatCode = heartbeat.attention.kind === "quality"
    ? "transaction_quality"
    : heartbeat.attention.kind === "missing_prices"
      ? "missing_quotes"
      : heartbeat.attention.kind === "stale_prices"
        ? "stale_quotes"
        : null;
  const preciseLabel = (issue: PortfolioDataHealthIssue) =>
    issue.code === "transaction_quality" && dataHealth.missingNotesOnly
      ? text.yearReviewMissingNotes(dataHealth.missingNoteCount)
      : text.healthIssue(issue);
  if (heartbeat.attention.kind !== "none") {
    const issue = heartbeatCode ? byCode.get(heartbeatCode) : undefined;
    if (issue) {
      items.push({ key: issue.code, label: preciseLabel(issue), href: issue.href });
      seen.add(issue.code);
    } else {
      const label = heartbeat.attention.kind === "quality"
        ? text.rhythmQuality(heartbeat.attention.count)
        : heartbeat.attention.kind === "missing_prices"
          ? text.rhythmMissingPrices(heartbeat.attention.count)
          : text.rhythmStalePrices(heartbeat.attention.count);
      items.push({ key: `heartbeat-${heartbeat.attention.kind}`, label, href: heartbeat.attention.href });
      if (heartbeatCode) seen.add(heartbeatCode);
    }
  }
  for (const issue of dataHealth.issues) {
    if (seen.has(issue.code)) continue;
    items.push({ key: issue.code, label: preciseLabel(issue), href: issue.href });
  }
  return items;
}

/** Donut of the allocation. Colors cycle blue → green → amber → purple. */
const DONUT_COLORS = ["var(--primary-600)", "var(--success-600)", "var(--warning-600)", "var(--danger-600)"];
function AllocationDonut({ allocation, totalLabel, totalSub }: {
  allocation: AllocationSlice[];
  totalLabel: string;
  totalSub: string;
}) {
  const total = allocation.reduce((s, a) => s + a.value, 0);
  const r = 52;
  const circ = 2 * Math.PI * r;
  let acc = 0;
  const segs = allocation.map((a, i) => {
    const len = total > 0 ? (a.value / total) * circ : 0;
    const seg = { ...a, len, offset: -acc, color: DONUT_COLORS[i % DONUT_COLORS.length] };
    acc += len;
    return seg;
  });
  return (
    <div className="ovb2-donutwrap">
      <svg width="132" height="132" viewBox="0 0 132 132" role="img" aria-label={totalSub}>
        <circle cx="66" cy="66" r={r} fill="none" stroke="var(--border-subtle)" strokeWidth="20" />
        {segs.map((s) => (
          <circle
            key={s.isin}
            cx="66" cy="66" r={r} fill="none"
            stroke={s.color} strokeWidth="20"
            strokeDasharray={`${s.len.toFixed(1)} ${circ.toFixed(1)}`}
            strokeDashoffset={s.offset.toFixed(1)}
            transform="rotate(-90 66 66)"
          />
        ))}
        <text x="66" y="63" textAnchor="middle" fontSize="15" fontWeight="800" fill="var(--text-primary)">{totalLabel}</text>
        <text x="66" y="80" textAnchor="middle" fontSize="10" fill="var(--text-tertiary)">{totalSub}</text>
      </svg>
      <div className="ovb2-alloc">
        {segs.map((s) => (
          <div className="ovb2-allocrow" key={s.isin}>
            <span className="ovb2-sw" style={{ background: s.color }} />
            <span className="ovb2-allocname">{s.ticker}<small>{s.name} · {s.isin}</small></span>
            <span className="ovb2-allocval">{s.valueLabel}<small>{s.weightPct.toFixed(1).replace(".", ",")}%</small></span>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function OverviewFrame(props: OverviewFrameProps) {
  const {
    assets,
    fundCount, milestone,
    allocation, valueHistory, updates, heartbeat, dataHealth,
    yearInReview, annualPortfolioReport, yearReviewYears, onYearReviewYearChange,
  } = props;
  const { locale } = useLocale();
  const text = overviewCopy(locale);
  const [selectedMetric, setSelectedMetric] = useState<OverviewMetric>(readOverviewMetric);
  const [metricMenuOpen, setMetricMenuOpen] = useState(false);
  const metricControlRef = useRef<HTMLDivElement>(null);
  const metricTriggerRef = useRef<HTMLButtonElement>(null);
  const metricOptionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const selectedMetricOption = OVERVIEW_METRICS.find((metric) => metric.id === selectedMetric) ?? OVERVIEW_METRICS[0];

  useEffect(() => {
    try {
      window.localStorage.setItem(OVERVIEW_METRIC_STORAGE_KEY, selectedMetric);
    } catch {
      // The selection remains active for this screen even if storage is unavailable.
    }
  }, [selectedMetric]);

  useEffect(() => {
    if (!metricMenuOpen) return;
    const dismissOutside = (event: PointerEvent) => {
      if (!metricControlRef.current?.contains(event.target as Node)) setMetricMenuOpen(false);
    };
    const dismissOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setMetricMenuOpen(false);
      metricTriggerRef.current?.focus();
    };
    document.addEventListener("pointerdown", dismissOutside);
    document.addEventListener("keydown", dismissOnEscape);
    return () => {
      document.removeEventListener("pointerdown", dismissOutside);
      document.removeEventListener("keydown", dismissOnEscape);
    };
  }, [metricMenuOpen]);

  const focusMetricOption = (index: number) => {
    const count = OVERVIEW_METRICS.length;
    const normalized = (index + count) % count;
    metricOptionRefs.current[normalized]?.focus();
  };

  const attentionItems = useMemo(
    () => buildAttentionItems(heartbeat, dataHealth, text),
    [heartbeat, dataHealth, text],
  );
  const yearReviewDisplay = [
    `${yearInReview.transactionCount} ${text.yearReviewTransactions}`,
    `${text.yearReviewFees} ${formatMoney(yearInReview.fees)}`,
  ].join(" · ");
  const report = annualPortfolioReport;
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
  const yearReviewLine = [
    `${text.yearReview} ${yearInReview.year}`,
    `${text.yearReviewTransactions}: ${yearInReview.transactionCount}`,
    reportPeriod, ...reportRows.map(([label, value]) => `${label}: ${value}`), reportDates, reportStatus,
  ].filter(Boolean).join("\n");
  const exportYearReview = () => {
    const url = URL.createObjectURL(new Blob([`${yearReviewLine}\n`], { type: "text/plain;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `vwce-year-in-review-${yearInReview.year}.txt`;
    anchor.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="ovb2" role="region" aria-label={text.pageLabel}>
      <div className="ovb2-grid">
        <div className="ovb2-main">
          <PortfolioSummary {...props} text={text} />

          <div className="ovb2-mid">
            <section className="ovb2-card ovb2-chart-card" aria-label={text.valueVsContributed}>
              <div className="ovb2-chart-heading">
                <h3>{text.valueVsContributed}</h3>
                <details className="ovb2-chart-info">
                  <summary aria-label={text.honestCaption}><IconInfo /></summary>
                  <p>{text.honestCaption}</p>
                </details>
              </div>
              <div className="ovb2-legend">
                <span><i />{text.valueLine}</span>
                <span><i className="dashed" />{text.contributedLine}</span>
              </div>
              {valueHistory ? (
                <ValueHistoryChart points={valueHistory} label={text.valueVsContributed} />
              ) : (
                <p className="ovb2-chart-empty">{text.noHistory}</p>
              )}
            </section>
            {allocation.length > 0 ? (
              <section className="ovb2-card ovb2-donut-card" aria-label={text.allocation}>
                <h3>{text.allocation}</h3>
                <p className="ovb2-sub">{text.allocationSub} · {fundCount} {text.fundCount}</p>
                <AllocationDonut allocation={allocation} totalLabel={assets} totalSub={text.totalValue} />
              </section>
            ) : null}
          </div>

          {/* Holdings table — total asset remains above; each line adds return since purchase. */}
          {allocation.length > 0 ? (
            <section className="ovb2-card ovb2-table-card" aria-label={text.portfolio}>
              <div className="ovb2-cardhead">
                <h3>📄 {text.portfolio}</h3>
                <Link to="/transactions" className="ovb2-link">{text.viewDetails}</Link>
              </div>
              <div className="ovb2-metric-toolbar">
                <span className="ovb2-metric-caption" id="ovb2-metric-label">
                  {text.metricLabel}
                </span>
                <div className="ovb2-metric-control" ref={metricControlRef}>
                  <button
                    ref={metricTriggerRef}
                    type="button"
                    className="ovb2-metric-trigger"
                    aria-label={`${text.metricLabel}: ${selectedMetricOption[locale]}`}
                    aria-haspopup="listbox"
                    aria-expanded={metricMenuOpen}
                    aria-controls="ovb2-metric-options"
                    onClick={() => setMetricMenuOpen((open) => !open)}
                    onKeyDown={(event) => {
                      if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
                      event.preventDefault();
                      setMetricMenuOpen(true);
                      requestAnimationFrame(() => focusMetricOption(OVERVIEW_METRICS.findIndex((metric) => metric.id === selectedMetric)));
                    }}
                  >
                    <span className="ovb2-metric-trigger-copy">
                      <strong>{selectedMetricOption[locale]}</strong>
                    </span>
                    <svg className={"ovb2-metric-chevron" + (metricMenuOpen ? " open" : "")} viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
                      <path d="m4 6 4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </button>
                  {metricMenuOpen ? (
                    <div
                      className="ovb2-metric-menu"
                      id="ovb2-metric-options"
                      role="listbox"
                      aria-label={text.metricOptionsLabel}
                    >
                      {OVERVIEW_METRICS.map((metric, index) => (
                        <button
                          key={metric.id}
                          ref={(node) => { metricOptionRefs.current[index] = node; }}
                          type="button"
                          role="option"
                          aria-selected={selectedMetric === metric.id}
                          tabIndex={selectedMetric === metric.id ? 0 : -1}
                          className={"ovb2-metric-option" + (selectedMetric === metric.id ? " selected" : "")}
                          onClick={() => {
                            setSelectedMetric(metric.id);
                            setMetricMenuOpen(false);
                            metricTriggerRef.current?.focus();
                          }}
                          onKeyDown={(event) => {
                            if (event.key === "ArrowDown") {
                              event.preventDefault();
                              focusMetricOption(index + 1);
                            } else if (event.key === "ArrowUp") {
                              event.preventDefault();
                              focusMetricOption(index - 1);
                            } else if (event.key === "Home") {
                              event.preventDefault();
                              focusMetricOption(0);
                            } else if (event.key === "End") {
                              event.preventDefault();
                              focusMetricOption(OVERVIEW_METRICS.length - 1);
                            }
                          }}
                        >
                          <span className="ovb2-metric-option-label">{metric[locale]}</span>
                          <span className="ovb2-metric-check" aria-hidden="true">{selectedMetric === metric.id ? "✓" : ""}</span>
                        </button>
                      ))}
                    </div>
                  ) : null}
                </div>
              </div>
              <table className="ovb2-tbl">
                <thead>
                  <tr>
                    <th>{text.fund}</th>
                    <th className="num">{text.currentValue}</th>
                    <th className="num">{text.weight}</th>
                    <th className="num">{text.shares}</th>
                  </tr>
                </thead>
                <tbody>
                  {allocation.map((a, i) => (
                    <tr key={a.isin}>
                      <td>
                        <div className="ovb2-fund">
                          <span className="ovb2-badge" style={{ background: DONUT_COLORS[i % DONUT_COLORS.length] }}>
                            {a.ticker.slice(0, 1)}
                          </span>
                          <span>
                            <span className="ovb2-fname">{a.ticker}</span><br />
                            <span className="ovb2-fsub">{a.name} ({a.isin})</span>
                          </span>
                        </div>
                      </td>
                      <td className="num">
                        <b>{a.valueLabel}</b>
                        <small>{a.pricePerShare ?? "—"}</small>
                        {(() => {
                          const currentMetric = metricForHolding(a, selectedMetric);
                          return (
                            <small
                              className={currentMetric.positive == null ? "ovb2-pnl muted" : currentMetric.positive ? "ovb2-pnl up" : "ovb2-pnl down"}
                              aria-label={selectedMetricOption[locale] + ": " + (currentMetric.label ?? text.gainUnavailable)}
                              title={selectedMetricOption[locale]}
                            >
                              {currentMetric.label ?? "—"}
                            </small>
                          );
                        })()}
                      </td>
                      <td className="num"><b>{a.weightPct.toFixed(1).replace(".", ",")}%</b></td>
                      <td className="num"><b>{a.shares}</b></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          ) : null}

          {/* Attention */}
          {attentionItems.length > 0 ? (
            <section className="ovb2-card ovb2-attention" aria-label={text.attention}>
              <h3>{text.attention}</h3>
              <ul>
                {attentionItems.map((item) => (
                  <li key={item.key}>
                    {item.href ? (
                      <a href={item.href}><span>{item.label}</span><span className="ovb2-go">{text.review}</span></a>
                    ) : (
                      <span className="ovb2-static"><span>{item.label}</span></span>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {/* Year review footer */}
          <section className="ovb2-foot" aria-label={text.yearReview}>
            <div className="ovb2-foothead">
              <span className="ovb2-title">{text.yearReview}</span>
              <label>
                <select
                  aria-label={text.reviewYear}
                  value={yearInReview.year}
                  onChange={(event) => onYearReviewYearChange(Number(event.target.value))}
                >
                  {yearReviewYears.map((year) => <option key={year} value={year}>{year}</option>)}
                </select>
              </label>
              <button type="button" className="ovb2-export" onClick={exportYearReview}>{text.yearReviewExport}</button>
            </div>
            <p className="ovb2-muted">{yearReviewDisplay}</p>
            {report ? <div data-testid="annual-portfolio-report">
              <p className="ovb2-muted">{reportPeriod}</p>
              <dl className="ovb2-annual-rows">{reportRows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
              <p className="ovb2-muted">{reportDates}</p>
              <p className="ovb2-muted">{reportStatus}</p>
            </div> : null}
          </section>
        </div>

        <div className="ovb2-side">
          {/* Next milestone — value-based, no fixed target */}
          {milestone ? (
            <Link to="/goals" className="ovb2-card ovb2-mile" aria-label={text.nextMilestone}>
              <div className="ovb2-milehead">
                <h3>🎯 {text.nextMilestone}</h3>
                <span className="ovb2-action-arrow" aria-hidden="true">›</span>
              </div>
              <p className="ovb2-sub">{text.noFixedTarget}</p>
              <div className="ovb2-bar"><i style={{ width: `${Math.min(100, Math.max(0, milestone.progressPct))}%` }} /></div>
              <div className="ovb2-row"><span>{text.milestone} <b>{milestone.targetLabel}</b></span><span>{text.reached} <b>{milestone.progressPct.toFixed(1).replace(".", ",")}%</b></span></div>
              <div className="ovb2-row muted"><span>{text.remaining}</span><span><b>{milestone.remainingLabel}</b></span></div>
            </Link>
          ) : null}

          {/* Motivational */}
          <section className="ovb2-card ovb2-journey">
            <h4>🌱 {text.journeyTitle}</h4>
            <p><b>{text.journeyLine1}</b><br />{text.journeyLine2}</p>
          </section>

          {/* Recent updates */}
          {updates.length > 0 ? (
            <section className="ovb2-card ovb2-updates" aria-label={text.recentUpdates}>
              <h3>🕘 {text.recentUpdates}</h3>
              {updates.map((u) => (
                <div className="ovb2-update" key={u.key}>
                  <span className="ovb2-dot" />
                  <span><b>{u.dateLabel}</b> — {u.title}<br /><span className="ovb2-muted">{u.detail}</span></span>
                </div>
              ))}
              <Link to="/timeline" className="ovb2-link">{text.viewFullHistory}</Link>
            </section>
          ) : null}
        </div>
      </div>
    </div>
  );
}
