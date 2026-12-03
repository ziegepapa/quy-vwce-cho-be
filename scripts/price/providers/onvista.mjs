/**
 * onvista snapshot adapter.
 *
 * Two roles:
 *   1. cross-check for the configured primary provider (original role)
 *   2. price source of last resort when the primary provider fails
 *      (PRICE-FALLBACK-001)
 *
 * Every error carries a `code` so the orchestrator can tell
 * "onvista could not be read" (degrade: keep the primary price, drop the
 * cross-check stamp) apart from "the two sources genuinely disagree"
 * (fail closed: keep the previous quote and write nothing).
 */

import { dateStringInTz, hourInTz, roundPrice, isValidAsOfDate } from "../time.mjs";
import { isTradingDate } from "../ops.mjs";

// Snapshot fields are paired: a price without an unambiguous exchange timestamp
// is not evidence of a closed-session value.
function validTimestamp(value) {
  return typeof value === "string" && /T.*(?:Z|[+-][0-9]{2}:?[0-9]{2})$/i.test(value) &&
    isValidAsOfDate(value.slice(0,10)) && Number.isFinite(Date.parse(value));
}

// Regular Xetra closing auction starts 17:30; the app waits until 18:00.
// A late retail trade (after 18:00) or an earlier intraday snapshot cannot
// establish the regular-session close. The known 2026 final session has an
// official early closing auction (14:05). Timestamp evidence is a conservative
// close-window check, not a claim of independent official-auction confirmation.
function inCloseWindow(timestamp, date, tz) {
  const parts = new Intl.DateTimeFormat("en-GB",{timeZone:tz,hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(new Date(timestamp));
  const minute = Number(parts.find(p=>p.type==="hour").value)*60 + Number(parts.find(p=>p.type==="minute").value);
  return date === "2026-12-30" ? minute >= 14*60+5 && minute < 15*60 : minute >= 17*60+30 && minute < 18*60;
}

/** onvista could not be read or aligned. Safe to continue without it. */
export const ONVISTA_UNAVAILABLE = "unavailable";
/** onvista was read fine and contradicts the primary. Never write. */
export const ONVISTA_MISMATCH = "mismatch";

export class OnvistaAdapterError extends Error {
  constructor(message, code = ONVISTA_UNAVAILABLE) {
    super(message);
    this.name = "OnvistaAdapterError";
    this.code = code;
  }
}

/**
 * @param {unknown} body
 * @param {object} instrument
 * @param {object} [cfgOverride] provider config to validate against.
 *   Defaults to instrument.crossCheckProvider so existing callers are unchanged.
 */
export function parseOnvistaSnapshot(body, instrument, cfgOverride) {
  const cfg = cfgOverride || instrument.crossCheckProvider;
  if (!cfg) {
    throw new OnvistaAdapterError(`No onvista provider config for ${instrument.isin}`);
  }
  if (!body || typeof body !== "object") {
    throw new OnvistaAdapterError("onvista: body is not an object");
  }
  const b = /** @type {any} */ (body);
  const isin = b.instrument?.isin;
  const expectedIsin = cfg.expectedIsin || instrument.isin;
  if (isin !== expectedIsin) {
    throw new OnvistaAdapterError(`onvista: ISIN mismatch ${isin}`);
  }
  const list = b.quoteList?.list;
  if (!Array.isArray(list) || !list.length) {
    throw new OnvistaAdapterError("onvista: empty quoteList");
  }
  const names = cfg.expectedMarketNames || ["Xetra"];
  const codes = cfg.expectedExchangeCodes || ["GER", "_GER"];
  const xetra = list.find(
    (q) =>
      names.includes(q?.market?.name) ||
      codes.includes(q?.market?.codeExchange) ||
      codes.includes(q?.market?.codeMarket),
  );
  if (!xetra) {
    throw new OnvistaAdapterError("onvista: no matching market quote in quoteList");
  }
  const expectedCcy = cfg.expectedCurrency || instrument.currency;
  if (xetra.isoCurrency !== expectedCcy) {
    throw new OnvistaAdapterError(`onvista: currency ${xetra.isoCurrency}`);
  }
  const last = xetra.last;
  const previousLast = xetra.previousLast;
  if (typeof last !== "number" || !Number.isFinite(last) || last <= 0) {
    throw new OnvistaAdapterError(`onvista: bad last ${last}`);
  }
  const datetimeLast = xetra.datetimeLast;
  const datetimePreviousLast = xetra.datetimePreviousLast;
  if (!validTimestamp(datetimeLast)) {
    throw new OnvistaAdapterError(
      `onvista: missing or unparseable datetimeLast ${datetimeLast}`,
    );
  }
  const hasPrev =
    validTimestamp(datetimePreviousLast) && Date.parse(datetimePreviousLast) < Date.parse(datetimeLast);
  const tz = instrument.timezone || "Europe/Berlin";
  return {
    isin,
    last: roundPrice(last),
    previousLast:
      typeof previousLast === "number" && Number.isFinite(previousLast) && previousLast > 0
        ? roundPrice(previousLast)
        : null,
    datetimeLast,
    datetimePreviousLast: hasPrev ? datetimePreviousLast : null,
    lastAsOf: dateStringInTz(new Date(datetimeLast), tz),
    previousAsOf: hasPrev ? dateStringInTz(new Date(datetimePreviousLast), tz) : null,
  };
}

/**
 * Pick the newest onvista quote that belongs to a session that already closed.
 * Same rule as selectClosedBar in the Yahoo adapter: before the local close we
 * refuse today and fall back to the previous session.
 */
export function selectOnvistaClosedQuote(snapshot, now, instrument, { strict = false, expectedDate = null } = {}) {
  const tz = instrument.timezone || "Europe/Berlin";
  const closeHour = instrument.closeHourLocal ?? 18;
  const today = dateStringInTz(now, tz);
  const allowToday = hourInTz(now, tz) >= closeHour;

  const candidates = [];
  if (snapshot.lastAsOf) {
    candidates.push({ price: snapshot.last, asOf: snapshot.lastAsOf, timestamp: snapshot.datetimeLast });
  }
  if (snapshot.previousAsOf && snapshot.previousAsOf < snapshot.lastAsOf && snapshot.previousLast != null) {
    candidates.push({ price: snapshot.previousLast, asOf: snapshot.previousAsOf, timestamp: snapshot.datetimePreviousLast });
  }
  const usable = candidates
    .filter((c) => (allowToday ? c.asOf <= today : c.asOf < today))
    .filter((c) => !expectedDate || c.asOf === expectedDate)
    .filter((c) => !strict || (validTimestamp(c.timestamp) && Date.parse(c.timestamp) <= now.getTime() &&
      isTradingDate(c.asOf) && dateStringInTz(new Date(c.timestamp),tz) === c.asOf && inCloseWindow(c.timestamp,c.asOf,tz)))
    .sort((a, b) => (a.asOf < b.asOf ? -1 : a.asOf > b.asOf ? 1 : 0));
  if (!usable.length) {
    throw new OnvistaAdapterError(
      allowToday
        ? `onvista: no verified closed quote on or before ${today}; price/time pairs ${JSON.stringify(candidates)}`
        : `onvista: before ${closeHour}:00 ${tz} and no quote strictly before ${today}`,
    );
  }
  return usable[usable.length - 1];
}

/**
 * onvista as the price source. Only reached when the configured primary
 * provider failed, so it applies the same range and staleness guards.
 */
export function parseOnvistaAsPrimary(body, now, instrument, strict = false) {
  const cfg =
    instrument.primaryProvider?.id === "onvista"
      ? instrument.primaryProvider
      : instrument.crossCheckProvider;
  const snapshot = parseOnvistaSnapshot(body, instrument, cfg);
  const closed = selectOnvistaClosedQuote(snapshot, now, instrument, { strict });

  const priceMin = instrument.priceMin ?? 1;
  const priceMax = instrument.priceMax ?? 1e6;
  if (closed.price < priceMin || closed.price > priceMax) {
    throw new OnvistaAdapterError(
      `onvista: price ${closed.price} outside ${priceMin}-${priceMax}`,
    );
  }

  const tz = instrument.timezone || "Europe/Berlin";
  const today = dateStringInTz(now, tz);
  if (closed.asOf > today) {
    throw new OnvistaAdapterError(`onvista: asOf ${closed.asOf} is in the future vs ${today}`);
  }
  const maxAgeDays = instrument.maxAsOfAgeDays ?? 7;
  const asOfMs = Date.parse(`${closed.asOf}T12:00:00+00:00`);
  const ageDays = (now.getTime() - asOfMs) / (24 * 3600 * 1000);
  if (ageDays > maxAgeDays) {
    throw new OnvistaAdapterError(
      `onvista: asOf ${closed.asOf} older than ${maxAgeDays} calendar days`,
    );
  }

  return {
    price: roundPrice(closed.price),
    asOf: closed.asOf,
    meta: {
      venue: instrument.venue,
      currency: instrument.currency,
      source: "onvista",
      tradeTimestamp: closed.timestamp,
    },
  };
}

/**
 * Cross-check primary price vs onvista same-day (or previousLast alignment).
 * Alignment and range problems are `unavailable`; a real price disagreement is
 * `mismatch` and must stop the write.
 */
export function crossCheckWithOnvista(primary, onvista, instrument, now = new Date(), strict = false) {
  let onvistaPrice = null;
  if (strict) {
    onvistaPrice = selectOnvistaClosedQuote(onvista, now, instrument, { strict:true, expectedDate:primary.asOf }).price;
  } else
  if (onvista.lastAsOf === primary.asOf) {
    onvistaPrice = onvista.last;
  } else if (
    onvista.previousAsOf &&
    onvista.previousAsOf === primary.asOf &&
    onvista.previousLast != null
  ) {
    onvistaPrice = onvista.previousLast;
  } else {
    throw new OnvistaAdapterError(
      `Cross-check: cannot align dates (primary asOf=${primary.asOf}, onvista lastAsOf=${onvista.lastAsOf}, previousAsOf=${onvista.previousAsOf})`,
      ONVISTA_UNAVAILABLE,
    );
  }
  if (onvistaPrice < instrument.priceMin || onvistaPrice > instrument.priceMax) {
    throw new OnvistaAdapterError(
      `Cross-check: onvista price ${onvistaPrice} out of range`,
      ONVISTA_UNAVAILABLE,
    );
  }
  const differencePct =
    Math.round(
      ((Math.abs(primary.price - onvistaPrice) / primary.price) * 100) * 10000,
    ) / 10000;
  const maxPct = instrument.crossCheckMaxPct ?? 2;
  if (differencePct > maxPct) {
    throw new OnvistaAdapterError(
      `Cross-check: difference ${differencePct}% > ${maxPct}% (primary=${primary.price}, onvista=${onvistaPrice})`,
      ONVISTA_MISMATCH,
    );
  }
  return { ok: true, onvistaPrice, differencePct };
}
