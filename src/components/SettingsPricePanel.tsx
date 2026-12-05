import { useCallback, useEffect, useState } from "react";
import { deleteManualQuoteForIsin, listQuoteSelectionStates, listTransactions, removeInstrumentAndQuotes, saveManualQuoteForIsin } from "../lib/db";
import type { QuoteSelectionState } from "../lib/db";
import type { Transaction } from "../lib/types";
import { validateManualQuoteDraft } from "../lib/manualQuoteDraft";
import { canRemoveFromPriceList } from "../lib/priceListRemoval";
import { useLocale } from "../lib/locale";

type Draft = { price: string; asOf: string };
function todayIso() {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}
const displayName = (state: QuoteSelectionState) => state.instrument?.ticker || state.instrument?.name || state.instrumentIsin;
const initialDraft = (state: QuoteSelectionState): Draft => ({ price: state.manual ? String(state.manual.price) : "", asOf: state.manual?.asOf ?? todayIso() });

/** Always-visible, explicit per-instrument manual entry. No automatic market requests. */
export default function SettingsPricePanel({ refreshKey, onQuotesChanged, readOnly = false }: {
  refreshKey?: number; onQuotesChanged?: () => void | Promise<void>; readOnly?: boolean;
}) {
  const { locale } = useLocale();
  const de = locale === "de";
  const text = de ? {
    aria: "Kurse und Vermögenswerte", title: "Verwendete Kurse",
    description: "Automatische Kursaktualisierung pausiert. Tragen Sie den abgelesenen Kurs und sein Datum ein. Speichern aktiviert den manuellen Kurs.",
    empty: "Noch keine Vermögenswerte. Importieren Sie zuerst Transaktionen oder ein PDF.",
    loading: "Kurse werden geladen…", loadError: "Kurse konnten nicht geladen werden.", retry: "Erneut versuchen",
    missing: "Kurs fehlt", manual: "Manuell", cached: "Gespeicherter Kurs", noManual: "Noch kein manueller Kurs gespeichert.",
    price: "Manueller Kurs", date: "Kursdatum", save: "Speichern", saving: "Wird gespeichert…",
    reset: "Eingabe zurücksetzen", clear: "Manuellen Kurs löschen", remove: "Aus Liste entfernen", confirm: "Instrument wirklich entfernen",
    invalidPrice: "Bitte einen gültigen Kurs größer als 0 eingeben.", invalidDate: "Bitte ein gültiges Kursdatum bis heute wählen.",
    saved: "Manueller Kurs gespeichert:", cleared: "Manueller Kurs gelöscht:", removed: "Instrument entfernt:",
    failed: "Änderung konnte nicht gespeichert werden.", locked: "Nur Lesen – Änderungen sind gesperrt.",
    reportNote: "Der Jahresbericht nutzt datierte manuelle Kurse, soweit sie zum Bewertungszeitpunkt passen. Pro Wertpapier wird nur der zuletzt gespeicherte manuelle Kurs gehalten.",
  } : {
    aria: "Giá và tài sản", title: "Giá đang dùng",
    description: "Đã dừng cập nhật giá tự động. Nhập giá bạn xem được và ngày của giá. Lưu sẽ kích hoạt giá thủ công.",
    empty: "Chưa có tài sản. Nhập giao dịch hoặc PDF trước.",
    loading: "Đang tải giá…", loadError: "Không tải được giá.", retry: "Thử lại",
    missing: "Thiếu giá", manual: "Thủ công", cached: "Giá đã lưu", noManual: "Chưa lưu giá thủ công.",
    price: "Giá thủ công", date: "Ngày giá", save: "Lưu", saving: "Đang lưu…",
    reset: "Đặt lại ô nhập", clear: "Xóa giá thủ công", remove: "Bỏ khỏi danh sách", confirm: "Chắc chắn bỏ mã",
    invalidPrice: "Nhập giá hợp lệ lớn hơn 0.", invalidDate: "Chọn ngày giá hợp lệ, không sau hôm nay.",
    saved: "Đã lưu giá thủ công:", cleared: "Đã xóa giá thủ công:", removed: "Đã bỏ mã:",
    failed: "Không lưu được thay đổi.", locked: "Chỉ đọc – không thể thay đổi dữ liệu.",
    reportNote: "Báo cáo năm dùng giá thủ công theo ngày định giá phù hợp. Mỗi mã chỉ lưu giá thủ công được lưu gần nhất.",
  };
  const [states, setStates] = useState<QuoteSelectionState[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [error, setError] = useState<{key:string; message:string} | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [confirmRemoveKey, setConfirmRemoveKey] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);

  const load = useCallback(async () => {
    setLoadFailed(false);
    try {
      const [nextStates, nextTransactions] = await Promise.all([listQuoteSelectionStates(), listTransactions()]);
      setStates(nextStates);
      setTransactions(nextTransactions);
    } catch {
      setLoadFailed(true);
    } finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load, refreshKey]);

  function reset(state: QuoteSelectionState) {
    setDrafts(previous => { const next = { ...previous }; delete next[state.key]; return next; });
    setConfirmRemoveKey(null);
    setError(null);
  }
  function edit(state: QuoteSelectionState, patch: Partial<Draft>) {
    setDrafts(previous => ({ ...previous, [state.key]: { ...(previous[state.key] ?? initialDraft(state)), ...patch } }));
    setError(null);
    setNote(null);
  }
  async function write(state: QuoteSelectionState, action: "save" | "clear" | "remove") {
    if (busyKey !== null || readOnly) return;
    const draft = drafts[state.key] ?? initialDraft(state);
    const checked = validateManualQuoteDraft({ isin: state.instrumentIsin, ...draft }, todayIso());
    if (action === "save" && !checked.ok) return;
    setBusyKey(state.key); setError(null); setNote(null);
    try {
      if (action === "save" && checked.ok) {
        await saveManualQuoteForIsin({instrumentIsin: checked.value.instrumentIsin, currency: state.currency,
          price: checked.value.price, asOf: checked.value.asOf, venue: state.instrument?.venue, name: state.instrument?.name});
      } else if (action === "clear") {
        await deleteManualQuoteForIsin(state.instrumentIsin, { currency: state.currency });
      } else if (action === "remove") {
        await removeInstrumentAndQuotes(state.instrumentIsin, { currency: state.currency });
      }
      await load(); reset(state);
      setNote(`${action === "save" ? text.saved : action === "clear" ? text.cleared : text.removed} ${displayName(state)}`);
      await onQuotesChanged?.();
    } catch { setError({ key: state.key, message: text.failed }); }
    finally { setBusyKey(null); }
  }
  const working = busyKey !== null || readOnly;
  const priceLabel = (price: number, currency: string) => new Intl.NumberFormat(de ? "de-DE" : "vi-VN", {
    style: "currency", currency, minimumFractionDigits: 2, maximumFractionDigits: 6,
  }).format(price);
  const dateLabel = (asOf: string) => !Number.isFinite(Date.parse(asOf + "T00:00:00Z")) ? asOf : new Intl.DateTimeFormat(de ? "de-DE" : "vi-VN", { timeZone: "UTC", day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date(asOf + "T00:00:00Z"));

  return <div className="p40-price-panel" role="tabpanel" aria-label={text.aria}>
    <section className="p40-price-inventory">
      <div className="p40-price-inventory-head"><div><h3>{text.title}</h3><p>{text.description}</p></div></div>
      {readOnly ? <p role="status">{text.locked}</p> : null}
      {note ? <p className="p40-price-status" role="status">{note}</p> : null}
      {loading ? <p role="status">{text.loading}</p> : loadFailed ? <p role="alert">{text.loadError} <button type="button" onClick={() => void load()}>{text.retry}</button></p> : states.length === 0 ? <p className="p40-price-empty">{text.empty}</p> : (
        <div className="p40-price-list">
          {states.map(state => {
            const draft = drafts[state.key] ?? initialDraft(state);
            const effective = state.effective;
            const checked = validateManualQuoteDraft({ isin: state.instrumentIsin, ...draft }, todayIso());
            const removal = canRemoveFromPriceList({ isin: state.instrumentIsin, transactions });
            const name = displayName(state);
            return <section className="p40-price-item open" key={state.key} aria-label={name} data-testid={`manual-price-${state.instrumentIsin}`}>
              <div className="p40-price-row">
                <span className="p40-price-name"><strong>{name}</strong><small>{state.instrumentIsin}</small></span>
                <span className="p40-price-value" data-testid="effective-price">
                  <strong>{effective ? priceLabel(effective.price, state.currency) : text.missing}</strong>
                  {effective ? <small>{effective.source === "manual" ? text.manual : text.cached} · {dateLabel(effective.asOf)}</small> : null}
                </span>
              </div>
              <form className="p40-price-editor" onSubmit={event => { event.preventDefault(); void write(state, "save"); }}>
                {!state.manual ? <p className="p40-price-hint">{text.noManual}</p> : null}
                <div className="p40-price-fields">
                  <label className="p40-price-field"><span>{text.price} ({state.currency})</span><input inputMode="decimal" value={draft.price} disabled={working} placeholder={de ? "z. B. 4,25" : "VD: 4,25"} onChange={event => edit(state, { price: event.target.value })} /></label>
                  <label className="p40-price-field"><span>{text.date}</span><input type="date" value={draft.asOf} max={todayIso()} disabled={working} onChange={event => edit(state, { asOf: event.target.value })} /></label>
                </div>
                {!checked.ok ? <p className="p40-price-form-note">{checked.reason === "date" || checked.reason === "future" ? text.invalidDate : text.invalidPrice}</p> : null}
                {error?.key === state.key ? <p className="p40-price-error" role="alert">{error.message}</p> : null}
                <div className="p40-price-editor-actions">
                  <button type="submit" className="p40-price-primary" disabled={working || !checked.ok}>{busyKey === state.key ? text.saving : text.save}</button>
                  {drafts[state.key] ? <button type="button" className="p40-price-secondary" disabled={working} onClick={() => reset(state)}>{text.reset}</button> : null}
                  {state.manual ? <button type="button" className="p40-price-danger" disabled={working} onClick={() => void write(state, "clear")}>{text.clear}</button> : null}
                  {removal.ok ? <button type="button" className="p40-price-danger" disabled={working} onClick={() => confirmRemoveKey === state.key ? void write(state, "remove") : setConfirmRemoveKey(state.key)}>{confirmRemoveKey === state.key ? text.confirm : text.remove}</button> : null}
                  {confirmRemoveKey === state.key ? <button type="button" className="p40-price-secondary" disabled={working} onClick={() => setConfirmRemoveKey(null)}>{de ? "Abbrechen" : "Hủy"}</button> : null}
                </div>
              </form>
            </section>;
          })}
        </div>
      )}
      <p className="p40-price-hint">{text.reportNote}</p>
    </section>
  </div>;
}
