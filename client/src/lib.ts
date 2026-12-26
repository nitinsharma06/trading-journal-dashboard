import type { ApiResponse } from "./api";
import type { api } from "./api";

export type State = ApiResponse<typeof api, "getState">;
export type Trade = State["trades"][number];
export type Settings = State["settings"];

export const SETUPS = [
  "Turtle Soup",
  "MSS",
  "FVG Retest",
  "TTP",
  "Reversal",
  "Trend Following",
  "Flash Strategy",
  "ICT",
  "Supply Demand and Liq",
  "Price Action",
];

export const SESSIONS = [
  "London Kill Zone",
  "New York Kill Zone",
  "London + New York",
  "Asia",
  "London Close",
  "Other",
];

export const BIASES = ["Bullish", "Bearish", "Neutral"];

export const MISTAKES = [
  "FOMO",
  "Early entry",
  "No confirmation",
  "HTF ignored",
  "Against bias",
  "News",
  "Gambling",
  "Follwed all the rules",
];

export const FEELS = ["Calm", "Doubt", "Desperate", "Confident", "Fearful"];

export const CHECKLIST_ITEMS = [
  { key: "htf", label: "HTF bias marked" },
  { key: "confirmation", label: "Confirmation candle closed" },
  { key: "news", label: "News checked" },
  { key: "calm", label: "Feel = Calm" },
  { key: "lot", label: "Lot within plan" },
] as const;

export type ChecklistKey = (typeof CHECKLIST_ITEMS)[number]["key"];

/** Display grouping only — raw stored values and P&L are never changed. */
export function canonicalSymbol(symbol: string): string {
  const s = symbol.trim().toUpperCase();
  return s === "BTC" ? "BTCUSD" : s;
}

export function canonicalSession(session: string | null): string | null {
  if (!session) return null;
  const s = session.trim();
  const lower = s.toLowerCase();
  const hasLondon = lower.includes("london");
  const hasNy =
    lower.includes("new york") || /\bny\b/.test(lower) || lower.includes("newyork");
  if (hasLondon && hasNy) return "London + New York";
  if (lower === "london") return "London Kill Zone";
  if (lower === "ny" || lower === "new york") return "New York Kill Zone";
  if (lower === "asia" || lower === "asian") return "Asia";
  return s;
}

export function canonicalSetup(setup: string | null): string | null {
  if (!setup) return null;
  const match = SETUPS.find((s) => s.toLowerCase() === setup.trim().toLowerCase());
  return match ?? setup.trim();
}

/** Feel tag if set; otherwise parsed from merged Notion notes. */
export function tradeFeel(t: Trade): string | null {
  if (t.feel) return t.feel;
  const m = t.notes?.match(/Feel before trade:\s*([^|]+)/i);
  if (!m?.[1]) return null;
  const raw = m[1].trim();
  const match = FEELS.find((f) => f.toLowerCase() === raw.toLowerCase());
  return match ?? raw;
}

export function money(value: number, currency: string, signed = false): string {
  const abs = Math.abs(value);
  const formatted = new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: currency || "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(abs);
  if (value < 0) return `−${formatted}`;
  return signed && value > 0 ? `+${formatted}` : formatted;
}

export function pct(value: number | null, digits = 1): string {
  if (value === null || !Number.isFinite(value)) return "—";
  return `${value.toFixed(digits)}%`;
}

export function num(value: number | null | undefined, digits = 2): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  return value.toLocaleString("en-US", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

/**
 * R:R display: the stored R multiple shown as a positive ratio — 2 →
 * "1:2", 1.5 → "1:1.5", 0.8 → "1:0.8", and a −1R loss also → "1:1"
 * (magnitude only; the win/loss sign lives in the result/P&L, never in
 * the ratio). Trailing zeros are trimmed; unknown stays "—". Display
 * only — the stored value keeps its sign for calculations.
 */
export function formatRR(
  value: number | null | undefined,
  maxDigits = 2,
): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return "—";
  }
  const rounded = Number(Math.abs(value).toFixed(maxDigits));
  return `1:${rounded}`;
}

/**
 * Parse an R:R editor entry back to an R multiple magnitude. Accepts
 * the ratio form ("1:2"), a plain multiple ("2"), or a trailing-R form
 * ("2R"); a typed minus is tolerated and dropped, since R:R is entered
 * as a positive ratio. Blank or unreadable → null (auto from SL). The
 * caller applies the stored sign from the trade's result.
 */
export function parseRRInput(raw: string): number | null {
  const text = raw.trim();
  if (!text) return null;
  const ratio = text.match(/^(-?\d+(?:\.\d+)?)\s*:\s*(-?\d+(?:\.\d+)?)$/);
  if (ratio?.[1] && ratio[2]) {
    const risk = Number(ratio[1]);
    const reward = Number(ratio[2]);
    return risk !== 0 && Number.isFinite(reward / risk)
      ? Math.abs(reward / risk)
      : null;
  }
  const plain = Number(text.replace(/[rR]$/, ""));
  return Number.isFinite(plain) ? Math.abs(plain) : null;
}

export function dateKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function fmtDateTime(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

export function fmtDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

/** R multiple: manual override wins; otherwise derive from entry/SL/exit. */
export function tradeR(t: Trade): number | null {
  if (t.rMultiple !== null) return t.rMultiple;
  if (t.openPrice === null || t.closePrice === null || t.stopLoss === null) return null;
  const risk = t.direction === "long" ? t.openPrice - t.stopLoss : t.stopLoss - t.openPrice;
  if (risk <= 0) return null;
  const move =
    t.direction === "long" ? t.closePrice - t.openPrice : t.openPrice - t.closePrice;
  return move / risk;
}

export type Stats = {
  count: number;
  wins: number;
  losses: number;
  breakeven: number;
  netPnl: number;
  grossProfit: number;
  grossLoss: number;
  winRate: number | null;
  profitFactor: number | null;
  avgWin: number | null;
  avgLoss: number | null;
  expectancy: number | null;
  avgR: number | null;
  rCount: number;
  bestTrade: Trade | null;
  worstTrade: Trade | null;
  maxDrawdown: number;
  currentStreak: { type: "W" | "L" | "—"; length: number };
  planAdherence: number | null;
  planCount: number;
};

export function computeStats(trades: Trade[]): Stats {
  const sorted = [...trades].sort(
    (a, b) => new Date(a.closeTime).getTime() - new Date(b.closeTime).getTime(),
  );
  let netPnl = 0;
  let grossProfit = 0;
  let grossLoss = 0;
  let wins = 0;
  let losses = 0;
  let breakeven = 0;
  let rSum = 0;
  let rCount = 0;
  let best: Trade | null = null;
  let worst: Trade | null = null;
  let equity = 0;
  let peak = 0;
  let maxDrawdown = 0;
  let planYes = 0;
  let planCount = 0;

  for (const t of sorted) {
    netPnl += t.netPnl;
    if (t.netPnl > 0) {
      wins++;
      grossProfit += t.netPnl;
    } else if (t.netPnl < 0) {
      losses++;
      grossLoss += Math.abs(t.netPnl);
    } else {
      breakeven++;
    }
    const r = tradeR(t);
    if (r !== null) {
      rSum += r;
      rCount++;
    }
    if (!best || t.netPnl > best.netPnl) best = t;
    if (!worst || t.netPnl < worst.netPnl) worst = t;
    equity += t.netPnl;
    peak = Math.max(peak, equity);
    maxDrawdown = Math.max(maxDrawdown, peak - equity);
    if (t.followedPlan !== null) {
      planCount++;
      if (t.followedPlan) planYes++;
    }
  }

  let streakType: "W" | "L" | "—" = "—";
  let streakLength = 0;
  for (let i = sorted.length - 1; i >= 0; i--) {
    const t = sorted[i];
    if (!t || t.netPnl === 0) break;
    const type = t.netPnl > 0 ? "W" : "L";
    if (streakType === "—") streakType = type;
    if (type !== streakType) break;
    streakLength++;
  }

  return {
    count: sorted.length,
    wins,
    losses,
    breakeven,
    netPnl,
    grossProfit,
    grossLoss,
    winRate: wins + losses > 0 ? (wins / (wins + losses)) * 100 : null,
    profitFactor: grossLoss > 0 ? grossProfit / grossLoss : null,
    avgWin: wins > 0 ? grossProfit / wins : null,
    avgLoss: losses > 0 ? -grossLoss / losses : null,
    expectancy: sorted.length > 0 ? netPnl / sorted.length : null,
    avgR: rCount > 0 ? rSum / rCount : null,
    rCount,
    bestTrade: best,
    worstTrade: worst,
    maxDrawdown,
    currentStreak: { type: streakType, length: streakLength },
    planAdherence: planCount > 0 ? (planYes / planCount) * 100 : null,
    planCount,
  };
}

export type BreakdownRow = {
  label: string;
  count: number;
  wins: number;
  losses: number;
  netPnl: number;
  winRate: number | null;
  profitFactor: number | null;
  avgR: number | null;
};

export function breakdown(trades: Trade[], key: (t: Trade) => string | null): BreakdownRow[] {
  const groups = new Map<string, Trade[]>();
  for (const t of trades) {
    const label = key(t) ?? "Untagged";
    const arr = groups.get(label) ?? [];
    arr.push(t);
    groups.set(label, arr);
  }
  return [...groups.entries()]
    .map(([label, ts]) => {
      const s = computeStats(ts);
      return {
        label,
        count: s.count,
        wins: s.wins,
        losses: s.losses,
        netPnl: s.netPnl,
        winRate: s.winRate,
        profitFactor: s.profitFactor,
        avgR: s.avgR,
      };
    })
    .sort((a, b) => b.netPnl - a.netPnl);
}

export type DailyPnlEntry = {
  net: number;
  count: number;
  wins: number;
  losses: number;
  breakeven: number;
};

export function dailyPnl(trades: Trade[]): Map<string, DailyPnlEntry> {
  const map = new Map<string, DailyPnlEntry>();
  for (const t of trades) {
    const k = dateKey(new Date(t.closeTime));
    const cur = map.get(k) ?? { net: 0, count: 0, wins: 0, losses: 0, breakeven: 0 };
    cur.net += t.netPnl;
    cur.count++;
    if (t.netPnl > 0) cur.wins++;
    else if (t.netPnl < 0) cur.losses++;
    else cur.breakeven++;
    map.set(k, cur);
  }
  return map;
}
