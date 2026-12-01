import { buildAnnualPortfolioReport, presentAnnualPortfolioReport } from "./annualPortfolioReport";
import "../styles/annual-portfolio-report.css";

export function buildAnnualReportPanel(input: Parameters<typeof buildAnnualPortfolioReport>[0], locale: "vi" | "de", count: number) {
  const { reportRows, reportStatus, reportPeriod, reportDates } = presentAnnualPortfolioReport(buildAnnualPortfolioReport(input), locale);
  const exportText = [
    `${locale === "de" ? "Jahresrückblick" : "Tổng kết năm"} ${input.year}`,
    `${locale === "de" ? "Buchungen" : "giao dịch"}: ${count}`,
    reportPeriod, ...reportRows.map(([label, value]) => `${label}: ${value}`), reportDates, reportStatus,
  ].filter(Boolean).join("\n");
  const body = <div data-testid="annual-portfolio-report">
    <p className="ovb2-muted">{reportPeriod}</p>
    <dl className="ovb2-annual-rows">{reportRows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
    <p className="ovb2-muted">{reportDates}</p>
    <p className="ovb2-muted">{reportStatus}</p>
  </div>;
  return { body, exportText };
}
export type AnnualReportPanel = ReturnType<typeof buildAnnualReportPanel>;
