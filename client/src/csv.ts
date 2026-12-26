// CSV parsing + column mapping for prop-firm trade-history exports and the
// user's Notion Trading Journal export. The exact Funded Room export layout
// is unknown, so mapping is heuristic with a user-correctable preview before
// anything is imported.

export type CsvTable = { headers: string[]; rows: string[][] };

export type FieldKey =
  | "externalId"
  | "symbol"
  | "direction"
  | "volume"
  | "openTime"
  | "closeTime"
  | "openPrice"
  | "closePrice"
  | "stopLoss"
  | "takeProfit"
  | "pnl"
  | "commission"
  | "swap"
  | "session"
  | "setup"
  | "mistake"
  | "logic"
  | "feel"
  | "timeframe"
  | "rr"
  | "day";

export const FIELD_LABELS: Record<FieldKey, string> = {
  externalId: "Ticket / Order ID",
  symbol: "Symbol",
  direction: "Direction (Buy/Sell)",
  volume: "Volume / Lots",
  openTime: "Open time",
  closeTime: "Close time",
  openPrice: "Open price",
  closePrice: "Close price",
  stopLoss: "Stop loss",
  takeProfit: "Take profit",
  pnl: "Profit / P&L",
  commission: "Commission",
  swap: "Swap",
  session: "Session",
  setup: "Setup",
  mistake: "Mistake",
  logic: "Logic / followed plan",
  feel: "Feel before trade",
  timeframe: "Timeframe (TF)",
  rr: "Planned R:R",
  day: "Day",
};

export const REQUIRED_FIELDS: FieldKey[] = ["symbol", "direction", "closeTime", "pnl"];

const FIELD_HINTS: Record<FieldKey, string[]> = {
  // "property" is the Notion Trading Journal row number; it becomes the
  // externalId (notion-<Property>) so re-imports dedupe.
  externalId: ["property", "ticket", "orderid", "positionid", "tradeid", "order", "id"],
  symbol: ["symbol", "pairs", "instrument", "pair", "market", "asset", "item"],
  direction: ["direction", "position", "side", "type", "buysell", "action", "positiontype"],
  volume: ["volume", "lotsize", "lots", "lot", "size", "quantity", "qty", "units"],
  openTime: ["opentime", "entrytime", "opendate", "entrydate", "opened", "entry", "open"],
  closeTime: ["closetime", "exittime", "closedate", "exitdate", "closed", "exit", "close", "time", "date"],
  openPrice: ["openprice", "entryprice", "priceopen", "openrate"],
  closePrice: ["closeprice", "exitprice", "priceclose", "closerate"],
  stopLoss: ["stoploss", "sl", "stop"],
  takeProfit: ["takeprofit", "tp", "target"],
  pnl: ["netprofit", "profit", "pnl", "pl", "netpnl", "result", "gain", "amount"],
  commission: ["commission", "fee", "fees", "charges"],
  swap: ["swap", "rollover", "financing"],
  session: ["tradesession", "session"],
  setup: ["setup"],
  mistake: ["mistake"],
  logic: ["logic"],
  feel: ["feelbeforetrade", "feel"],
  timeframe: ["timeframe", "tf"],
  rr: ["rr", "riskreward"],
  day: ["day"],
};

function normalizeHeader(h: string): string {
  return h.toLowerCase().replace(/[^a-z0-9]/g, "");
}

export function parseCsv(text: string): CsvTable {
  const clean = text.replace(/^﻿/, "");
  const firstLine = clean.split(/\r?\n/, 1)[0] ?? "";
  const counts = [",", ";", "\t"].map((d) => firstLine.split(d).length - 1);
  const delim = [",", ";", "\t"][counts.indexOf(Math.max(...counts))] ?? ",";

  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i] ?? "";
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delim) {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && clean[i + 1] === "\n") i++;
      row.push(cell);
      cell = "";
      if (row.some((c) => c.trim() !== "")) rows.push(row);
      row = [];
    } else {
      cell += ch;
    }
  }
  row.push(cell);
  if (row.some((c) => c.trim() !== "")) rows.push(row);

  const headers = (rows[0] ?? []).map((h, i) => h.trim() || `Column ${i + 1}`);
  const body = rows.slice(1).filter((r) => r.some((c) => c.trim() !== ""));
  return { headers, rows: body };
}

/** Map each journal field to a column index (or -1), best guess from headers. */
export function guessMapping(headers: string[]): Record<FieldKey, number> {
  const normalized = headers.map(normalizeHeader);
  const mapping = {} as Record<FieldKey, number>;
  const used = new Set<number>();
  const fields = Object.keys(FIELD_HINTS) as FieldKey[];
  // Exact hint matches first, then substring matches, longest hints first so
  // "closetime" wins over "close" and "netprofit" over "profit".
  for (const pass of ["exact", "contains"] as const) {
    for (const field of fields) {
      if (mapping[field] !== undefined && mapping[field] >= 0) continue;
      const hints = [...FIELD_HINTS[field]].sort((a, b) => b.length - a.length);
      let found = -1;
      for (const hint of hints) {
        // Short hints (id, sl, tp, tf, rr…) only match exactly, so e.g.
        // "platform" never maps to timeframe via the substring "tf".
        if (pass === "contains" && hint.length < 3) continue;
        const idx = normalized.findIndex(
          (h, i) => !used.has(i) && (pass === "exact" ? h === hint : h.includes(hint)),
        );
        if (idx >= 0) {
          found = idx;
          break;
        }
      }
      if (found >= 0) {
        mapping[field] = found;
        used.add(found);
      }
    }
  }
  for (const field of fields) {
    if (mapping[field] === undefined) mapping[field] = -1;
  }
  return mapping;
}

export function parseNumber(raw: string | undefined): number | null {
  if (raw === undefined) return null;
  let s = raw.trim();
  if (!s || s === "-" || s === "—") return null;
  let negative = false;
  if (/^\(.*\)$/.test(s)) {
    negative = true;
    s = s.slice(1, -1);
  }
  s = s.replace(/[$€£₹,\s]/g, "").replace(/%$/, "");
  const n = Number(s);
  if (!Number.isFinite(n)) return null;
  return negative ? -Math.abs(n) : n;
}

export function parseDirection(raw: string | undefined): "long" | "short" | null {
  if (!raw) return null;
  const s = raw.trim().toLowerCase();
  if (["buy", "long", "b", "bullish"].includes(s) || s.startsWith("buy")) return "long";
  if (["sell", "short", "s", "bearish"].includes(s) || s.startsWith("sell")) return "short";
  return null;
}

export type DatePreference = "dmy" | "mdy";

/**
 * Parse a CSV date/time. Naive times are read as the viewer's local time.
 * Handles ISO, epoch seconds/ms, and dd/mm/yyyy or mm/dd/yyyy with optional time.
 */
export function parseCsvDate(raw: string | undefined, pref: DatePreference): Date | null {
  if (!raw) return null;
  const s = raw.trim();
  if (!s) return null;

  if (/^\d{10}(\.\d+)?$/.test(s)) return new Date(Number(s) * 1000);
  if (/^\d{13}$/.test(s)) return new Date(Number(s));

  // ISO-like: 2026-12-25, 2026-12-25 19:30:00, 2026-12-25T19:30
  const iso = s.match(
    /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?/,
  );
  if (iso) {
    const [, y, mo, d, h, mi, sec] = iso;
    return new Date(
      Number(y),
      Number(mo) - 1,
      Number(d),
      Number(h ?? 0),
      Number(mi ?? 0),
      Number(sec ?? 0),
    );
  }

  // dd/mm/yyyy or mm/dd/yyyy (also - or . separators), optional time, optional am/pm
  const m = s.match(
    /^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2,4})(?:[ ,T]+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([AaPp][Mm])?)?/,
  );
  if (m) {
    const [, a, b, yRaw, hRaw, mi, sec, ampm] = m;
    const first = Number(a);
    const second = Number(b);
    let day: number;
    let month: number;
    if (first > 12 && second <= 12) {
      day = first;
      month = second;
    } else if (second > 12 && first <= 12) {
      month = first;
      day = second;
    } else if (pref === "dmy") {
      day = first;
      month = second;
    } else {
      month = first;
      day = second;
    }
    let year = Number(yRaw);
    if (year < 100) year += 2000;
    let hour = Number(hRaw ?? 0);
    if (ampm) {
      const pm = ampm.toLowerCase() === "pm";
      if (pm && hour < 12) hour += 12;
      if (!pm && hour === 12) hour = 0;
    }
    const date = new Date(year, month - 1, day, hour, Number(mi ?? 0), Number(sec ?? 0));
    return Number.isNaN(date.getTime()) ? null : date;
  }

  const fallback = new Date(s);
  return Number.isNaN(fallback.getTime()) ? null : fallback;
}

export type ParsedTrade = {
  externalId: string | null;
  symbol: string;
  direction: "long" | "short";
  volume: number | null;
  openTime: string | null;
  closeTime: string;
  openPrice: number | null;
  closePrice: number | null;
  stopLoss: number | null;
  takeProfit: number | null;
  netPnl: number;
  grossPnl: number | null;
  commission: number | null;
  swap: number | null;
  rMultiple: number | null;
  setup: string | null;
  session: string | null;
  followedPlan: boolean | null;
  mistake: string | null;
  notes: string | null;
};

/** True when the headers match the Notion Trading Journal export layout. */
export function isNotionExport(headers: string[]): boolean {
  const normalized = new Set(headers.map(normalizeHeader));
  return (
    normalized.has("property") &&
    normalized.has("tradesession") &&
    normalized.has("pairs") &&
    normalized.has("amount")
  );
}

const SESSION_NAMES: Record<string, string> = {
  NY: "New York Kill Zone",
  "NEW YORK": "New York Kill Zone",
  LONDON: "London Kill Zone",
  ASIA: "Asia",
  "NY AND LONDON": "London + New York",
  "LONDON AND NY": "London + New York",
  "LONDON NY": "London + New York",
  "NY LONDON": "London + New York",
  "ALL DAY": "All Day",
};

export function normalizeSession(raw: string | undefined): string | null {
  const s = (raw ?? "").trim();
  if (!s) return null;
  return SESSION_NAMES[s.toUpperCase()] ?? s;
}

/**
 * True when the mistake text affirmatively says the trader "followed all
 * the rules" (the journal also spells it "Follwed all the rules"). Negated
 * forms ("Not follwed all the rules", "Did not followed all the rules")
 * do not count. Such trades followed the plan, so they must never import
 * as off-plan even when the Logic column says otherwise.
 */
export function mistakeSaysFollowedAllRules(
  mistake: string | null | undefined,
): boolean {
  if (!mistake) return false;
  const re = /\b(?:followed|follwed)\s+all\s+(?:the\s+)?rules?\b/gi;
  let match: RegExpExecArray | null;
  while ((match = re.exec(mistake)) !== null) {
    const clause = mistake.slice(0, match.index).split(/[.!?\n;]/).pop() ?? "";
    const tailWords = clause
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .slice(-3)
      .map((w) => w.replace(/[^a-z']/g, ""));
    const negated = tailWords.some((w) =>
      ["not", "never", "didn't", "didnt"].includes(w),
    );
    if (!negated) return true;
  }
  return false;
}

/**
 * Setup named by the Logic column, if any: Logic mentioning the Flash
 * Strategy tags "Flash Strategy", Logic mentioning ICT tags "ICT".
 * Only fills an untagged/blank setup — an existing setup always wins.
 * Keep in sync with the same rule in server/src/actions.ts.
 */
export function logicSetupTag(logic: string): "Flash Strategy" | "ICT" | null {
  if (/\bflash\s+strategy\b/i.test(logic)) return "Flash Strategy";
  if (/\bict\b/i.test(logic)) return "ICT";
  return null;
}

export type RowResult =
  | { ok: true; trade: ParsedTrade }
  | { ok: false; reason: string };

export type ConvertOpts = {
  datePref: DatePreference;
  pnlIsNet: boolean;
  /** Notion Trading Journal export: Property becomes notion-<Property>. */
  notion?: boolean;
};

export function convertRow(
  row: string[],
  mapping: Record<FieldKey, number>,
  opts: ConvertOpts,
): RowResult {
  const get = (field: FieldKey): string | undefined => {
    const idx = mapping[field];
    return idx >= 0 ? row[idx] : undefined;
  };
  const symbol = (get("symbol") ?? "").trim().toUpperCase();
  if (!symbol) return { ok: false, reason: "Missing symbol" };
  const direction = parseDirection(get("direction"));
  if (!direction) return { ok: false, reason: `Unknown direction "${get("direction") ?? ""}"` };
  const close = parseCsvDate(get("closeTime"), opts.datePref);
  if (!close) return { ok: false, reason: `Unreadable close time "${get("closeTime") ?? ""}"` };
  const pnl = parseNumber(get("pnl"));
  if (pnl === null) return { ok: false, reason: "Missing profit/P&L" };

  const commission = parseNumber(get("commission"));
  const swap = parseNumber(get("swap"));
  // Broker exports usually report commission/swap as negative charges.
  const fees = (commission ?? 0) + (swap ?? 0);
  const netPnl = opts.pnlIsNet ? pnl : pnl + fees;
  const open = parseCsvDate(get("openTime"), opts.datePref);

  const rawId = (get("externalId") ?? "").trim();
  const externalId = !rawId
    ? null
    : opts.notion && !rawId.startsWith("notion-")
      ? `notion-${rawId}`
      : rawId;

  // Journal fields (Notion export carries these; broker exports usually don't).
  const logic = (get("logic") ?? "").trim();
  const feel = (get("feel") ?? "").trim();
  const timeframe = (get("timeframe") ?? "").trim();
  const rrRaw = (get("rr") ?? "").trim();
  const day = (get("day") ?? "").trim();
  const noteParts: string[] = [];
  if (logic) noteParts.push(`Logic: ${logic}`);
  if (feel) noteParts.push(`Feel before trade: ${feel}`);
  if (timeframe) noteParts.push(`TF: ${timeframe}`);
  if (rrRaw && rrRaw !== "-") noteParts.push(`Planned R:R ${rrRaw}`);
  if (day) noteParts.push(`Day: ${day.charAt(0).toUpperCase()}${day.slice(1).toLowerCase()}`);

  // R multiple derived from the planned R:R (win = +RR, loss = -1). The
  // planned R:R itself stays in the notes so the derivation is visible.
  let rMultiple: number | null = null;
  const rrMatch = rrRaw.match(/^1\s*:\s*([\d.]+)$/);
  if (rrMatch) {
    const planned = Number(rrMatch[1]);
    if (Number.isFinite(planned)) {
      rMultiple = netPnl > 0 ? planned : netPnl < 0 ? -1 : 0;
    }
  }

  const rawSetup = (get("setup") ?? "").trim();
  // Untagged/blank setup + Flash Strategy/ICT in Logic => use that tag.
  const setup =
    rawSetup && rawSetup.toLowerCase() !== "untagged"
      ? rawSetup
      : (logicSetupTag(logic) ?? rawSetup);
  const mistake = (get("mistake") ?? "").trim();

  return {
    ok: true,
    trade: {
      externalId,
      symbol,
      direction,
      volume: parseNumber(get("volume")),
      openTime: open ? open.toISOString() : null,
      closeTime: close.toISOString(),
      openPrice: parseNumber(get("openPrice")),
      closePrice: parseNumber(get("closePrice")),
      stopLoss: parseNumber(get("stopLoss")),
      takeProfit: parseNumber(get("takeProfit")),
      netPnl,
      grossPnl: opts.notion ? netPnl : opts.pnlIsNet ? null : pnl,
      commission,
      swap,
      rMultiple,
      setup: setup ? setup.slice(0, 80) : null,
      session: normalizeSession(get("session")),
      // A mistake note saying "followed all the rules" means the trade was
      // on-plan, whatever the Logic column recorded.
      followedPlan: mistakeSaysFollowedAllRules(mistake)
        ? true
        : logic
          ? logic.toLowerCase() === "followed setup"
          : null,
      mistake: mistake ? mistake.slice(0, 120) : null,
      notes: noteParts.length > 0 ? noteParts.join(" | ").slice(0, 4000) : null,
    },
  };
}

/**
 * Convert every row. In a Notion export the same Property number can appear
 * on two different trades; later occurrences get a -2/-3 suffix on their
 * externalId so dedupe never drops a real trade, and re-importing the same
 * file reproduces the same ids.
 */
export function convertRows(
  rows: string[][],
  mapping: Record<FieldKey, number>,
  opts: ConvertOpts,
): RowResult[] {
  const seen = new Map<string, number>();
  return rows.map((row) => {
    const result = convertRow(row, mapping, opts);
    if (result.ok && opts.notion && result.trade.externalId) {
      const base = result.trade.externalId;
      const count = (seen.get(base) ?? 0) + 1;
      seen.set(base, count);
      if (count > 1) result.trade.externalId = `${base}-${count}`;
    }
    return result;
  });
}
