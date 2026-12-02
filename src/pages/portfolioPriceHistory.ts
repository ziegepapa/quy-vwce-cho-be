import type { BriefingPricePoint } from "./dailyBriefing";
import { VWCE_ISIN, VALL_ISIN } from "../lib/types";
export function priceHistoryUrl(isin: string): string {
  const baseUrl = import.meta.env.BASE_URL as string | undefined;
  const base = baseUrl && baseUrl.endsWith("/") ? baseUrl : `${baseUrl || "/"}/`;
  return `${base}data/price-history/${isin}.json`;
}

export function readPriceHistory(payload: unknown, isin: string): BriefingPricePoint[] {
  if (!payload || typeof payload !== "object") return [];
  const series = payload as { isin?: unknown; currency?: unknown; points?: unknown };
  if (series.isin !== isin || series.currency !== "EUR") return [];
  const raw = series.points;
  if (!Array.isArray(raw)) return [];
  const valid = raw
    .filter(
      (row): row is { date: string; price: number } =>
        !!row &&
        typeof row === "object" &&
        typeof (row as { date?: unknown }).date === "string" &&
        /^\d{4}-\d{2}-\d{2}$/.test((row as { date: string }).date) &&
        Number.isFinite((row as { price?: unknown }).price) &&
        (row as { price: number }).price > 0,
    )
    .map((row) => ({ date: row.date, price: row.price as number }))
    .sort((a, b) => a.date.localeCompare(b.date));
  const byDate = new Map<string, BriefingPricePoint>();
  for (const point of valid) byDate.set(point.date, point);
  return [...byDate.values()];
}

export async function loadPriceHistories() {
  const entries = await Promise.all([VWCE_ISIN, VALL_ISIN].map(async isin => {
    try { const r = await fetch(priceHistoryUrl(isin), { cache: "no-store" }); return [isin, r.ok ? readPriceHistory(await r.json(), isin) : []] as const; }
    catch { return [isin, [] as BriefingPricePoint[]] as const; }
  }));
  return new Map(entries);
}
