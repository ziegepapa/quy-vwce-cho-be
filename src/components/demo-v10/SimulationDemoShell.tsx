import { useState } from "react";
import type { StressPortfolio } from "../../lib/simulation/stressPortfolio";
import ExitPlanSection from "../ExitPlanSection";
import GeminiVaultExplainer from "../GeminiVaultExplainer";
import type { GeminiFacts } from "../../lib/geminiVaultFacts";
import type { Mode, ProjectOutput, Scenario, ProjectionSleeve } from "../../lib/simulation/engine";
import type { Goal } from "../../lib/types";
import { DEFAULT_TER, MAX_YEARS } from "../../lib/simulation/engine";
import { SimulationDemoChart } from "./SimulationDemoChart";
import { formatDisplayMoney, type DisplayLocale } from "../../ui/localeFormatting";

function formatMoneyRounded(n: number, locale: DisplayLocale): string {
  return formatDisplayMoney(Math.round(n), locale);
}

function simulationCopy(locale: DisplayLocale) {
  return locale === "de" ? {
    aria: "Simulation", adjust: "Annahmen anpassen", close: "Schließen", parameters: "Parameter", modeA: "Einzahlen → Ergebnis", modeB: "Ziel → Sparrate", modeC: "Sparrate → Zeitraum", modeASub: "Startwert → Ergebnis", modeBSub: "Zielbetrag → Monatsrate", modeCSub: "Monatsrate → Zeitbedarf", badgeB: "Modus B · Monatsrate", badgeC: "Modus C · Zeitbedarf", targetBy: (amount: string, year: string) => `Ziel ${amount} bis ${year}`, goalWithMonthly: (amount: string, monthly: string) => `Ziel ${amount} bei ${monthly}/Monat`, unavailable: "Keine umsetzbare Rate", unavailableNote: "Ziel / Rendite prüfen", targetUnreachable: "40 Jahre simuliert: Ziel offen, Depot und App bestehen.", afterYears: (years: number, monthly: string) => `Geschätzter Wert bei ${monthly} pro Monat über ${years} Jahre.`, end: "Endwert", contributed: "Eingezahlt", gain: "Gewinn/Verlust", summary: "Simulationsergebnis", yearTable: "Jährliche Projektion", chart: "Portfolioentwicklung", scenarioCompare: "Szenariovergleich", scenarioNote: "Rechenbeispiele, keine Wahrscheinlichkeiten oder Prognose.", baseScenario: "Basis", forecast: "Portfolio (Projektion)", monthly: "Monatlicher Beitrag (EUR)", target: "Zielbetrag (EUR)", duration: "Modelljahre", years: "Jahre", want: "Gewünschter Betrag (EUR)", inYear: "Im Jahr", aboutYears: (years: number, monthly: string) => `noch etwa ${years} Jahre · benötigt ca. ${monthly}/Monat`, annualReturn: "Rendite / Jahr (%)", around: "Spanne", year: "Jahr", forecastNav: "Prognostizierter NAV", current: "Heute", collapse: "Weniger anzeigen", showAll: "Alle Jahre anzeigen", disclaimer: "Keine Anlageberatung", estimateInfoLabel: "Hinweise zur Schätzung", estimateBasis: "Das Ergebnis basiert auf der gewählten Renditeannahme.", estimateCosts: "Deutsche Steuern und Brokergebühren werden nicht abgezogen.", estimatePurchasingPower: "Aktiviere in Modus A „In heutiger Kaufkraft anzeigen“, um den Portfoliowert auf heutige Kaufkraft umzurechnen.", showPurchasingPower: "In heutiger Kaufkraft anzeigen", range: "Bandbreite ± (%)", contributionGrowth: "Beitrag ändert sich jährlich", perYear: "% / Jahr", initialLump: "Einmalbetrag zu Beginn", startingBalance: "Startguthaben", purchasingPower: "Inflation berücksichtigen", inflation: "Inflation % / Jahr", goal: "Ziel", savePlan: "In Plan übernehmen", noPlanChanges: "Der Plan stimmt bereits überein — nichts zu speichern.", undo: "Rückgängig", saveDialog: "Im Plan speichern", yearOne: "Jahr 1", fromYearTwo: "Ab Jahr 2", return: "Rendite", cancel: "Abbrechen",
  } : {
    aria: "Mô phỏng", adjust: "Điều chỉnh giả định", close: "Đóng", parameters: "Thông số", modeA: "Góp → Nhận", modeB: "Mục tiêu → Góp", modeC: "Góp → Khi nào", modeASub: "Số dư → Kết quả", modeBSub: "Số tiền → Mức góp", modeCSub: "Mức góp → Thời gian", badgeB: "Chế độ B · Mức góp/tháng", badgeC: "Chế độ C · Thời gian cần", targetBy: (amount: string, year: string) => `Mục tiêu ${amount} vào năm ${year}`, goalWithMonthly: (amount: string, monthly: string) => `Mục tiêu ${amount} với mức góp ${monthly}/tháng`, unavailable: "Chưa có mức góp khả thi", unavailableNote: "kiểm tra mục tiêu / lợi nhuận", targetUnreachable: "40 năm mô phỏng chưa đạt; quỹ và app vẫn tiếp tục.", afterYears: (years: number, monthly: string) => `Ước tính nếu góp ${monthly} mỗi tháng trong ${years} năm.`, end: "Cuối kỳ", contributed: "Đã góp", gain: "Lãi / lỗ", summary: "Tóm tắt kết quả mô phỏng", yearTable: "Bảng mô phỏng theo năm", chart: "Tăng trưởng danh mục", scenarioCompare: "So sánh kịch bản", scenarioNote: "Các phép tính minh họa, không phải xác suất hay dự báo.", baseScenario: "Cơ sở", forecast: "Danh mục (dự báo)", monthly: "Góp mỗi tháng (EUR)", target: "Mục tiêu (EUR)", duration: "Kỳ mô phỏng", years: "năm", want: "Muốn có (EUR)", inYear: "Vào năm", aboutYears: (years: number, monthly: string) => `Còn khoảng ${years} năm · cần ~${monthly}/tháng`, annualReturn: "Lợi nhuận / năm (%)", around: "khoảng", year: "Năm", forecastNav: "NAV dự báo", current: "Hiện tại", collapse: "Thu gọn", showAll: "Hiện tất cả các năm", disclaimer: "Không phải tư vấn đầu tư", estimateInfoLabel: "Giải thích về ước tính", estimateBasis: "Kết quả dựa trên giả định lợi suất bạn chọn.", estimateCosts: "Mô phỏng chưa trừ thuế Đức và phí broker.", estimatePurchasingPower: "Ở chế độ A, bật “Hiện theo sức mua hôm nay” để quy đổi giá trị danh mục về sức mua hiện tại.", showPurchasingPower: "Hiện theo sức mua hôm nay", range: "Biên độ ± (%)", contributionGrowth: "Góp thay đổi theo năm", perYear: "% / năm", initialLump: "Khoản lớn ban đầu", startingBalance: "Số dư xuất phát", purchasingPower: "Điều chỉnh theo lạm phát", inflation: "Lạm phát %/năm", goal: "Mục tiêu", savePlan: "Lưu vào kế hoạch", noPlanChanges: "Kế hoạch đã khớp — không có gì để lưu.", undo: "Hoàn tác", saveDialog: "Lưu vào kế hoạch", yearOne: "Năm 1", fromYearTwo: "Từ năm 2", return: "Lợi nhuận", cancel: "Hủy",
  };
}

export type SimulationDemoShellProps = {
  locale: DisplayLocale;
  mode: Mode;
  setMode: (m: Mode) => void;
  planUnreachable: boolean;
  targetUnreachable: boolean;
  invalidTargetYear?: boolean;
  invalidTargetAmount?: boolean;
  headlineValue: number;
  yearsForProject: number;
  monthlyForProject: number;
  headlineNote: string;
  startingBalanceWarning: string;
  primary: { out: ProjectOutput; pp: number } | undefined;
  initialBalance: number;
  etfAllocation?: { vallShare:number; setVallShare:(share:number)=>void; reset:()=>void; suggested:boolean; fees:{vwce:number;vall:number;vallAsOf:string;fallback:boolean}; sleeves:readonly ProjectionSleeve[]; missingFunds:readonly string[]; overridden:boolean;ter:number };
  shownInterest: number;
  results: { sc: Scenario; out: ProjectOutput }[];
  goalMarkers: { name: string; yearIndex: number; amount: number }[];
  band: number;
  baseRate: number;
  monthly: string;
  setMonthly: (v: string) => void;
  years: number;
  setYears: (v: number) => void;
  targetAmount: string;
  setTargetAmount: (v: string) => void;
  targetYear: string;
  setTargetYear: (v: string) => void;
  yearsB: number;
  requiredMonthlyBase: number;
  yearsC: { years: number; reached: boolean };
  rateInput: string;
  setRateInput: (v: string) => void;
  bandPctLabel: string;
  readOnly: boolean;
  memberView?: boolean;
  goals: Goal[];
  geminiFacts: GeminiFacts;
  stressTest?: StressPortfolio | null;
  stressMonths?: number | null;
  exitPlanActualBalance: number | null;
  exitPlanActualMonthly: number | null;
  applyYearsFromGoal: (g: Goal) => void;
  advSummary: string;
  bandInput: string;
  setBandInput: (v: string) => void;
  growthOn: boolean;
  setGrowthOn: (v: boolean) => void;
  growthPct: string;
  setGrowthPct: (v: string) => void;
  lumpSum: string;
  setLumpSum: (v: string) => void;
  balanceOverride: string;
  setBalanceOverride: (v: string) => void;
  realBalance: number;
  inflationOn: boolean;
  setInflationOn: (v: boolean) => void;
  inflationPct: string;
  setInflationPct: (v: string) => void;
  showPP: boolean;
  setShowPP: (v: boolean | ((x: boolean) => boolean)) => void;
  yearRows: number[];
  baseMap: Map<number, { yearIndex: number; total: number; contributed: number }>;
  cautiousMap: Map<number, { yearIndex: number; total: number; contributed: number }>;
  bullMap: Map<number, { yearIndex: number; total: number; contributed: number }>;
  goalYearSet: Set<number>;
  goalNameByYear: Map<number, string>;
  nowY: number;
  showAllYears: boolean;
  setShowAllYears: (v: boolean | ((x: boolean) => boolean)) => void;
  openSaveConfirm: () => void;
  matchMsg: boolean;
  undoVisible: boolean;
  undoSnap: { message: string } | null;
  undoPersist: () => void;
  saveOpen: boolean;
  setSaveOpen: (v: boolean) => void;
  y1Diff: boolean;
  y2Diff: boolean;
  retDiff: boolean;
  writeY1: boolean;
  setWriteY1: (v: boolean | ((x: boolean) => boolean)) => void;
  writeY2: boolean;
  setWriteY2: (v: boolean | ((x: boolean) => boolean)) => void;
  writeReturn: boolean;
  setWriteReturn: (v: boolean | ((x: boolean) => boolean)) => void;
  monthlyForProjectRounded: number;
  oldY1: number;
  oldY2: number;
  oldVwce: number;
  baseRateNew: number;
  selectedCount: number;
  saveLabel: string;
  confirmPersist: () => void;
  round2: (n: number) => number;
};

export default function SimulationDemoShell(p: SimulationDemoShellProps) {
  const inputsLocked=p.readOnly&&!p.memberView;
  const {
    locale, mode, setMode, planUnreachable, targetUnreachable, headlineValue, yearsForProject, monthlyForProject,
    headlineNote, startingBalanceWarning, primary, initialBalance, shownInterest, results, goalMarkers, band, baseRate,
    monthly, setMonthly, years, setYears, targetAmount, setTargetAmount, targetYear, setTargetYear,
    yearsB, requiredMonthlyBase, yearsC, rateInput, setRateInput, bandPctLabel, readOnly, goals, geminiFacts, exitPlanActualBalance, exitPlanActualMonthly,
    applyYearsFromGoal, advSummary, bandInput, setBandInput, growthOn, setGrowthOn, growthPct,
    setGrowthPct, lumpSum, setLumpSum, balanceOverride, setBalanceOverride, realBalance,
    inflationOn, setInflationOn, inflationPct, setInflationPct, showPP, setShowPP, yearRows, baseMap, goalYearSet, goalNameByYear,
    nowY, showAllYears, setShowAllYears, openSaveConfirm, matchMsg, undoVisible, undoSnap, undoPersist,
    saveOpen, setSaveOpen, y1Diff, y2Diff, retDiff, writeY1, setWriteY1, writeY2, setWriteY2,
    writeReturn, setWriteReturn, monthlyForProjectRounded, baseRateNew, selectedCount, saveLabel,
    confirmPersist,
  } = p;
  const text = simulationCopy(locale);
  const allocation = p.etfAllocation;
  const de = locale === "de";
  const capitalLabel = allocation ? (de ? "Modellkapital" : "Vốn mô phỏng") : text.contributed;
  const chartResults = allocation ? results.map(r=>({...r,out:{...r.out,yearEnds:r.out.yearEnds.map(pt=>({...pt,contributed:pt.contributed+initialBalance}))}})) : results;
  const displayLocale = locale === "de" ? "de-DE" : "vi-VN";
  const percent = new Intl.NumberFormat(displayLocale, { style: "percent", maximumFractionDigits: 3 });
  const newVall = allocation ? Math.round(monthlyForProject*allocation.vallShare*100)/100 : 0;
  const newVwce = Math.round((monthlyForProject-newVall)*100)/100;
  const modeledEndValue = primary && !planUnreachable ? formatMoneyRounded(primary.out.terminal, locale) : "—";
  const [paramsOpen, setParamsOpen] = useState(false);
  const horizon = `${yearsForProject} ${text.years} · ${yearsForProject * 12} ${de ? "Monate" : "tháng"}`;
  const hasUseDate = p.stressTest?.date.length === 10;
  const [estimateInfoOpen, setEstimateInfoOpen] = useState(false);

  return (
    <main className="demo-v10-screen sim-screen sim-modern" aria-label={text.aria}>
      <div className="sim-wrap">
      <header className="mwj-page-head">
        <h1>{text.aria}</h1>

      </header>
      <div className="mode-tabs" data-testid="simulation-mode-switch" role="group" aria-label={text.aria}>
        {(
          [
            ["A", text.modeA, text.modeASub],
            ["B", text.modeB, text.modeBSub],
            ["C", text.modeC, text.modeCSub],
          ] as const
        ).map(([id, label, sub]) => (
          <button
            key={id}
            type="button"
            aria-label={`${label} · ${sub}`}
            aria-pressed={mode === id}
            className={"mtab" + (mode === id ? " on" : "")}
            onClick={() => setMode(id)}
          >
            <span>{de ? (id === "A" ? "Rate → Wert" : id === "B" ? "Ziel → Rate" : "Rate → Zeit") : label}</span>
          </button>
        ))}
      </div>

      <section key={mode} className="sim-headline sim-primary-result">
        <h2 className="sim-mode-badge">{mode === "A" ? (de ? "Wert nach " : "Giá trị sau ") + horizon : mode === "B" ? text.badgeB : text.badgeC}</h2>
        {planUnreachable ? (
          <>
            <div className="sh-big sim-hero-amount" data-testid="simulation-hero-amount">—</div>
            <div className="sh-sub">{text.unavailable}</div>
            <div className="sh-note">{p.invalidTargetYear ? (de?`Zieljahr: ${nowY+1}–${nowY+MAX_YEARS}`:`Năm mục tiêu: ${nowY+1}–${nowY+MAX_YEARS}`) : p.invalidTargetAmount ? (de?"Zielbetrag muss größer als 0 € sein.":"Số tiền mục tiêu phải lớn hơn 0 €.") : text.unavailableNote}</div>
          </>
        ) : (
          <>
            <div className="sh-big sim-hero-amount" data-testid="simulation-hero-amount">{mode === "C" ? (targetUnreachable ? "—" : `${headlineValue.toLocaleString(locale === "de" ? "de-DE" : "vi-VN", { maximumFractionDigits: 0 })} ${text.years}`) : (mode==="B"?formatDisplayMoney(headlineValue,locale):formatMoneyRounded(headlineValue, locale))}</div>
            <div className="sh-sub">
              {mode === "B"
                ? text.targetBy(formatMoneyRounded(Number(targetAmount) || 0, locale), targetYear)
                : mode === "C"
                  ? text.goalWithMonthly(formatMoneyRounded(Number(targetAmount) || 0, locale), formatMoneyRounded(monthlyForProject, locale))
                  : text.afterYears(yearsForProject, formatMoneyRounded(monthlyForProject, locale))}
              {mode === "A" && inflationOn && showPP ? (de ? " In heutiger Kaufkraft." : " Theo sức mua hôm nay.") : null}
            </div>

          </>
        )}
      </section>
      <div className="sim-hero-actions">
        <button type="button" className="sim-parameters-trigger" aria-label={text.adjust} aria-haspopup="dialog" onClick={() => setParamsOpen(true)}>
          <span>{text.adjust}</span><span className="sim-trigger-chevron" aria-hidden="true">›</span>
        </button>
        {!readOnly ? <button className="secondary mwj-sim-example sim-example-link" type="button" onClick={() => {
          setMode("A");
          setMonthly("120");
          setRateInput("5");
          setYears(30);
          setLumpSum("0");
          setBalanceOverride("0");
          setGrowthOn(false);
          setShowPP(false);
          setBandInput("2");
        }}>{locale === "de" ? "Beispiel ab 0 € laden" : "Thử ví dụ từ 0 €"}</button> : null}
      </div>

      {targetUnreachable ? <p className="sh-note sim-valuation-warning" role="status">{text.targetUnreachable}</p> : null}
      {startingBalanceWarning ? <p className="sh-note sim-valuation-warning" role="status">{startingBalanceWarning}</p> : null}

      <section className="gl sim-stress-card" aria-label={de?"Kurssturz vor Verwendung":"Giảm mạnh trước khi dùng tiền"}>
        <h2>{hasUseDate ? (de?"Wert am Verwendungstermin":"Giá trị đến ngày dùng tiền") : (de?"Risiko am Simulationsende":"Rủi ro cuối kỳ mô phỏng")}</h2>
        {p.stressTest ? <>
          <p className="sim-stress-horizon" data-testid="simulation-stress-horizon">{hasUseDate ? p.stressTest.date : horizon}{hasUseDate && p.stressMonths != null ? ` · ${p.stressMonths} ${de?"Monate":"tháng"}` : ""}</p>
          <dl className="sim-stress-values">
            <div className="sim-stress-base"><dt>{de?"Ohne Rückgang":"Không giảm"}</dt><dd><strong>{formatMoneyRounded(p.stressTest.base,locale)}</strong></dd></div>
            {[[ "−30 %",p.stressTest.down30],["−40 %",p.stressTest.down40]].map(([label,value])=><div key={String(label)}><dt>{label}</dt><dd><strong>{formatMoneyRounded(Number(value),locale)}</strong><p>{de?"Verlust":"Mất"} {formatMoneyRounded(p.stressTest!.base-Number(value),locale)}</p></dd></div>)}
          </dl>
          <p>{hasUseDate ? (de?"Der Wert am Verwendungstermin ist eine eigene Rechnung bis zu diesem Datum. Die beiden Rückgänge beziehen sich nur auf diesen Wert.":"Đây là phép tính riêng đến ngày dùng tiền; hai mức giảm chỉ tính từ số tiền ở trên.") : (de?"Die Rückgänge beziehen sich auf das Ende derselben Modelllaufzeit, nicht auf einen festgelegten Verwendungstermin.":"Hai mức giảm tính ở cuối cùng kỳ mô phỏng, vì chưa đặt ngày dùng tiền.")}</p>
          <details className="sim-stress-detail"><summary>{de?"Annahmen zum Kurssturz":"Giả định giảm mạnh"}</summary><p>{de?"Kurssturz direkt vor Verwendung; Bargeld bleibt unverändert. Ohne Erholung, Steuern, Inflation oder Entnahmen.":"Giảm giá chứng khoán ngay trước ngày dùng tiền, tiền mặt giữ nguyên. Chưa tính thuế, lạm phát, phục hồi hay rút tiền."}</p></details>
        </>:<p>{de?"Keine belastbare Projektion verfügbar.":"Chưa có mô phỏng đủ dữ liệu."}</p>}
        <p>{de?"VALL und VWCE garantieren keine Rendite. Auch langfristig sind Verluste möglich.":"VALL và VWCE không đảm bảo lợi nhuận; đầu tư dài hạn vẫn có thể thua lỗ."}</p>
      </section>

      <details className="gl sim-disclosure sim-hero-details" data-testid="simulation-hero-details">
        <summary>{de ? "Details" : "Chi tiết"}</summary>
        <div className="sim-disclosure-body">
        <dl className="sim-assumptions" aria-label={text.parameters}>
          <div><dt>{locale === "de" ? "Monatsbeitrag" : "Góp mỗi tháng"}</dt><dd>{planUnreachable ? "—" : formatDisplayMoney(monthlyForProject, locale)}</dd></div>
          <div><dt>{text.duration}</dt><dd>{yearsForProject} {text.years}</dd></div>
          <div><dt>{locale === "de" ? "Rendite / Jahr" : "Lợi suất / năm"}</dt><dd>{percent.format(baseRate)}</dd></div>
          <div><dt>{allocation ? (de ? "TER neue Rate" : "Phí góp mới") : (de ? "TER / Jahr" : "TER / năm")}</dt><dd>{percent.format(allocation?.ter ?? DEFAULT_TER)}</dd></div>
        </dl>
      <section className="sim-results" role="group" aria-labelledby="sim-results-title">
        <h2 id="sim-results-title">{text.summary}</h2>
        <dl className={"summary-strip" + (mode === "A" ? " sim-summary-two" : "")}>
          {mode !== "A" && <div><dt>{text.end} · {yearsForProject} {text.years}</dt><dd><strong>{modeledEndValue}</strong></dd></div>}
          <div><dt>{capitalLabel}</dt><dd><strong>{primary && !planUnreachable ? formatMoneyRounded(primary.out.contributed + initialBalance, locale) : "—"}</strong></dd></div>
          <div><dt>{allocation && mode==="A" && inflationOn && showPP ? (de?"Gewinn vor Inflation":"Lãi/lỗ chưa chỉnh lạm phát") : text.gain}</dt><dd><strong className={shownInterest < -0.005 ? "loss" : "gain"}>{primary && !planUnreachable ? formatMoneyRounded(shownInterest, locale) : "—"}</strong></dd></div>
        </dl>
      </section>


          {!planUnreachable && <>
            <div className="sh-note sim-estimate-note">
              <span>{headlineNote}</span>
              <button
                type="button"
                className="sim-estimate-info"
                aria-label={text.estimateInfoLabel}
                aria-expanded={estimateInfoOpen}
                aria-controls="sim-estimate-details"
                onClick={() => setEstimateInfoOpen((open) => !open)}
              >
                ⓘ
              </button>
            </div>
            {estimateInfoOpen ? (
              <div className="sim-estimate-details" id="sim-estimate-details" role="note">
                <p>{text.estimateBasis}</p>
                <p>{text.estimateCosts}</p>
                <p>{text.estimatePurchasingPower}</p>
              </div>
            ) : null}
          </>}
        </div>
      </details>

      {allocation && <details className="gl sim-disclosure" data-testid="simulation-etf-details"><summary><span>{de?"ETF-Aufteilung":"Phân bổ ETF"}</span><small>{de?"Neue Rate":"Góp mới"} · VWCE {percent.format(1-allocation.vallShare)} / VALL {percent.format(allocation.vallShare)}</small></summary><section className="sim-etf-allocation" data-testid="simulation-etf-allocation" aria-label={de?"ETF-Aufteilung":"Phân bổ ETF"}>
        <div className="sim-etf-title"><h2>{de?"Startwert und neue Beiträge":"Vốn đầu kỳ và góp mới"}</h2>
          <button type="button" className="secondary" onClick={allocation.reset} disabled={inputsLocked}>{de?"Depot übernehmen":"Theo sổ thực"}</button></div>
        <p className="sim-etf-note">{allocation.overridden?(de?"Beispiel-Startwert nach neuer Rate aufgeteilt.":"Vốn đầu kỳ giả định chia theo tỷ lệ góp mới."):(de?"Bestehende Anteile bleiben im jeweiligen ETF.":"Phần đang giữ vẫn nằm ở từng ETF, không giả định bán hay chuyển quỹ.")}</p>
        {mode !== "B" && <div className="sim-etf-monthly">
          <label htmlFor="sim-quick-monthly">{de?"Gesamt pro Monat (€)":"Tổng góp mỗi tháng (€)"}</label>
          <input id="sim-quick-monthly" className="inp" type="number" min="0" step="0.01" inputMode="decimal" value={monthly} onChange={e=>setMonthly(e.target.value)} disabled={inputsLocked}/>
          <p className="sim-etf-note">{de?"Startwert der Rate aus der aktuellen Planphase; im Modell konstant, sofern kein Beitragswachstum gewählt ist.":"Mặc định lấy mức góp của giai đoạn kế hoạch hiện tại; mô hình giữ nguyên mức này nếu không bật tăng góp theo năm."}</p>
          <div className="sim-etf-options sim-etf-quick-rates">{[120,200,300].map(amount=><button key={amount} type="button" className="secondary" disabled={inputsLocked} aria-pressed={Number(monthly)===amount} onClick={()=>setMonthly(String(amount))}>{amount} €</button>)}</div>
        </div>}
        {mode==="B" && <p className="sim-etf-note">{de?"Die Monatsrate wird aus Zielbetrag und Zieljahr berechnet.":"Mức góp được tính từ số tiền và năm mục tiêu."}</p>}
        <div className="sim-etf-grid">
          {allocation.sleeves.filter(s=>s.id==="VWCE"||s.id==="VALL"||s.initialBalance>0||(s.id==="other"&&!allocation.overridden&&allocation.missingFunds.some(id=>id!=="VWCE"&&id!=="VALL"))).map(s=><div key={s.id} className="sim-etf-row">
            <span><b>{s.id==="cash"?(de?"Bargeld":"Tiền mặt"):s.id==="other"?(de?"Weitere Anlagen":"Tài sản khác"):s.id}</b><small>{s.id==="cash"?(de?"0% Rendite":"Không sinh lãi"):percent.format(s.ter)+(s.id==="other"?(de?" · Annahme":" · giả định"):"")}</small></span>
            <span><small>{de?"Start":"Đầu kỳ"}</small><b>{!allocation.overridden&&(allocation.missingFunds.includes(s.id)||(s.id==="other"&&allocation.missingFunds.some(id=>id!=="VWCE"&&id!=="VALL")))?(de?"Kurs fehlt":"Thiếu giá"):formatDisplayMoney(s.initialBalance,locale)}</b></span>
            <span><small>{de?"Neu / Monat":"Góp mới / tháng"}</small><b>{planUnreachable?"—":formatDisplayMoney(s.id==="VALL"?newVall:s.id==="VWCE"?newVwce:0,locale)}</b></span>
          </div>)}
        </div>
        <div className="sim-etf-bar" aria-hidden="true"><span style={{width:`${(1-allocation.vallShare)*100}%`}}/><span style={{width:`${allocation.vallShare*100}%`}}/></div>
        <div className="sim-etf-ratio"><span>VWCE {percent.format(1-allocation.vallShare)}</span><span>VALL {percent.format(allocation.vallShare)}</span></div>
        <div className="sim-etf-options" role="group" aria-label={de?"Neue Beiträge aufteilen":"Phân bổ góp mới"}>
          {[[0,"VWCE"],[0.5,"50 / 50"],[1,"VALL"]].map(([share,label])=><button type="button" key={label} className="secondary" aria-pressed={allocation.vallShare===share} disabled={inputsLocked} onClick={()=>allocation.setVallShare(Number(share))}>{label}</button>)}
        </div>
        <label className="sim-etf-slider">{de?"VALL-Anteil neuer Beiträge":"Tỷ lệ VALL của vốn góp mới"}
          <input type="range" min="0" max="100" step="1" value={Math.round(allocation.vallShare*100)} disabled={inputsLocked} onChange={e=>allocation.setVallShare(Number(e.target.value)/100)}/>
        </label>
        <p className="sim-etf-note">{allocation.suggested?(de?"Vorschlag aus dem letzten erfassten ETF-Kauf (ohne Kauf: 50/50). Kein bestätigter Sparplan.":"Gợi ý theo lệnh mua ETF gần nhất trong sổ (nếu chưa có: 50/50). Không phải Sparplan đã xác nhận."):(de?"Nur Simulation; kein Auftrag und keine Änderung des Sparplans.":"Chỉ là giả định mô phỏng; không đổi Sparplan hoặc đặt lệnh.")} {de?"Gleiche Bruttorendite, eigene jährliche Fondskosten je ETF.":"Cùng giả định lợi suất trước phí, trừ phí riêng từng ETF."}</p>
        <p className="sim-etf-note">{allocation.fees.fallback?(de?"VALL-Gebühr: letzte bekannte Modellannahme.":"Phí VALL: giả định theo mức đã biết gần nhất."):`VALL · Factsheet ${allocation.fees.vallAsOf}`}.</p>
        {primary?.out.sleeveEnds && !planUnreachable && <div className="sim-etf-end"><b>{de?"Endwert je Anteil (vor Inflation)":"Giá trị cuối kỳ từng phần (chưa chỉnh lạm phát)"}</b>{primary.out.sleeveEnds.filter(s=>s.id==="VWCE"||s.id==="VALL"||s.terminal>0).map(s=><span key={s.id}>{s.id==="cash"?(de?"Bargeld":"Tiền mặt"):s.id==="other"?(de?"Weitere Anlagen":"Tài sản khác"):s.id}<strong>{formatDisplayMoney(s.terminal,locale)}</strong></span>)}</div>}
      </section></details>}
      <details className="gl sim-disclosure" data-testid="simulation-projection-details"><summary><span>{de?"Details zur Projektion":"Chi tiết dự báo"}</span><small>{horizon}</small></summary><div className="sim-disclosure-body">
      <section id="simulation-growth-chart" className="gl sim-chart-card" data-testid="simulation-growth-chart">
        <div className="sim-chart-heading">
          <h2 className="sim-chart-title">{text.chart} · {yearsForProject} {text.years}</h2>
          <span className="sim-live-tag">{text.baseScenario}</span>
        </div>
        <SimulationDemoChart
          results={chartResults}
          markers={goalMarkers}
          years={yearsForProject}
          band={band}
          baseRate={baseRate}
          locale={locale}
        />
        <div className="chart-legend">
          <span><i style={{ background: "var(--primary-600)" }} /> {capitalLabel}</span>
          <span><i style={{ background: "var(--success-600)" }} /> {text.forecast}</span>
        </div>
      </section>

      <section className="scenario-comparison" aria-labelledby="scenario-comparison-title">
        <div className="scenario-heading">
          <h2 id="scenario-comparison-title">{text.scenarioCompare}</h2>
          <p>{text.scenarioNote}</p>
        </div>
        <div className="scenario-chips" role="list" aria-label={text.scenarioCompare}>
          {results.map(({ sc, out }) => (
            <div key={sc.id} role="listitem" className={"scenario-chip scenario-chip-" + sc.id}>
              <span className="scenario-chip-name">
                <i className={"scenario-dot scenario-dot-" + sc.id} aria-hidden="true" />
                {sc.label}
              </span>
              <span className="scenario-chip-rate">
                {sc.rate.toLocaleString(locale === "de" ? "de-DE" : "vi-VN", { style: "percent", maximumFractionDigits: 1 })}
              </span>
              <strong className="scenario-chip-value">{formatMoneyRounded(out.terminal, locale)}</strong>
            </div>
          ))}
        </div>
      </section>

      <details className="gl sim-year-disclosure">
        <summary>{text.yearTable}</summary>
      <section className="yr-table" role="table" aria-label={text.yearTable}>
        <div className="yr-table-head" role="row">
          <span role="columnheader">{text.year}</span>
          <span role="columnheader">{text.forecastNav}</span>
          <span role="columnheader">{allocation?(de?"Neue Einzahlungen":"Góp tương lai"):text.contributed}</span>
        </div>
        {yearRows.map((yi) => {
          const basePt = baseMap.get(yi);
          const isLast = yi === yearsForProject;
          const calYear = nowY + yi;
          return (
            <div
              key={yi}
              className="yr-row-item"
              role="row"
              style={{ fontWeight: isLast ? 700 : undefined }}
            >
              <span role="cell">
                {yi === 0 ? text.current : String(calYear)}
                {goalYearSet.has(yi) ? (
                  <small style={{ marginLeft: 4, color: "var(--primary-600)" }}>
                    {goalNameByYear.get(yi)}
                  </small>
                ) : null}
              </span>
              <span role="cell" style={{ textAlign: "center" }}>
                {basePt ? formatMoneyRounded(basePt.total, locale) : "—"}
              </span>
              <span role="cell" style={{ textAlign: "right" }}>
                {basePt ? formatMoneyRounded(basePt.contributed, locale) : "—"}
              </span>
            </div>
          );
        })}
      </section>

      <button
        type="button"
        className="show-all-btn"
        onClick={() => setShowAllYears((v) => !v)}
      >
        {showAllYears ? text.collapse : text.showAll}
      </button>
      </details>

        {allocation && <p className="sim-etf-note">{de?"Modellkapital = heutiger Startwert + künftige Einzahlungen. Gewinn/Verlust ab heute, nicht historische Depot-Rendite. Diagramm, Szenarien und Kapital bleiben vor Inflation.":"Vốn mô phỏng = giá trị đầu kỳ + khoản góp tương lai. Lãi/lỗ tính từ hôm nay, không phải lãi/lỗ lịch sử. Biểu đồ, kịch bản và vốn chưa chỉnh lạm phát."}</p>}
      </div></details>
      {!p.memberView && <details className="gl sim-disclosure" data-testid="simulation-exit-details"><summary>{de?"Plan für die Verwendung":"Kế hoạch dùng tiền"}</summary><ExitPlanSection goals={goals} locale={locale} actualBalance={exitPlanActualBalance} actualMonthly={exitPlanActualMonthly} /></details>}
      {!p.memberView && <details className="gl sim-disclosure" data-testid="simulation-ai-details"><summary>{de?"Erläuterung mit KI":"Giải thích với AI"}</summary><GeminiVaultExplainer locale={locale} goals={goals} facts={geminiFacts} /></details>}

      <div className="sim-note">{text.disclaimer}</div>

      {paramsOpen ? (
        <div className="sim-sheet-backdrop">
          <section className="sim-sheet-panel" role="dialog" aria-modal="true" aria-labelledby="sim-parameters-title">
            <div className="sheet-handle" aria-hidden="true" />
            <header className="sim-sheet-header">
              <div>
                <p className="sim-sheet-eyebrow">{text.parameters}</p>
                <h2 id="sim-parameters-title">{text.adjust}</h2>
              </div>
              <button type="button" className="sim-sheet-close" aria-label={text.close} onClick={() => setParamsOpen(false)}>×</button>
            </header>
      {(mode === "A" || mode === "C") && (
        <section className="gl sim-inputs">
          {mode === "A" && (
            <div className="inp-row">
              <label className="inp-lbl" htmlFor="sim-monthly-contribution">{text.monthly}</label>
              <input
                className="inp"
                id="sim-monthly-contribution"
                type="number"
                inputMode="decimal"
                value={monthly}
                onChange={(e) => setMonthly(e.target.value)}
                disabled={inputsLocked}
              />
            </div>
          )}
          {mode === "C" && (
            <>
              <div className="inp-row">
                <label className="inp-lbl" htmlFor="sim-target-amount">{text.target}</label>
                <input
                  className="inp"
                  id="sim-target-amount"
                  type="number"
                  inputMode="decimal"
                  value={targetAmount}
                  onChange={(e) => setTargetAmount(e.target.value)}
                  disabled={inputsLocked}
                />
              </div>
              <div className="inp-row">
                <label className="inp-lbl" htmlFor="sim-monthly-contribution">{text.monthly}</label>
                <input
                  className="inp"
                  id="sim-monthly-contribution"
                  type="number"
                  inputMode="decimal"
                  value={monthly}
                  onChange={(e) => setMonthly(e.target.value)}
                  disabled={inputsLocked}
                />
              </div>
            </>
          )}
          <div className="yr-row2">
            <div className="yr-top">
              <label className="yr-lbl" htmlFor="sim-duration">{text.duration}</label>
              <span className="yr-val">{years} {text.years}</span>
            </div>
            <input
              className="yr-slider"
              id="sim-duration"
              type="range"
              min={1}
              max={MAX_YEARS}
              value={years}
              onChange={(e) => setYears(Number(e.target.value))}
              disabled={inputsLocked || mode === "C"}
            />
          </div>
        </section>
      )}

      {mode === "B" && (
        <section className="gl sim-inputs">
          <div className="inp-row">
            <label className="inp-lbl" htmlFor="sim-target-amount">{text.want}</label>
            <input
              className="inp"
              id="sim-target-amount"
              type="number"
              inputMode="decimal"
              value={targetAmount}
              onChange={(e) => setTargetAmount(e.target.value)}
              disabled={inputsLocked}
            />
          </div>
          <div className="inp-row">
            <label className="inp-lbl" htmlFor="sim-target-year">{text.inYear}</label>
            <input
              className="inp"
              id="sim-target-year"
              type="number"
              inputMode="numeric"
              value={targetYear}
              onChange={(e) => setTargetYear(e.target.value)}
              disabled={inputsLocked}
            />
          </div>
          <p className="sh-note" style={{ margin: 0 }}>
            {text.aboutYears(yearsB, requiredMonthlyBase >= 0 ? formatMoneyRounded(requiredMonthlyBase, locale) : "—")}
          </p>
        </section>
      )}

      <section className="gl sim-inputs">
        <div className="inp-row">
          <label className="inp-lbl" htmlFor="sim-annual-return">{text.annualReturn}</label>
          <input
            className="inp"
            id="sim-annual-return"
            type="text"
            inputMode="decimal"
            value={rateInput}
            onChange={(e) => setRateInput(e.target.value)}
            disabled={inputsLocked}
          />
        </div>
        {band > 0 ? (
          <p className="sh-note" style={{ margin: 0 }}>
            {text.around} {bandPctLabel}
          </p>
        ) : null}
      </section>

      <details className="gl">
        <summary>
          {advSummary}
        </summary>
        <div style={{ marginTop: 12, display: "flex", flexDirection: "column", gap: 10 }}>
          <div className="inp-row">
            <label className="inp-lbl" htmlFor="sim-return-band">{text.range}</label>
            <input className="inp" id="sim-return-band" value={bandInput} onChange={(e) => setBandInput(e.target.value)} disabled={inputsLocked} />
          </div>
          <label className="inp-row">
            <span className="inp-lbl">{text.contributionGrowth}</span>
            <input id="sim-growth-enabled" type="checkbox" checked={growthOn} onChange={(e) => setGrowthOn(e.target.checked)} disabled={inputsLocked} />
          </label>
          {growthOn ? (
            <div className="inp-row">
              <label className="inp-lbl" htmlFor="sim-growth-percent">{text.perYear}</label>
              <input className="inp" id="sim-growth-percent" value={growthPct} onChange={(e) => setGrowthPct(e.target.value)} disabled={inputsLocked} />
            </div>
          ) : null}
          <div className="inp-row">
            <label className="inp-lbl" htmlFor="sim-initial-lump-sum">{text.initialLump}</label>
            <input className="inp" id="sim-initial-lump-sum" value={lumpSum} onChange={(e) => setLumpSum(e.target.value)} disabled={inputsLocked} />
          </div>
          <div className="inp-row">
            <label className="inp-lbl" htmlFor="sim-starting-balance">{text.startingBalance}</label>
            <input
              className="inp"
              id="sim-starting-balance"
              placeholder={String(Math.max(0, realBalance))}
              value={balanceOverride}
              onChange={(e) => setBalanceOverride(e.target.value)}
              disabled={inputsLocked}
            />
          </div>
          <label className="inp-row">
            <span className="inp-lbl">{text.purchasingPower}</span>
            <input id="sim-inflation-enabled" type="checkbox" checked={inflationOn} onChange={(e) => setInflationOn(e.target.checked)} disabled={inputsLocked} />
          </label>
          {inflationOn ? (
            <div className="inp-row">
              <label className="inp-lbl" htmlFor="sim-inflation-percent">{text.inflation}</label>
              <input className="inp" id="sim-inflation-percent" value={inflationPct} onChange={(e) => setInflationPct(e.target.value)} disabled={inputsLocked} />
            </div>
          ) : null}
          {inflationOn ? (
            <button
              type="button"
              className="show-all-btn"
              aria-pressed={showPP}
              onClick={() => setShowPP((v) => !v)}
            >
              {text.showPurchasingPower}
            </button>
          ) : null}
          {goals.length > 0 ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              {goals.filter(g=>!g.deletedAt).map((g) => (
                <button key={g.id} type="button" className="show-all-btn" onClick={() => applyYearsFromGoal(g)}>
                  {text.goal}: {g.name}{g.mode==="purchasing_power"?(de?" · Betrag zum Zieljahr":" · quy đổi tới năm mục tiêu"):""}
                </button>
              ))}
            </div>
          ) : null}
        </div>
      </details>

          </section>
        </div>
      ) : null}

      {!p.memberView && (y1Diff || y2Diff || retDiff) ? (
        <button
          type="button"
          className="sim-save-cta"
          disabled={planUnreachable || readOnly}
          onClick={openSaveConfirm}
        >
          {text.savePlan}
        </button>
      ) : null}

      {!p.memberView && matchMsg && !undoVisible ? (
        <div className="gl" style={{ padding: 12, fontSize: 13 }}>
          {text.noPlanChanges}
        </div>
      ) : null}

      {!p.memberView && undoVisible && undoSnap ? (
        <div className="gl" style={{ padding: 12, display: "flex", gap: 10, alignItems: "center" }}>
          <span style={{ fontSize: 13 }}>{undoSnap.message}</span>
          <button type="button" className="show-all-btn" onClick={() => void undoPersist()}>
            {text.undo}
          </button>
        </div>
      ) : null}

      {!p.memberView && saveOpen ? (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="sim-save-dialog-title">
          <div className="modal">
            <div className="sheet-handle" aria-hidden />
            <h2 id="sim-save-dialog-title">{text.saveDialog}</h2>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8, margin: "12px 0" }}>
              {y1Diff ? (
                <button type="button" aria-pressed={writeY1} onClick={() => setWriteY1((v) => !v)} className="show-all-btn">
                  {text.yearOne} · {formatDisplayMoney(monthlyForProjectRounded, locale)}
                </button>
              ) : null}
              {y2Diff ? (
                <button type="button" aria-pressed={writeY2} onClick={() => setWriteY2((v) => !v)} className="show-all-btn">
                  {text.fromYearTwo} · {formatDisplayMoney(monthlyForProjectRounded, locale)}
                </button>
              ) : null}
              {retDiff ? (
                <button type="button" aria-pressed={writeReturn} onClick={() => setWriteReturn((v) => !v)} className="show-all-btn">
                  {text.return} · {(baseRateNew * 100).toFixed(2)}%
                </button>
              ) : null}
            </div>
            <button type="button" disabled={selectedCount === 0} onClick={() => void confirmPersist()}>
              {saveLabel}
            </button>
            <button type="button" data-dialog-close className="secondary" onClick={() => setSaveOpen(false)}>
              {text.cancel}
            </button>
          </div>
        </div>
      ) : null}
      </div>
    </main>
  );
}
