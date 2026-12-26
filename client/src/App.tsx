import { Fragment, useEffect, useMemo, useRef, useState, type ChangeEvent, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Area,
  AreaChart,
  Bar,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  PolarAngleAxis,
  PolarGrid,
  PolarRadiusAxis,
  Radar,
  RadarChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  CalendarDays,
  Check,
  ClipboardCheck,
  ChevronLeft,
  ChevronRight,
  Download,
  FileSpreadsheet,
  ImagePlus,
  LayoutDashboard,
  Moon,
  NotebookPen,
  Plus,
  Settings as SettingsIcon,
  ShieldAlert,
  Sparkles,
  Sun,
  Target,
  Trash2,
  TrendingDown,
  TrendingUp,
  Upload,
  X,
} from "lucide-react";
import { api } from "./api";
import { CoachView, TodayVerdictStrip, type CoachMessage } from "./Coach";

import {
  BIASES,
  CHECKLIST_ITEMS,
  FEELS,
  MISTAKES,
  SESSIONS,
  SETUPS,
  breakdown,
  canonicalSession,
  canonicalSetup,
  canonicalSymbol,
  computeStats,
  dailyPnl,
  dateKey,
  fmtDate,
  fmtDateTime,
  formatRR,
  money,
  num,
  parseRRInput,
  pct,
  tradeFeel,
  tradeR,
  type DailyPnlEntry,
  type Settings,
  type Stats,
  type Trade,
} from "./lib";
import {
  FIELD_LABELS,
  REQUIRED_FIELDS,
  convertRows,
  guessMapping,
  isNotionExport,
  parseCsv,
  type CsvTable,
  type DatePreference,
  type FieldKey,
} from "./csv";

type View = "overview" | "trades" | "coach" | "import" | "settings";
type RangeKey = "all" | "today" | "week" | "month" | "30d";

type Filters = {
  range: RangeKey;
  symbol: string;
  setup: string;
  session: string;
  result: string;
  date: string | null;
};

const DEFAULT_FILTERS: Filters = {
  range: "all",
  symbol: "all",
  setup: "all",
  session: "all",
  result: "all",
  date: null,
};

function filtersActive(f: Filters): boolean {
  return (
    f.range !== "all" ||
    f.symbol !== "all" ||
    f.setup !== "all" ||
    f.session !== "all" ||
    f.result !== "all" ||
    f.date !== null
  );
}

function applyFilters(trades: Trade[], f: Filters): Trade[] {
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const monday = new Date(startOfToday);
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const thirtyAgo = new Date(startOfToday.getTime() - 29 * 86400000);
  return trades.filter((t) => {
    const close = new Date(t.closeTime);
    if (f.date && dateKey(close) !== f.date) return false;
    if (f.range === "today" && close < startOfToday) return false;
    if (f.range === "week" && close < monday) return false;
    if (f.range === "month" && close < monthStart) return false;
    if (f.range === "30d" && close < thirtyAgo) return false;
    if (f.symbol !== "all" && canonicalSymbol(t.symbol) !== f.symbol) return false;
    if (f.setup !== "all" && (canonicalSetup(t.setup) ?? "Untagged") !== f.setup) return false;
    if (f.session !== "all" && (canonicalSession(t.session) ?? "Untagged") !== f.session)
      return false;
    if (f.result === "win" && t.netPnl <= 0) return false;
    if (f.result === "loss" && t.netPnl >= 0) return false;
    if (f.result === "untagged" && t.setup && t.session) return false;
    return true;
  });
}

export function App() {
  const queryClient = useQueryClient();
  const state = useQuery({ queryKey: ["state"], queryFn: () => api.getState({}) });
  const [view, setView] = useState<View>("overview");
  const [filters, setFilters] = useState<Filters>(DEFAULT_FILTERS);
  const [sheet, setSheet] = useState<Trade | "new" | null>(null);
  const [coachMessages, setCoachMessages] = useState<CoachMessage[]>([]);
  const [notice, setNotice] = useState("");
  const [theme, setTheme] = useState<"light" | "dark">(() => {
    try {
      return window.localStorage.getItem("trading-journal-theme") === "dark"
        ? "dark"
        : "light";
    } catch {
      return "light";
    }
  });

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      window.localStorage.setItem("trading-journal-theme", theme);
    } catch {
      // Theme still applies for this session if storage is unavailable.
    }
  }, [theme]);

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["state"] });
  const showNotice = (msg: string) => {
    setNotice(msg);
    window.setTimeout(() => setNotice(""), 5000);
  };

  if (state.isPending) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--bg)] text-[var(--dim)]">
        <div className="aurora" aria-hidden="true" />
        <span className="relative z-10">Loading your journal…</span>
      </div>
    );
  }
  if (state.error || !state.data) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-[var(--bg)] px-6 text-center">
        <div className="aurora" aria-hidden="true" />
        <p className="relative z-10 text-[var(--text)]">Couldn&apos;t load your journal.</p>
        <button
          type="button"
          onClick={() => state.refetch()}
          className="relative z-10 rounded-lg bg-[var(--accent)] px-4 py-2 font-semibold text-[var(--on-accent)]"
        >
          Retry
        </button>
      </div>
    );
  }

  const { settings, trades, imports } = state.data;
  const filtered = applyFilters(trades, filters);
  const totalNet = trades.reduce((sum, t) => sum + t.netPnl, 0);
  const balance =
    settings.startingBalance !== null ? settings.startingBalance + totalNet : null;

  const tabs: { key: View; label: string; icon: ReactNode }[] = [
    { key: "overview", label: "Overview", icon: <LayoutDashboard size={18} /> },
    { key: "trades", label: "Trades", icon: <NotebookPen size={18} /> },
    { key: "coach", label: "Duke", icon: <Sparkles size={18} /> },
    { key: "import", label: "Sync CSV", icon: <Upload size={18} /> },
    { key: "settings", label: "Account", icon: <SettingsIcon size={18} /> },
  ];

  return (
    <div className="min-h-screen text-[var(--text)]">
      <div className="aurora" aria-hidden="true" />
      <header className="sticky top-0 z-30 border-b border-[var(--border)] bg-[var(--bg)]/70 pt-safe backdrop-blur-xl">
        <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-3">
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-bold tracking-tight">
              {settings.firmName}
              {settings.accountLabel ? (
                <span className="font-medium text-[var(--dim)]"> · {settings.accountLabel}</span>
              ) : null}
            </p>
            <p className="num text-xs text-[var(--dim)]">
              {balance !== null
                ? `Balance ${money(balance, settings.currency)}`
                : `Net P&L ${money(totalNet, settings.currency, true)}`}
              {" · "}
              {trades.length} trades
            </p>
          </div>
          <button
            type="button"
            onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
            aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
            aria-pressed={theme === "dark"}
            title={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
            className="flex min-h-11 shrink-0 items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm font-semibold text-[var(--highlight)] shadow-[var(--shadow-card)]"
          >
            {theme === "dark" ? <Sun size={17} /> : <Moon size={17} />}
            <span>{theme === "dark" ? "Light" : "Dark"}</span>
          </button>
          <button
            type="button"
            onClick={() => setSheet("new")}
            aria-label="Add trade"
            className="flex min-h-11 shrink-0 items-center gap-1.5 rounded-lg bg-[var(--ink)] px-3 py-2 text-sm font-semibold text-[var(--on-ink)] shadow-[var(--shadow-card)]"
          >
            <Plus size={16} /> <span className="hidden min-[480px]:inline">Trade</span>
          </button>
          <button
            type="button"
            onClick={() => setView("import")}
            aria-label="Sync CSV"
            className="flex min-h-11 shrink-0 items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3 py-2 text-sm font-bold text-[var(--on-accent)]"
          >
            <Upload size={16} /> <span className="hidden min-[480px]:inline">Sync CSV</span>
          </button>
        </div>
        <nav aria-label="Journal sections" className="mx-auto hidden max-w-6xl gap-1 px-4 pb-2 sm:flex">
          {tabs.map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setView(tab.key)}
              aria-current={view === tab.key ? "page" : undefined}
              className={`flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold ${
                view === tab.key
                  ? "bg-[var(--surface-2)] text-[var(--highlight)]"
                  : "text-[var(--dim)]"
              }`}
            >
              {tab.icon}
              {tab.label}
            </button>
          ))}
        </nav>
      </header>

      <main className="relative z-10 mx-auto max-w-6xl px-4 pb-28 pt-4 sm:pb-10">
        {(view === "overview" || view === "trades") && trades.length > 0 && (
          <FilterBar
            trades={trades}
            filters={filters}
            onChange={setFilters}
          />
        )}

        {view === "overview" &&
          (trades.length === 0 ? (
            <EmptyState
              onImport={() => setView("import")}
              onAdd={() => setSheet("new")}
              onSettings={() => setView("settings")}
              hasAccount={settings.startingBalance !== null}
            />
          ) : (
            <Overview
              settings={settings}
              allTrades={trades}
              trades={filtered}
              filteredActive={filtersActive(filters)}
              onPickDate={(date) => {
                setFilters({ ...DEFAULT_FILTERS, date });
                setView("trades");
              }}
              onOpenTrade={setSheet}
            />
          ))}

        {view === "trades" && (
          <TradeList
            trades={[...filtered].reverse()}
            currency={settings.currency}
            totalCount={trades.length}
            onOpen={setSheet}
            onImport={() => setView("import")}
            onDeleted={(msg) => {
              invalidate();
              showNotice(msg);
            }}
            onError={showNotice}
          />
        )}

        {view === "coach" && (
          <CoachView
            trades={trades}
            settings={settings}
            messages={coachMessages}
            onMessages={setCoachMessages}
          />
        )}

        {view === "import" && (
          <ImportView
            imports={imports}
            onDone={(msg) => {
              invalidate();
              showNotice(msg);
              setView("overview");
            }}
            onError={showNotice}
          />
        )}

        {view === "settings" && (
          <SettingsView
            key={JSON.stringify(settings)}
            settings={settings}
            trades={trades}
            onSaved={(msg) => {
              invalidate();
              showNotice(msg);
            }}
            onError={showNotice}
          />
        )}
      </main>

      <nav
        aria-label="Journal sections"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-[var(--border)] bg-[var(--surface)] pb-safe backdrop-blur-xl sm:hidden"
      >
        <div className="grid grid-cols-5">
          {tabs.map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setView(tab.key)}
              aria-current={view === tab.key ? "page" : undefined}
              className={`flex flex-col items-center gap-0.5 py-2 text-[11px] font-semibold ${
                view === tab.key ? "text-[var(--highlight)]" : "text-[var(--dim)]"
              }`}
            >
              {tab.icon}
              {tab.label}
            </button>
          ))}
        </div>
      </nav>

      {view !== "coach" && sheet === null && (
        <button
          type="button"
          onClick={() => setView("coach")}
          aria-label="Open Duke, your AI trading coach"
          className="fixed bottom-safe-offset-24 right-4 z-30 flex min-h-11 items-center gap-1.5 rounded-full bg-[var(--accent)] px-4 py-2.5 text-sm font-bold text-[var(--on-accent)] shadow-[var(--shadow-pop)] sm:bottom-6"
        >
          <Sparkles size={17} /> Duke
        </button>
      )}

      {notice && (
        <div
          role="status"
          className="fixed inset-x-4 bottom-24 z-40 mx-auto max-w-md rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-4 py-3 text-sm font-medium shadow-lg sm:bottom-6"
        >
          {notice}
        </div>
      )}

      {sheet !== null && (
        <TradeSheet
          key={sheet === "new" ? "new" : sheet.id}
          trade={sheet === "new" ? null : sheet}
          currency={settings.currency}
          settings={settings}
          allTrades={trades}
          onClose={() => setSheet(null)}
          onSaved={(msg) => {
            invalidate();
            setSheet(null);
            showNotice(msg);
          }}
          onError={showNotice}
          onChanged={invalidate}
        />
      )}
    </div>
  );
}

function EmptyState(props: {
  onImport: () => void;
  onAdd: () => void;
  onSettings: () => void;
  hasAccount: boolean;
}) {
  return (
    <section className="mx-auto max-w-xl py-10 text-center">
      <FileSpreadsheet className="mx-auto text-[var(--highlight)]" size={44} />
      <h1 className="mt-4 text-2xl font-extrabold tracking-tight">
        Sync your Funded Room trades
      </h1>
      <p className="mt-2 text-sm leading-6 text-[var(--dim)]">
        Export your trade history as CSV from The Funded Room dashboard, drop it here, and
        your equity curve, drawdown headroom, win rate and setup-by-setup performance are
        calculated for you. Re-importing the same file is safe — duplicates are skipped.
      </p>
      <div className="mt-6 flex flex-col gap-2 sm:flex-row sm:justify-center">
        <button
          type="button"
          onClick={props.onImport}
          className="rounded-lg bg-[var(--accent)] px-5 py-3 font-bold text-[var(--on-accent)]"
        >
          Import CSV export
        </button>
        <button
          type="button"
          onClick={props.onAdd}
          className="rounded-lg border border-[var(--border)] bg-[var(--surface)] shadow-[var(--shadow-card)] px-5 py-3 font-semibold"
        >
          Add a trade manually
        </button>
      </div>
      {!props.hasAccount && (
        <button
          type="button"
          onClick={props.onSettings}
          className="mt-4 text-sm font-semibold text-[var(--highlight)] underline underline-offset-4"
        >
          First, set your account size and drawdown limits
        </button>
      )}
    </section>
  );
}

function FilterBar(props: {
  trades: Trade[];
  filters: Filters;
  onChange: (f: Filters) => void;
}) {
  const { filters, onChange } = props;
  const symbols = [...new Set(props.trades.map((t) => canonicalSymbol(t.symbol)))].sort();
  // Presets plus whatever values the trades actually carry (e.g. merged
  // Notion setups like Flash Strategy and sessions like London + New York).
  const setupOptions = [
    ...SETUPS,
    ...[...new Set(props.trades.map((t) => canonicalSetup(t.setup)).filter((s): s is string => !!s))]
      .filter((s) => !SETUPS.includes(s))
      .sort(),
    "Untagged",
  ];
  const sessionOptions = [
    ...SESSIONS,
    ...[...new Set(props.trades.map((t) => canonicalSession(t.session)).filter((s): s is string => !!s))]
      .filter((s) => !SESSIONS.includes(s))
      .sort(),
    "Untagged",
  ];
  const ranges: { key: RangeKey; label: string }[] = [
    { key: "all", label: "All time" },
    { key: "today", label: "Today" },
    { key: "week", label: "This week" },
    { key: "month", label: "This month" },
    { key: "30d", label: "30 days" },
  ];
  const selectClass =
    "rounded-lg border border-[var(--border)] bg-[var(--surface)] shadow-[var(--shadow-card)] px-2 py-2 text-sm font-medium";
  return (
    <section aria-label="Filters" className="mb-4">
      <div className="flex flex-wrap gap-1.5">
        {ranges.map((r) => (
          <button
            key={r.key}
            type="button"
            onClick={() => onChange({ ...filters, range: r.key, date: null })}
            aria-pressed={filters.range === r.key && !filters.date}
            className={`rounded-full px-3 py-1.5 text-sm font-semibold ${
              filters.range === r.key && !filters.date
                ? "bg-[var(--accent)] text-[var(--on-accent)]"
                : "border border-[var(--border)] bg-[var(--surface)] shadow-[var(--shadow-card)] text-[var(--dim)]"
            }`}
          >
            {r.label}
          </button>
        ))}
        {filters.date && (
          <button
            type="button"
            onClick={() => onChange({ ...filters, date: null })}
            className="flex items-center gap-1 rounded-full bg-[var(--accent)] px-3 py-1.5 text-sm font-semibold text-[var(--on-accent)]"
          >
            {filters.date} <X size={14} />
          </button>
        )}
      </div>
      <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
        <label className="flex flex-col gap-1 text-xs font-semibold text-[var(--dim)]">
          Symbol
          <select
            aria-label="Filter by symbol"
            className={selectClass}
            value={filters.symbol}
            onChange={(e) => onChange({ ...filters, symbol: e.target.value })}
          >
            <option value="all">All symbols</option>
            {symbols.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs font-semibold text-[var(--dim)]">
          Setup
          <select
            aria-label="Filter by setup"
            className={selectClass}
            value={filters.setup}
            onChange={(e) => onChange({ ...filters, setup: e.target.value })}
          >
            <option value="all">All setups</option>
            {setupOptions.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs font-semibold text-[var(--dim)]">
          Session
          <select
            aria-label="Filter by session"
            className={selectClass}
            value={filters.session}
            onChange={(e) => onChange({ ...filters, session: e.target.value })}
          >
            <option value="all">All sessions</option>
            {sessionOptions.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs font-semibold text-[var(--dim)]">
          Result
          <select
            aria-label="Filter by result"
            className={selectClass}
            value={filters.result}
            onChange={(e) => onChange({ ...filters, result: e.target.value })}
          >
            <option value="all">All results</option>
            <option value="win">Wins</option>
            <option value="loss">Losses</option>
            <option value="untagged">Needs journaling</option>
          </select>
        </label>
      </div>
    </section>
  );
}

function pnlClass(value: number): string {
  return value > 0
    ? "text-[var(--win)]"
    : value < 0
      ? "text-[var(--loss)]"
      : "text-[var(--dim)]";
}

function Panel(props: { title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-[var(--shadow-card)] p-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="text-sm font-bold uppercase tracking-wide text-[var(--dim)]">
          {props.title}
        </h2>
        {props.action}
      </div>
      {props.children}
    </section>
  );
}

/**
 * Subtle numbered heading for each Overview group, so the top-to-bottom
 * trader workflow order (today first, extremes last) reads at a glance.
 */
function OverviewSection(props: { number: number; title: string; hint: string }) {
  return (
    <div className="flex items-center gap-2.5 px-0.5">
      <span
        aria-hidden
        className="num flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--accent)] text-xs font-extrabold text-[var(--on-accent)]"
      >
        {props.number}
      </span>
      <div className="min-w-0">
        <h2 className="text-base font-extrabold leading-5 tracking-tight">{props.title}</h2>
        <p className="text-xs leading-4 text-[var(--dim)]">{props.hint}</p>
      </div>
    </div>
  );
}

type RadarAxis = {
  axis: string;
  /** 0–100 score actually plotted; missing data plots at the centre. */
  score: number;
  /** The real value, shown on the axis label and in the tooltip. */
  actual: string;
  detail: string;
  scale: string;
};

/**
 * The one radar in the journal: a Trader profile in Headline numbers.
 * Six headline measures on a shared 0–100 scale, computed from the same
 * (possibly filtered) trades as the KPI tiles beside it. Percentage axes
 * plot as-is; profit factor and average R:R reach the outer ring at
 * 2.0 / 1:2 and are capped there, with the true value still labelled.
 */
function TraderProfileRadar(props: {
  trades: Trade[];
  stats: Stats;
  daily: Map<string, DailyPnlEntry>;
  currency: string;
  filteredActive: boolean;
}) {
  const { stats, daily, currency } = props;
  const clampScore = (v: number) => Math.min(100, Math.max(0, v));

  const recordedChecklists = props.trades.filter((t) => t.checklist !== null);
  const checklistPct =
    recordedChecklists.length > 0
      ? (recordedChecklists.reduce((sum, t) => sum + (t.checklist?.length ?? 0), 0) /
          (recordedChecklists.length * CHECKLIST_ITEMS.length)) *
        100
      : null;
  const greenDays = [...daily.values()].filter((d) => d.net > 0).length;
  const greenPct = daily.size > 0 ? (greenDays / daily.size) * 100 : null;
  const noLosses = stats.grossLoss === 0 && stats.grossProfit > 0;

  const axes: RadarAxis[] = [
    {
      axis: "Win rate",
      score: stats.winRate !== null ? clampScore(stats.winRate) : 0,
      actual: pct(stats.winRate),
      detail: `${stats.wins}W · ${stats.losses}L${stats.breakeven > 0 ? ` · ${stats.breakeven}BE` : ""}`,
      scale: "Plots as-is: 50% sits halfway out.",
    },
    {
      axis: "Profit factor",
      score: noLosses
        ? 100
        : stats.profitFactor !== null
          ? clampScore((stats.profitFactor / 2) * 100)
          : 0,
      actual: noLosses ? "No losses" : stats.profitFactor !== null ? num(stats.profitFactor) : "—",
      detail: `${money(stats.grossProfit, currency)} won · ${money(stats.grossLoss, currency)} lost`,
      scale: "Outer ring = profit factor 2.00 (capped).",
    },
    {
      axis: "Avg R:R",
      score:
        stats.avgR !== null ? clampScore((Math.abs(stats.avgR) / 2) * 100) : 0,
      actual: formatRR(stats.avgR),
      detail:
        stats.rCount > 0
          ? `From ${stats.rCount} trades with R:R`
          : "Add SL or R:R to trades",
      scale: "Outer ring = average 1:2 (capped).",
    },
    {
      axis: "Green days",
      score: greenPct !== null ? clampScore(greenPct) : 0,
      actual: pct(greenPct),
      detail: `${greenDays} of ${daily.size} trading days net positive`,
      scale: "Plots as-is: 50% sits halfway out.",
    },
    {
      axis: "Checklist",
      score: checklistPct !== null ? clampScore(checklistPct) : 0,
      actual: pct(checklistPct, 0),
      detail:
        recordedChecklists.length > 0
          ? `Average completion across ${recordedChecklists.length} recorded trades`
          : "Checklist not recorded yet",
      scale: "Plots as-is: full 5/5 every trade = outer ring.",
    },
    {
      axis: "On-plan",
      score: stats.planAdherence !== null ? clampScore(stats.planAdherence) : 0,
      actual: pct(stats.planAdherence, 0),
      detail:
        stats.planCount > 0
          ? `Plan followed on ${stats.planCount} rated trades`
          : "Plan adherence not recorded yet",
      scale: "Plots as-is: 50% sits halfway out.",
    },
  ];
  const byAxis = new Map(axes.map((a) => [a.axis, a]));

  return (
    <section
      aria-label="Trader profile radar chart"
      className="flex flex-col rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-[var(--shadow-card)]"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-sm font-bold uppercase tracking-wide text-[var(--dim)]">
          Trader profile
        </h3>
        <p className="num text-xs text-[var(--dim)]">
          {props.filteredActive ? "Filtered trades" : "All trades"} · {stats.count} trades
        </p>
      </div>
      <p className="mt-1 text-xs leading-4 text-[var(--dim)]">
        Six headline measures on one 0–100 shape — the further out, the stronger.
      </p>

      <div
        className="h-[320px] w-full sm:h-[360px]"
        role="img"
        aria-label={`Trader profile radar: ${axes
          .map((a) => `${a.axis} ${a.actual}, score ${Math.round(a.score)} of 100`)
          .join("; ")}.`}
      >
        <ResponsiveContainer width="100%" height="100%">
          <RadarChart data={axes} outerRadius="64%" margin={{ top: 18, right: 30, bottom: 18, left: 30 }}>
            <defs>
              <radialGradient id="traderRadarFill" cx="50%" cy="50%" r="50%">
                <stop offset="0%" stopColor="var(--gradient-from)" stopOpacity={0.14} />
                <stop offset="70%" stopColor="var(--accent)" stopOpacity={0.34} />
                <stop offset="100%" stopColor="var(--gradient-to)" stopOpacity={0.5} />
              </radialGradient>
              <linearGradient id="traderRadarStroke" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="var(--gradient-from)" />
                <stop offset="100%" stopColor="var(--gradient-to)" />
              </linearGradient>
            </defs>
            <PolarGrid gridType="polygon" stroke="var(--border)" strokeWidth={1} />
            <PolarAngleAxis
              dataKey="axis"
              tick={(tickProps: {
                x?: number;
                y?: number;
                textAnchor?: string;
                payload?: { value?: string };
              }) => {
                const datum = tickProps.payload?.value
                  ? byAxis.get(tickProps.payload.value)
                  : undefined;
                const anchor =
                  tickProps.textAnchor === "start" || tickProps.textAnchor === "end"
                    ? tickProps.textAnchor
                    : "middle";
                return (
                  <text
                    x={tickProps.x}
                    y={tickProps.y}
                    textAnchor={anchor}
                    dominantBaseline="central"
                  >
                    <tspan
                      x={tickProps.x}
                      dy="-0.55em"
                      fill="var(--text)"
                      fontSize={11.5}
                      fontWeight={700}
                    >
                      {datum?.axis ?? tickProps.payload?.value ?? ""}
                    </tspan>
                    <tspan
                      x={tickProps.x}
                      dy="1.25em"
                      fill="var(--highlight)"
                      fontSize={11.5}
                      fontWeight={700}
                      fontFamily="var(--font-mono)"
                    >
                      {datum?.actual ?? ""}
                    </tspan>
                  </text>
                );
              }}
            />
            <PolarRadiusAxis
              domain={[0, 100]}
              tickCount={5}
              angle={60}
              axisLine={false}
              tick={{ fill: "var(--dim)", fontSize: 10, fontFamily: "var(--font-mono)" }}
              tickFormatter={(v: number) => String(v)}
            />
            <Tooltip
              content={(tipProps: {
                active?: boolean;
                payload?: { payload?: RadarAxis }[];
              }) => {
                const datum = tipProps.payload?.[0]?.payload;
                if (!tipProps.active || !datum) return null;
                return (
                  <div className="max-w-[240px] rounded-lg border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2 shadow-[var(--shadow-pop)]">
                    <p className="text-sm font-bold">
                      {datum.axis}{" "}
                      <span className="num text-[var(--highlight)]">{datum.actual}</span>
                    </p>
                    <p className="num mt-0.5 text-xs text-[var(--dim)]">
                      Score {Math.round(datum.score)} / 100 · {datum.detail}
                    </p>
                    <p className="mt-0.5 text-xs text-[var(--dim)]">{datum.scale}</p>
                  </div>
                );
              }}
            />
            <Radar
              name="Trader profile"
              dataKey="score"
              stroke="url(#traderRadarStroke)"
              strokeWidth={2.5}
              fill="url(#traderRadarFill)"
              fillOpacity={1}
              dot={{ r: 3.5, fill: "var(--accent)", stroke: "var(--surface)", strokeWidth: 1.5 }}
              activeDot={{ r: 5, fill: "var(--accent)", stroke: "var(--surface)", strokeWidth: 2 }}
              isAnimationActive={false}
            />
          </RadarChart>
        </ResponsiveContainer>
      </div>

      <ul className="sr-only">
        {axes.map((a) => (
          <li key={a.axis}>
            {a.axis}: {a.actual} (score {Math.round(a.score)} of 100). {a.detail}. {a.scale}
          </li>
        ))}
      </ul>
      <p className="mt-auto border-t border-[var(--border)] pt-3 text-xs leading-5 text-[var(--dim)]">
        <span
          aria-hidden
          className="mr-1.5 inline-block h-2.5 w-2.5 rounded-[3px] bg-[var(--accent)] align-[-1px]"
        />
        <span className="font-semibold text-[var(--text)]">How to read:</span> outer ring = 100,
        rings step by 25. Win rate, green days, checklist and on-plan plot as percentages; profit
        factor and avg R:R reach 100 at 2.00 / 1:2 and cap there. “—” means not recorded yet and
        plots at the centre.
      </p>
    </section>
  );
}

function Overview(props: {
  settings: Settings;
  allTrades: Trade[];
  trades: Trade[];
  filteredActive: boolean;
  onPickDate: (date: string) => void;
  onOpenTrade: (t: Trade) => void;
}) {
  const { settings, trades } = props;
  const currency = settings.currency;
  const stats = useMemo(() => computeStats(trades), [trades]);
  const daily = useMemo(() => dailyPnl(trades), [trades]);

  const equityData = useMemo(() => {
    const sorted = [...trades].sort(
      (a, b) => new Date(a.closeTime).getTime() - new Date(b.closeTime).getTime(),
    );
    const base =
      !props.filteredActive && settings.startingBalance !== null
        ? settings.startingBalance
        : 0;
    let running = base;
    const points = sorted.map((t) => {
      running += t.netPnl;
      return {
        label: new Date(t.closeTime).toLocaleDateString("en-IN", {
          day: "2-digit",
          month: "short",
        }),
        value: Math.round(running * 100) / 100,
      };
    });
    return [{ label: "Start", value: base }, ...points];
  }, [trades, props.filteredActive, settings.startingBalance]);

  const floor =
    !props.filteredActive &&
    settings.startingBalance !== null &&
    settings.maxDrawdownPct !== null
      ? settings.startingBalance * (1 - settings.maxDrawdownPct / 100)
      : null;
  const targetLine =
    !props.filteredActive &&
    settings.startingBalance !== null &&
    settings.profitTargetPct !== null
      ? settings.startingBalance * (1 + settings.profitTargetPct / 100)
      : null;

  if (trades.length === 0) {
    return (
      <p className="py-10 text-center text-sm text-[var(--dim)]">
        No trades match these filters.
      </p>
    );
  }

  // Overview is organised top-to-bottom in trader workflow order:
  // 1 today verdict + guardrails, 2 headline numbers, 3 equity + account
  // risk, 4 leak panel, 5 daily P&L + calendar, 6 weekly discipline,
  // 7 breakdowns, 8 best & worst. Keep this order when adding sections.
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3">
        <OverviewSection
          number={1}
          title="Should I trade today?"
          hint="Duke's verdict and your guardrails, before anything else"
        />
        <TodayVerdictStrip trades={props.allTrades} settings={settings} />
        <GuardrailBanner settings={settings} allTrades={props.allTrades} />
      </div>

      <div className="flex flex-col gap-3">
        <OverviewSection
          number={2}
          title="Headline numbers"
          hint="Net P&L, the stats that describe your edge, and your trader profile"
        />
        <div className="grid items-start gap-3 lg:grid-cols-[minmax(0,1fr)_400px]">
        <div className="flex min-w-0 flex-col gap-3">
        <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-[var(--shadow-card)] p-4">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <p className="text-xs font-bold uppercase tracking-wide text-[var(--dim)]">
                {props.filteredActive ? "Filtered net P&L" : "Net P&L"}
              </p>
              <p className={`num text-4xl font-bold tracking-tight ${pnlClass(stats.netPnl)}`}>
                {money(stats.netPnl, currency, true)}
              </p>
            </div>
            <p className="num text-sm text-[var(--dim)]">
              {stats.count} trades · {stats.wins}W / {stats.losses}L
              {stats.breakeven > 0 ? ` / ${stats.breakeven}BE` : ""}
            </p>
          </div>
        </section>
        <section aria-label="Performance statistics" className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-2">
          <StatTile label="Win rate" value={pct(stats.winRate)} sub={`${stats.wins}W · ${stats.losses}L`} />
          <StatTile
            label="Profit factor"
            value={stats.profitFactor !== null ? num(stats.profitFactor) : "—"}
            sub={stats.grossLoss === 0 && stats.grossProfit > 0 ? "No losing trades" : undefined}
          />
          <StatTile
            label="Expectancy / trade"
            value={stats.expectancy !== null ? money(stats.expectancy, currency, true) : "—"}
            valueClass={stats.expectancy !== null ? pnlClass(stats.expectancy) : undefined}
          />
          <StatTile
            label="Average R:R"
            value={formatRR(stats.avgR)}
            sub={stats.rCount > 0 ? `from ${stats.rCount} trades with R:R (planned/derived for Notion trades)` : "Add SL or R:R to trades"}
          />
          <StatTile
            label="Average win"
            value={stats.avgWin !== null ? money(stats.avgWin, currency, true) : "—"}
            valueClass="text-[var(--win)]"
          />
          <StatTile
            label="Average loss"
            value={stats.avgLoss !== null ? money(stats.avgLoss, currency, true) : "—"}
            valueClass="text-[var(--loss)]"
          />
          <StatTile
            label="Max drawdown"
            value={money(-stats.maxDrawdown, currency)}
            valueClass={stats.maxDrawdown > 0 ? "text-[var(--loss)]" : undefined}
            sub="Peak to trough"
          />
          <StatTile
            label="Current streak"
            value={
              stats.currentStreak.type === "—"
                ? "—"
                : `${stats.currentStreak.length}${stats.currentStreak.type}`
            }
            valueClass={
              stats.currentStreak.type === "W"
                ? "text-[var(--win)]"
                : stats.currentStreak.type === "L"
                  ? "text-[var(--loss)]"
                  : undefined
            }
            sub={
              stats.planAdherence !== null
                ? `Plan followed ${pct(stats.planAdherence, 0)} of ${stats.planCount}`
                : undefined
            }
          />
        </section>
        </div>
        <TraderProfileRadar
          trades={trades}
          stats={stats}
          daily={daily}
          currency={currency}
          filteredActive={props.filteredActive}
        />
        </div>
      </div>

      <div className="flex flex-col gap-3">
        <OverviewSection
          number={3}
          title="Equity & account risk"
          hint="The curve, drawdown headroom and distance to your limits"
        />
        <Panel title="Equity curve">
          <div className="h-56 w-full" aria-label="Equity curve chart">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={equityData} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                <defs>
                  <linearGradient id="equityLineGradient" x1="0" y1="0" x2="1" y2="0">
                    <stop offset="0%" stopColor="var(--gradient-from)" />
                    <stop offset="100%" stopColor="var(--gradient-to)" />
                  </linearGradient>
                  <linearGradient id="equityFillGradient" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="var(--gradient-from)" stopOpacity={0.28} />
                    <stop offset="100%" stopColor="var(--gradient-to)" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" vertical={false} />
                <XAxis
                  dataKey="label"
                  tick={{ fill: "var(--dim)", fontSize: 11 }}
                  tickLine={false}
                  axisLine={{ stroke: "var(--border)" }}
                  minTickGap={40}
                />
                <YAxis
                  tick={{ fill: "var(--dim)", fontSize: 11 }}
                  tickLine={false}
                  axisLine={false}
                  width={64}
                  tickFormatter={(v: number) => money(v, currency)}
                  domain={[
                    (min: number) => Math.min(min, floor ?? min),
                    (max: number) => Math.max(max, targetLine ?? max),
                  ]}
                />
                <Tooltip
                  formatter={(value) => [
                    money(Number(value), currency),
                    props.filteredActive || settings.startingBalance === null
                      ? "Cumulative P&L"
                      : "Balance",
                  ]}
                  contentStyle={{
                    background: "var(--surface-2)",
                    border: "1px solid var(--border)",
                    borderRadius: 8,
                    color: "var(--text)",
                    fontFamily: "var(--font-mono)",
                    fontSize: 12,
                  }}
                />
                {floor !== null && (
                  <ReferenceLine
                    y={floor}
                    stroke="var(--loss)"
                    strokeDasharray="6 4"
                    label={{
                      value: "Max DD floor",
                      fill: "var(--loss)",
                      fontSize: 11,
                      position: "insideBottomLeft",
                    }}
                  />
                )}
                {targetLine !== null && (
                  <ReferenceLine
                    y={targetLine}
                    stroke="var(--win)"
                    strokeDasharray="6 4"
                    label={{
                      value: "Profit target",
                      fill: "var(--win)",
                      fontSize: 11,
                      position: "insideTopLeft",
                    }}
                  />
                )}
                <Area
                  type="monotone"
                  dataKey="value"
                  stroke="url(#equityLineGradient)"
                  strokeWidth={2.5}
                  fill="url(#equityFillGradient)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </Panel>
        <RiskPanel settings={settings} allTrades={props.allTrades} />
      </div>

      <div className="flex flex-col gap-3">
        <OverviewSection
          number={4}
          title="Where the money goes"
          hint="Your leaks, boxed by plan, checklist, day, session and more"
        />
        <LeakPanel trades={trades} currency={currency} filteredActive={props.filteredActive} />
      </div>

      <div className="flex flex-col gap-3">
        <OverviewSection
          number={5}
          title="Day by day"
          hint="Daily P&L chart and P&L calendar, kept in sync"
        />
        <DailyCalendarSync daily={daily} currency={currency} onPickDate={props.onPickDate} />
      </div>

      <div className="flex flex-col gap-3">
        <OverviewSection
          number={6}
          title="Discipline this week"
          hint="Plan adherence and checklist score, week by week"
        />
        <WeeklyDiscipline allTrades={props.allTrades} currency={currency} />
      </div>

      <div className="flex flex-col gap-3">
        <OverviewSection
          number={7}
          title="Breakdowns"
          hint="Performance by setup, session, pair and day of week"
        />
        <div className="grid gap-4 lg:grid-cols-2">
          <BreakdownPanel title="By setup" trades={trades} currency={currency} pick={(t) => canonicalSetup(t.setup)} />
          <BreakdownPanel title="By session" trades={trades} currency={currency} pick={(t) => canonicalSession(t.session)} />
          <BreakdownPanel title="By pair" trades={trades} currency={currency} pick={(t) => canonicalSymbol(t.symbol)} />
          <BreakdownPanel
            title="By day of week"
            trades={trades}
            currency={currency}
            pick={(t) =>
              new Date(t.closeTime).toLocaleDateString("en-IN", { weekday: "long" })
            }
          />
        </div>
      </div>

      {(stats.bestTrade || stats.worstTrade) && (
        <div className="flex flex-col gap-3">
          <OverviewSection
            number={8}
            title="Best & worst"
            hint="The trades at each extreme — tap one to open it"
          />
          <Panel title="Best & worst trade">
            <div className="grid gap-2 sm:grid-cols-2">
              {stats.bestTrade && (
                <ExtremeTrade
                  label="Best"
                  trade={stats.bestTrade}
                  currency={currency}
                  onOpen={props.onOpenTrade}
                />
              )}
              {stats.worstTrade && stats.worstTrade.id !== stats.bestTrade?.id && (
                <ExtremeTrade
                  label="Worst"
                  trade={stats.worstTrade}
                  currency={currency}
                  onOpen={props.onOpenTrade}
                />
              )}
            </div>
          </Panel>
        </div>
      )}
    </div>
  );
}

type DailyRange = "30" | "90" | "all";

type DailyPoint = {
  date: string;
  label: string;
  fullLabel: string;
  net: number;
  count: number;
  wins: number;
  losses: number;
  breakeven: number;
  cumulative: number;
};

function compactMoney(value: number, currency: string): string {
  const formatted = new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: currency || "USD",
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(value);
  return formatted.replace("-", "−");
}

function shortDayLabel(date: string): string {
  return new Date(`${date}T00:00:00`).toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
  });
}

function fullDayLabel(date: string): string {
  return new Date(`${date}T00:00:00`).toLocaleDateString("en-IN", {
    weekday: "short",
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function dailyPoints(daily: Map<string, DailyPnlEntry>): DailyPoint[] {
  return [...daily.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, v]) => ({
      date,
      label: shortDayLabel(date),
      fullLabel: fullDayLabel(date),
      net: Math.round(v.net * 100) / 100,
      count: v.count,
      wins: v.wins,
      losses: v.losses,
      breakeven: v.breakeven,
      cumulative: 0,
    }));
}

/** Bar with only its outer end rounded — top for profit days, bottom for loss days. */
function DailyBarShape(props: {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  fill?: string;
  fillOpacity?: number;
  stroke?: string;
  payload?: DailyPoint;
}) {
  const x = props.x ?? 0;
  // Recharts passes a signed height: negative bars arrive with y at the
  // bar's tip and a negative height back up to the zero line.
  const rawHeight = props.height ?? 0;
  const y = rawHeight >= 0 ? (props.y ?? 0) : (props.y ?? 0) + rawHeight;
  const width = Math.max(props.width ?? 0, 1);
  const height = Math.abs(rawHeight);
  const net = props.payload?.net ?? 0;
  const r = Math.min(4, width / 2, height);
  let d: string;
  if (net === 0 || height < 1) {
    // Breakeven day: a small tick sitting on the zero line.
    d = `M ${x} ${y - 1} h ${width} v 2 h ${-width} Z`;
  } else if (net > 0) {
    d = `M ${x} ${y + height} L ${x} ${y + r} Q ${x} ${y} ${x + r} ${y} L ${x + width - r} ${y} Q ${x + width} ${y} ${x + width} ${y + r} L ${x + width} ${y + height} Z`;
  } else {
    d = `M ${x} ${y} L ${x + width} ${y} L ${x + width} ${y + height - r} Q ${x + width} ${y + height} ${x + width - r} ${y + height} L ${x + r} ${y + height} Q ${x} ${y + height} ${x} ${y + height - r} Z`;
  }
  return (
    <path
      d={d}
      fill={props.fill}
      fillOpacity={props.fillOpacity ?? 1}
      stroke={props.stroke}
      strokeWidth={props.stroke ? 1.25 : 0}
    />
  );
}

function DailyTooltip(props: {
  active?: boolean;
  payload?: { payload: DailyPoint }[];
  currency: string;
  showCumulative: boolean;
}) {
  const point = props.payload?.[0]?.payload;
  if (!props.active || !point) return null;
  const decided = point.wins + point.losses;
  return (
    <div className="min-w-44 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5 shadow-[var(--shadow-pop)]">
      <p className="text-xs font-bold text-[var(--dim)]">{point.fullLabel}</p>
      <p className={`num mt-0.5 text-lg font-bold leading-tight ${pnlClass(point.net)}`}>
        {money(point.net, props.currency, true)}
      </p>
      <p className="num mt-1 text-xs leading-5 text-[var(--dim)]">
        {point.count} {point.count === 1 ? "trade" : "trades"} · {point.wins}W / {point.losses}L
        {point.breakeven > 0 ? ` / ${point.breakeven}BE` : ""}
        <br />
        Win rate {decided > 0 ? pct((point.wins / decided) * 100, 0) : "—"}
        {props.showCumulative && (
          <>
            <br />
            Cumulative {money(point.cumulative, props.currency, true)}
          </>
        )}
      </p>
    </div>
  );
}

/**
 * Daily P&L chart + P&L calendar, kept in sync: one shared range, selected
 * day, hovered day and focus month drive both panels. Tapping a chart bar
 * jumps the calendar to that month; tapping a calendar day highlights its
 * bar; bars outside the calendar month dim; the calendar month total is
 * the sum of that month's bars in the current range. One shared selected
 * day strip sits below both.
 */
function DailyCalendarSync(props: {
  daily: Map<string, DailyPnlEntry>;
  currency: string;
  onPickDate: (date: string) => void;
}) {
  const { currency } = props;
  const [range, setRange] = useState<DailyRange>("30");
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [hoverDate, setHoverDate] = useState<string | null>(null);
  const [cursorMonth, setCursorMonth] = useState<string | null>(null);

  const allDays = useMemo(() => dailyPoints(props.daily), [props.daily]);
  const days = useMemo<DailyPoint[]>(() => {
    const sliced = range === "all" ? allDays : allDays.slice(-Number(range));
    let running = 0;
    return sliced.map((d) => {
      running += d.net;
      return { ...d, cumulative: Math.round(running * 100) / 100 };
    });
  }, [allDays, range]);
  const selected =
    days.find((d) => d.date === selectedDate) ?? days[days.length - 1] ?? null;
  const focusMonth =
    cursorMonth ?? selected?.date.slice(0, 7) ?? dateKey(new Date()).slice(0, 7);

  const selectDate = (date: string) => {
    setSelectedDate(date);
    setCursorMonth(date.slice(0, 7));
  };

  const changeRange = (next: DailyRange) => {
    setRange(next);
    setHoverDate(null);
    const sliced = next === "all" ? allDays : allDays.slice(-Number(next));
    const keep = sliced.find((d) => d.date === selectedDate);
    const nextSelected = keep ?? sliced[sliced.length - 1] ?? null;
    setSelectedDate(nextSelected?.date ?? null);
    setCursorMonth(nextSelected ? nextSelected.date.slice(0, 7) : null);
  };

  return (
    <div>
      <div className="grid gap-4 lg:grid-cols-2">
        <DailyPnlPanel
          days={days}
          currency={currency}
          range={range}
          onRangeChange={changeRange}
          selectedDate={selected?.date ?? null}
          hoverDate={hoverDate}
          focusMonth={focusMonth}
          onSelectDate={selectDate}
          onHoverDate={setHoverDate}
        />
        <CalendarPanel
          days={days}
          currency={currency}
          cursorMonth={focusMonth}
          onCursorMonthChange={setCursorMonth}
          selectedDate={selected?.date ?? null}
          hoverDate={hoverDate}
          onSelectDate={selectDate}
          onHoverDate={setHoverDate}
        />
      </div>
      {selected && (
        <div
          aria-label="Selected day"
          aria-live="polite"
          className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2.5"
        >
          <p className="text-sm font-bold">{selected.fullLabel}</p>
          <p className={`num text-sm font-bold ${pnlClass(selected.net)}`}>
            {money(selected.net, currency, true)}
          </p>
          <p className="num text-xs text-[var(--dim)]">
            {selected.count} {selected.count === 1 ? "trade" : "trades"} · {selected.wins}W /{" "}
            {selected.losses}L
            {selected.breakeven > 0 ? ` / ${selected.breakeven}BE` : ""}
            {selected.wins + selected.losses > 0
              ? ` · ${pct((selected.wins / (selected.wins + selected.losses)) * 100, 0)} win rate`
              : ""}
          </p>
          <button
            type="button"
            aria-label={`View trades for ${selected.fullLabel}`}
            onClick={() => props.onPickDate(selected.date)}
            className="ml-auto min-h-0 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-xs font-bold text-[var(--highlight)]"
          >
            View trades
          </button>
        </div>
      )}
    </div>
  );
}

function DailyPnlPanel(props: {
  days: DailyPoint[];
  currency: string;
  range: DailyRange;
  onRangeChange: (range: DailyRange) => void;
  selectedDate: string | null;
  hoverDate: string | null;
  focusMonth: string;
  onSelectDate: (date: string) => void;
  onHoverDate: (date: string | null) => void;
}) {
  const { currency, days, range, hoverDate } = props;
  const [showCumulative, setShowCumulative] = useState(false);
  const selected = days.find((d) => d.date === props.selectedDate) ?? null;
  const changeRange = props.onRangeChange;
  const setSelectedDate = props.onSelectDate;
  const setHoverDate = props.onHoverDate;

  const summary = useMemo(() => {
    const net = days.reduce((s, d) => s + d.net, 0);
    const green = days.filter((d) => d.net > 0).length;
    const best = days.reduce<DailyPoint | null>(
      (acc, d) => (acc === null || d.net > acc.net ? d : acc),
      null,
    );
    const worst = days.reduce<DailyPoint | null>(
      (acc, d) => (acc === null || d.net < acc.net ? d : acc),
      null,
    );
    return {
      net,
      green,
      best,
      worst,
      avg: days.length > 0 ? net / days.length : 0,
      greenPct: days.length > 0 ? (green / days.length) * 100 : null,
    };
  }, [days]);

  // Nicely-stepped domain around zero so bar lengths stay honest, the plot
  // area is well filled, and gridline labels land on round dollar values.
  const scale = useMemo<{ domain: [number, number]; ticks: number[] }>(() => {
    const values = days.map((d) => d.net);
    const maxValue = Math.max(10, ...values);
    const minValue = Math.min(-10, ...values);
    const rawStep = (maxValue - minValue) / 6;
    const magnitude = 10 ** Math.floor(Math.log10(rawStep));
    const step =
      [1, 2, 2.5, 5, 10].map((m) => m * magnitude).find((s) => s >= rawStep) ??
      10 * magnitude;
    const top = Math.ceil(maxValue / step) * step;
    const bottom = Math.floor(minValue / step) * step;
    const ticks: number[] = [];
    for (let v = bottom; v <= top + step / 2; v += step) {
      ticks.push(Math.round(v * 100) / 100);
    }
    return { domain: [bottom, top], ticks };
  }, [days]);

  const firstDay = days[0];
  const lastDay = days[days.length - 1];

  const ranges: { key: DailyRange; label: string }[] = [
    { key: "30", label: "30D" },
    { key: "90", label: "90D" },
    { key: "all", label: "All" },
  ];

  const chips: { label: string; value: string; sub: string; valueClass?: string }[] = [
    {
      label: "Best day",
      value: summary.best ? money(summary.best.net, currency, true) : "—",
      sub: summary.best ? summary.best.label : "",
      valueClass: "text-[var(--win)]",
    },
    {
      label: "Worst day",
      value: summary.worst ? money(summary.worst.net, currency, true) : "—",
      sub: summary.worst ? summary.worst.label : "",
      valueClass: summary.worst ? pnlClass(summary.worst.net) : undefined,
    },
    {
      label: "Green days",
      value: summary.greenPct !== null ? pct(summary.greenPct, 0) : "—",
      sub: `${summary.green} of ${days.length} days`,
    },
    {
      label: "Avg / day",
      value: money(summary.avg, currency, true),
      sub: `Net ${money(summary.net, currency, true)}`,
      valueClass: pnlClass(summary.avg),
    },
  ];

  return (
    <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-[var(--shadow-card)]">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-sm font-bold uppercase tracking-wide text-[var(--dim)]">
            Daily P&amp;L
          </h2>
          <p className="num mt-0.5 text-xs text-[var(--dim)]">
            {days.length} trading {days.length === 1 ? "day" : "days"}
            {firstDay && lastDay && firstDay.date !== lastDay.date
              ? ` · ${firstDay.label} – ${lastDay.label}`
              : ""}
            {" · "}
            <span className={`font-semibold ${pnlClass(summary.net)}`}>
              {money(summary.net, currency, true)}
            </span>
          </p>
        </div>
        <div
          role="group"
          aria-label="Daily P&L range"
          className="flex rounded-lg border border-[var(--border)] bg-[var(--surface-2)] p-0.5"
        >
          {ranges.map((r) => (
            <button
              key={r.key}
              type="button"
              aria-pressed={range === r.key}
              onClick={() => changeRange(r.key)}
              className={`min-h-0 rounded-md px-2.5 py-1 text-xs font-bold ${
                range === r.key
                  ? "bg-[var(--surface)] text-[var(--highlight)] shadow-[var(--shadow-chip)]"
                  : "text-[var(--dim)]"
              }`}
            >
              {r.label}
            </button>
          ))}
        </div>
      </div>

      <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {chips.map((chip) => (
          <div key={chip.label} className="rounded-lg bg-[var(--surface-2)] px-2.5 py-2">
            <p className="text-[10px] font-bold uppercase tracking-wide text-[var(--dim)]">
              {chip.label}
            </p>
            <p className={`num mt-0.5 truncate text-sm font-bold ${chip.valueClass ?? ""}`}>
              {chip.value}
            </p>
            <p className="num truncate text-[11px] text-[var(--dim)]">{chip.sub}</p>
          </div>
        ))}
      </div>

      <div
        className="mt-2 h-64 w-full sm:h-72"
        role="img"
        aria-label={`Daily profit and loss bar chart, ${days.length} trading days, net ${money(summary.net, currency, true)}, ${summary.green} green days. Tap a bar for that day's detail.`}
      >
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart
            data={days}
            margin={{ top: 12, right: showCumulative ? 4 : 8, bottom: 0, left: 0 }}
            barCategoryGap={days.length > 60 ? "12%" : "28%"}
            onClick={(state) => {
              const point = (
                state as { activePayload?: { payload: DailyPoint }[] } | null
              )?.activePayload?.[0]?.payload;
              if (point) setSelectedDate(point.date);
            }}
            onMouseMove={(state) => {
              const point = (
                state as { activePayload?: { payload: DailyPoint }[] } | null
              )?.activePayload?.[0]?.payload;
              setHoverDate(point ? point.date : null);
            }}
            onMouseLeave={() => setHoverDate(null)}
          >
            <defs>
              <linearGradient id="dailyCumulativeGradient" x1="0" y1="0" x2="1" y2="0">
                <stop offset="0%" stopColor="var(--gradient-from)" />
                <stop offset="100%" stopColor="var(--gradient-to)" />
              </linearGradient>
            </defs>
            <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" vertical={false} />
            <XAxis
              dataKey="label"
              tick={{ fill: "var(--dim)", fontSize: 11 }}
              tickLine={false}
              axisLine={{ stroke: "var(--border)" }}
              minTickGap={28}
              interval="preserveStartEnd"
            />
            <YAxis
              yAxisId="daily"
              domain={scale.domain}
              ticks={scale.ticks}
              tick={{ fill: "var(--dim)", fontSize: 11 }}
              tickLine={false}
              axisLine={false}
              width={52}
              tickFormatter={(v: number) => compactMoney(v, currency)}
            />
            {showCumulative && (
              <YAxis
                yAxisId="cumulative"
                orientation="right"
                domain={["auto", "auto"]}
                tickCount={5}
                tick={{ fill: "var(--highlight)", fontSize: 11 }}
                tickLine={false}
                axisLine={false}
                width={52}
                tickFormatter={(v: number) => compactMoney(v, currency)}
              />
            )}
            <Tooltip
              cursor={{ fill: "var(--surface-2)", fillOpacity: 0.65 }}
              content={<DailyTooltip currency={currency} showCumulative={showCumulative} />}
            />
            <ReferenceLine yAxisId="daily" y={0} stroke="var(--dim)" strokeWidth={1.25} />
            <ReferenceLine
              yAxisId="daily"
              y={summary.avg}
              stroke="var(--highlight)"
              strokeDasharray="5 4"
            />
            <Bar
              yAxisId="daily"
              dataKey="net"
              name="Day P&L"
              maxBarSize={26}
              shape={<DailyBarShape />}
              isAnimationActive={false}
            >
              {days.map((d) => {
                const isSelected = d.date === selected?.date;
                const isHovered = d.date === hoverDate;
                return (
                  <Cell
                    key={d.date}
                    fill={
                      d.net > 0 ? "var(--win)" : d.net < 0 ? "var(--loss)" : "var(--dim)"
                    }
                    fillOpacity={
                      isSelected || isHovered
                        ? 1
                        : d.date.startsWith(props.focusMonth)
                          ? 0.92
                          : 0.32
                    }
                    stroke={isSelected || isHovered ? "var(--highlight)" : undefined}
                  />
                );
              })}
            </Bar>
            {showCumulative && (
              <Line
                yAxisId="cumulative"
                type="monotone"
                dataKey="cumulative"
                name="Cumulative"
                stroke="url(#dailyCumulativeGradient)"
                strokeWidth={2.5}
                dot={false}
                activeDot={{ r: 3.5, fill: "var(--highlight)", stroke: "var(--surface)" }}
                isAnimationActive={false}
              />
            )}
          </ComposedChart>
        </ResponsiveContainer>
      </div>

      <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-[var(--dim)]">
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-[3px] bg-[var(--win)]" />
          Profit day
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-[3px] bg-[var(--loss)]" />
          Loss day
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-0 w-4 border-t-2 border-dashed border-[var(--highlight)]" />
          Avg day
        </span>
        <button
          type="button"
          aria-pressed={showCumulative}
          onClick={() => setShowCumulative((v) => !v)}
          className={`ml-auto flex min-h-0 items-center gap-1.5 rounded-full border px-2.5 py-1 font-semibold ${
            showCumulative
              ? "border-[var(--highlight)] bg-[var(--surface-2)] text-[var(--highlight)]"
              : "border-[var(--border)] text-[var(--dim)]"
          }`}
        >
          <span className="inline-block h-0 w-4 border-t-2 border-[var(--highlight)]" />
          Cumulative
        </button>
      </div>

    </section>
  );
}

function StatTile(props: {
  label: string;
  value: string;
  sub?: string;
  valueClass?: string;
}) {
  return (
    <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-[var(--shadow-card)] p-3">
      <p className="text-[11px] font-bold uppercase tracking-wide text-[var(--dim)]">
        {props.label}
      </p>
      <p className={`num mt-1 text-xl font-bold ${props.valueClass ?? ""}`}>{props.value}</p>
      {props.sub && <p className="mt-0.5 text-xs text-[var(--dim)]">{props.sub}</p>}
    </div>
  );
}

function ExtremeTrade(props: {
  label: string;
  trade: Trade;
  currency: string;
  onOpen: (t: Trade) => void;
}) {
  const t = props.trade;
  const r = tradeR(t);
  return (
    <button
      type="button"
      onClick={() => props.onOpen(t)}
      className="rounded-lg bg-[var(--surface-2)] p-3 text-left"
    >
      <span className="text-xs font-bold uppercase tracking-wide text-[var(--dim)]">
        {props.label} · {fmtDate(t.closeTime)}
      </span>
      <span className="mt-1 flex items-baseline justify-between gap-2">
        <span className="font-bold">
          {t.symbol}{" "}
          <span className={t.direction === "long" ? "text-[var(--win)]" : "text-[var(--loss)]"}>
            {t.direction === "long" ? "LONG" : "SHORT"}
          </span>
        </span>
        <span className={`num font-bold ${pnlClass(t.netPnl)}`}>
          {money(t.netPnl, props.currency, true)}
          {r !== null ? ` · ${formatRR(r)}` : ""}
        </span>
      </span>
      {(t.setup || t.session) && (
        <span className="mt-1 block text-xs text-[var(--dim)]">
          {[t.setup, t.session].filter(Boolean).join(" · ")}
        </span>
      )}
    </button>
  );
}

type LeakGroup = { label: string; trades: Trade[] };

function groupRows(groups: LeakGroup[]) {
  return groups
    .filter((g) => g.trades.length > 0)
    .map((g) => {
      const st = computeStats(g.trades);
      return { label: g.label, count: st.count, net: st.netPnl, winRate: st.winRate };
    });
}

function sortedByDay(trades: Trade[]): Trade[] {
  return [...trades].sort(
    (a, b) =>
      new Date(a.closeTime).getTime() - new Date(b.closeTime).getTime() || a.id - b.id,
  );
}

/** Order-of-day and after-a-loss buckets, derived per calendar day. */
function sequenceGroups(trades: Trade[]) {
  const byDay = new Map<string, Trade[]>();
  for (const t of sortedByDay(trades)) {
    const k = dateKey(new Date(t.closeTime));
    byDay.set(k, [...(byDay.get(k) ?? []), t]);
  }
  const first: Trade[] = [];
  const later: Trade[] = [];
  const afterLoss: Trade[] = [];
  const notAfterLoss: Trade[] = [];
  for (const dayTrades of byDay.values()) {
    dayTrades.forEach((t, i) => {
      (i === 0 ? first : later).push(t);
      if (i > 0) {
        const prev = dayTrades[i - 1];
        (prev && prev.netPnl < 0 ? afterLoss : notAfterLoss).push(t);
      }
    });
  }
  return { first, later, afterLoss, notAfterLoss };
}

function LeakSection(props: {
  title: string;
  groups: LeakGroup[];
  currency: string;
  worstLabel: string | null;
}) {
  const rows = groupRows(props.groups);
  if (rows.length === 0) return null;
  const maxAbs = Math.max(1, ...rows.map((r) => Math.abs(r.net)));
  return (
    <section
      aria-label={props.title}
      className="min-w-0 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-[var(--shadow-card)]"
    >
      <h3 className="mb-3 text-sm font-bold uppercase tracking-wide text-[var(--dim)]">
        {props.title}
      </h3>
      <div className="flex flex-col">
        {rows.map((r) => {
          const isWorst = props.worstLabel === `${props.title}: ${r.label}`;
          return (
            <div
              key={r.label}
              className={
                isWorst
                  ? "my-1 rounded-lg border border-[var(--loss)]/30 bg-[var(--loss)]/10 px-2.5 py-2"
                  : "border-b border-[var(--border)] py-1.5 last:border-0"
              }
            >
              <div className="flex items-baseline justify-between gap-2">
                <span className="min-w-0 truncate text-sm font-semibold">
                  {r.label}
                  {isWorst && (
                    <span className="ml-2 text-[11px] font-bold uppercase tracking-wide text-[var(--loss)]">
                      Biggest leak
                    </span>
                  )}
                </span>
                <span className={`num shrink-0 text-sm font-bold ${pnlClass(r.net)}`}>
                  {money(r.net, props.currency, true)}
                </span>
              </div>
              <div className="num mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-[var(--dim)]">
                <span>
                  {r.count} {r.count === 1 ? "trade" : "trades"}
                </span>
                <span>{pct(r.winRate, 0)} win</span>
                <span>
                  {money(r.count > 0 ? r.net / r.count : 0, props.currency, true)}/trade
                </span>
              </div>
              <div className="mt-1 h-1 overflow-hidden rounded-full bg-[var(--border)]">
                <div
                  className={`h-full rounded-full ${r.net >= 0 ? "bg-[var(--win)]" : "bg-[var(--loss)]"}`}
                  style={{ width: `${Math.max(2, (Math.abs(r.net) / maxAbs) * 100)}%` }}
                />
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

function LeakPanel(props: { trades: Trade[]; currency: string; filteredActive: boolean }) {
  const { trades, currency } = props;
  const seq = useMemo(() => sequenceGroups(trades), [trades]);
  const weekdays = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
  const feelLabels = [
    ...FEELS,
    ...[...new Set(trades.map((t) => tradeFeel(t)).filter((f): f is string => !!f))]
      .filter((f) => !FEELS.includes(f))
      .sort(),
  ];
  const sections: { title: string; groups: LeakGroup[] }[] = [
    {
      title: "Plan",
      groups: [
        { label: "On-plan", trades: trades.filter((t) => t.followedPlan === true) },
        { label: "Off-plan", trades: trades.filter((t) => t.followedPlan === false) },
        { label: "Not marked", trades: trades.filter((t) => t.followedPlan === null) },
      ],
    },
    {
      title: "Checklist",
      groups: [
        {
          label: "Full checklist (5/5)",
          trades: trades.filter((t) => t.checklist !== null && t.checklist.length >= 5),
        },
        {
          label: "Incomplete checklist",
          trades: trades.filter((t) => t.checklist !== null && t.checklist.length < 5),
        },
        {
          label: "Checklist not recorded",
          trades: trades.filter((t) => t.checklist === null),
        },
      ],
    },
    {
      title: "Day of week",
      groups: weekdays.map((d) => ({
        label: d,
        trades: trades.filter(
          (t) =>
            new Date(t.closeTime).toLocaleDateString("en-IN", { weekday: "long" }) === d,
        ),
      })),
    },
    {
      title: "Session",
      groups: [
        ...SESSIONS,
        ...[...new Set(trades.map((t) => canonicalSession(t.session)).filter((s): s is string => !!s))]
          .filter((s) => !SESSIONS.includes(s))
          .sort(),
      ].map((s) => ({
        label: s,
        trades: trades.filter((t) => canonicalSession(t.session) === s),
      })),
    },
    {
      title: "Direction",
      groups: [
        { label: "Long", trades: trades.filter((t) => t.direction === "long") },
        { label: "Short", trades: trades.filter((t) => t.direction === "short") },
      ],
    },
    {
      title: "Order in day",
      groups: [
        { label: "1st trade of day", trades: seq.first },
        { label: "2nd trade onwards", trades: seq.later },
        { label: "After a same-day loss", trades: seq.afterLoss },
        { label: "After a win / BE", trades: seq.notAfterLoss },
      ],
    },
    {
      title: "Feel before trade",
      groups: [
        ...feelLabels.map((f) => ({
          label: f,
          trades: trades.filter((t) => tradeFeel(t) === f),
        })),
        { label: "Feel not recorded", trades: trades.filter((t) => tradeFeel(t) === null) },
      ],
    },
  ];

  // Biggest leak = most negative net among groups with at least 3 trades,
  // ignoring the "not recorded / not marked" buckets.
  let worst: { key: string; label: string; net: number; count: number } | null = null;
  for (const section of sections) {
    for (const row of groupRows(section.groups)) {
      if (row.count < 3 || /not (marked|recorded)/i.test(row.label)) continue;
      if (worst === null || row.net < worst.net) {
        worst = {
          key: `${section.title}: ${row.label}`,
          label: row.label,
          net: row.net,
          count: row.count,
        };
      }
    }
  }

  return (
    <Panel
      title="Leak panel — where the money goes"
      action={
        <span className="num text-xs text-[var(--dim)]">
          {props.filteredActive ? "Filtered trades" : "All trades"} · {trades.length}
        </span>
      }
    >
      {worst && worst.net < 0 && (
        <p className="mb-4 flex items-start gap-2 rounded-xl border border-[var(--loss)]/40 bg-[var(--loss)]/10 p-4 text-sm shadow-[var(--shadow-card)]">
          <ShieldAlert size={17} className="mt-0.5 shrink-0 text-[var(--loss)]" />
          <span>
            Biggest leak: <strong>{worst.label}</strong> —{" "}
            <span className="num font-bold text-[var(--loss)]">
              {money(worst.net, currency, true)}
            </span>{" "}
            over {worst.count} trades. Fix this one first.
          </span>
        </p>
      )}
      <div className="grid gap-4 md:grid-cols-2">
        {sections.map((section) => (
          <LeakSection
            key={section.title}
            title={section.title}
            groups={section.groups}
            currency={currency}
            worstLabel={worst?.key ?? null}
          />
        ))}
      </div>
    </Panel>
  );
}

function weekStartOf(d: Date): Date {
  const start = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
  return start;
}

function WeeklyDiscipline(props: { allTrades: Trade[]; currency: string }) {
  const { allTrades, currency } = props;
  const thisWeekStart = weekStartOf(new Date());
  const inWeek = (start: Date) =>
    allTrades.filter((t) => {
      const close = new Date(t.closeTime);
      return close >= start && close < new Date(start.getTime() + 7 * 86400000);
    });
  let start = thisWeekStart;
  let weekTrades = inWeek(start);
  let label = "This week";
  if (weekTrades.length === 0 && allTrades.length > 0) {
    const latest = sortedByDay(allTrades)[allTrades.length - 1];
    if (latest) {
      start = weekStartOf(new Date(latest.closeTime));
      weekTrades = inWeek(start);
      label = "Last active week (no trades yet this week)";
    }
  }
  const end = new Date(start.getTime() + 6 * 86400000);
  const rangeLabel = `${start.toLocaleDateString("en-IN", { day: "2-digit", month: "short" })} – ${end.toLocaleDateString("en-IN", { day: "2-digit", month: "short" })}`;
  const planMarked = weekTrades.filter((t) => t.followedPlan !== null);
  const onPlanPct =
    planMarked.length > 0
      ? (planMarked.filter((t) => t.followedPlan).length / planMarked.length) * 100
      : null;
  const recorded = weekTrades.filter((t) => t.checklist !== null);
  const checklistPct =
    recorded.length > 0
      ? (recorded.reduce((sum, t) => sum + (t.checklist?.length ?? 0), 0) /
          (recorded.length * CHECKLIST_ITEMS.length)) *
        100
      : null;
  const net = weekTrades.reduce((sum, t) => sum + t.netPnl, 0);
  // Biggest leak this week: worst of plan/session/direction/day buckets.
  const buckets: LeakGroup[] = [
    { label: "Off-plan", trades: weekTrades.filter((t) => t.followedPlan === false) },
    { label: "Long", trades: weekTrades.filter((t) => t.direction === "long") },
    { label: "Short", trades: weekTrades.filter((t) => t.direction === "short") },
    ...[...new Set(weekTrades.map((t) => canonicalSession(t.session)).filter((s): s is string => !!s))].map(
      (s) => ({
        label: s,
        trades: weekTrades.filter((t) => canonicalSession(t.session) === s),
      }),
    ),
  ];
  const leak = groupRows(buckets)
    .filter((r) => r.net < 0)
    .sort((a, b) => a.net - b.net)[0];

  return (
    <Panel
      title="Weekly discipline score"
      action={
        <span className="num text-xs text-[var(--dim)]">
          {label} · {rangeLabel}
        </span>
      }
    >
      {weekTrades.length === 0 ? (
        <p className="text-sm text-[var(--dim)]">
          No trades this week yet. Your discipline score appears with your first trade.
        </p>
      ) : (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <div className="rounded-lg bg-[var(--surface-2)] px-3 py-2.5">
            <p className="text-[11px] font-bold uppercase tracking-wide text-[var(--dim)]">
              On-plan
            </p>
            <p className="num mt-0.5 text-xl font-bold">{pct(onPlanPct, 0)}</p>
            <p className="num text-xs text-[var(--dim)]">
              {planMarked.filter((t) => t.followedPlan).length} of {planMarked.length} marked
            </p>
            <ProgressBar value={onPlanPct ?? 0} danger={(onPlanPct ?? 0) < 50} />
          </div>
          <div className="rounded-lg bg-[var(--surface-2)] px-3 py-2.5">
            <p className="text-[11px] font-bold uppercase tracking-wide text-[var(--dim)]">
              Checklist
            </p>
            <p className="num mt-0.5 text-xl font-bold">{pct(checklistPct, 0)}</p>
            <p className="num text-xs text-[var(--dim)]">
              {recorded.length > 0
                ? `${recorded.length} of ${weekTrades.length} trades recorded`
                : "Not recorded yet — tick it in Add trade"}
            </p>
            <ProgressBar value={checklistPct ?? 0} danger={(checklistPct ?? 0) < 50} />
          </div>
          <div className="rounded-lg bg-[var(--surface-2)] px-3 py-2.5">
            <p className="text-[11px] font-bold uppercase tracking-wide text-[var(--dim)]">
              Week P&amp;L
            </p>
            <p className={`num mt-0.5 text-xl font-bold ${pnlClass(net)}`}>
              {money(net, currency, true)}
            </p>
            <p className="num text-xs text-[var(--dim)]">
              {weekTrades.length} {weekTrades.length === 1 ? "trade" : "trades"}
            </p>
          </div>
          <div className="rounded-lg bg-[var(--surface-2)] px-3 py-2.5">
            <p className="text-[11px] font-bold uppercase tracking-wide text-[var(--dim)]">
              Biggest leak
            </p>
            {leak ? (
              <>
                <p className="mt-0.5 truncate text-base font-bold text-[var(--loss)]">
                  {leak.label}
                </p>
                <p className="num text-xs text-[var(--dim)]">
                  {money(leak.net, currency, true)} · {leak.count} {leak.count === 1 ? "trade" : "trades"}
                </p>
              </>
            ) : (
              <>
                <p className="mt-0.5 text-base font-bold text-[var(--win)]">None</p>
                <p className="text-xs text-[var(--dim)]">No losing bucket this week</p>
              </>
            )}
          </div>
        </div>
      )}
    </Panel>
  );
}

/** Guardrail breaches/near-misses for today's trades. */
function guardrailWarnings(
  settings: Settings,
  dayTrades: Trade[],
  currency: string,
): string[] {
  const warnings: string[] = [];
  const todayNet = dayTrades.reduce((sum, t) => sum + t.netPnl, 0);
  if (settings.maxTradesPerDay !== null && dayTrades.length >= settings.maxTradesPerDay) {
    warnings.push(
      `${dayTrades.length} trades today — at/over your max of ${settings.maxTradesPerDay} per day.`,
    );
  } else if (
    settings.maxTradesPerDay !== null &&
    dayTrades.length === settings.maxTradesPerDay - 1 &&
    dayTrades.length > 0
  ) {
    warnings.push(
      `${dayTrades.length} trades today — one left before your max of ${settings.maxTradesPerDay}.`,
    );
  }
  if (settings.guardDailyLoss !== null && todayNet <= -settings.guardDailyLoss) {
    warnings.push(
      `Today is ${money(todayNet, currency, true)} — past your ${money(settings.guardDailyLoss, currency)} daily loss guardrail. Stop for the day.`,
    );
  } else if (
    settings.guardDailyLoss !== null &&
    todayNet < 0 &&
    todayNet <= -settings.guardDailyLoss * 0.8
  ) {
    warnings.push(
      `Today is ${money(todayNet, currency, true)} — close to your ${money(settings.guardDailyLoss, currency)} daily loss guardrail.`,
    );
  }
  if (settings.maxLotCap !== null) {
    const over = dayTrades.filter((t) => t.volume !== null && t.volume > (settings.maxLotCap ?? 0));
    if (over.length > 0) {
      warnings.push(
        `${over.length} trade${over.length === 1 ? "" : "s"} today above your ${num(settings.maxLotCap)} lot cap (largest ${num(Math.max(...over.map((t) => t.volume ?? 0)))}).`,
      );
    }
  }
  if (settings.warnFridayLondon) {
    const friLondon = dayTrades.filter(
      (t) =>
        new Date(t.closeTime).getDay() === 5 &&
        (canonicalSession(t.session) ?? "").includes("London"),
    );
    if (friLondon.length > 0) {
      warnings.push("Friday + London trade today — historically your weakest combo.");
    }
  }
  if (settings.warnAfterLoss) {
    const seq = sequenceGroups(dayTrades);
    if (seq.afterLoss.length > 0) {
      warnings.push(
        `${seq.afterLoss.length} trade${seq.afterLoss.length === 1 ? "" : "s"} today taken after a same-day loss.`,
      );
    }
  }
  return warnings;
}

function GuardrailBanner(props: { settings: Settings; allTrades: Trade[] }) {
  const { settings, allTrades } = props;
  const todayKey = dateKey(new Date());
  const todayTrades = allTrades.filter((t) => dateKey(new Date(t.closeTime)) === todayKey);
  const warnings = guardrailWarnings(settings, todayTrades, settings.currency);
  const todayNet = todayTrades.reduce((sum, t) => sum + t.netPnl, 0);
  return (
    <section
      aria-label="Risk guardrails today"
      className={`rounded-xl border p-4 shadow-[var(--shadow-card)] ${
        warnings.length > 0
          ? "border-[var(--loss)]/50 bg-[var(--loss)]/5"
          : "border-[var(--border)] bg-[var(--surface)]"
      }`}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="flex items-center gap-1.5 text-sm font-bold uppercase tracking-wide text-[var(--dim)]">
          <ShieldAlert size={15} /> Guardrails today
        </h2>
        <p className="num text-xs text-[var(--dim)]">
          {todayTrades.length} trades ·{" "}
          <span className={`font-bold ${pnlClass(todayNet)}`}>
            {money(todayNet, settings.currency, true)}
          </span>
          {settings.maxLotCap !== null ? ` · lot cap ${num(settings.maxLotCap)}` : ""}
          {settings.guardDailyLoss !== null
            ? ` · daily loss ${money(settings.guardDailyLoss, settings.currency)}`
            : ""}
          {settings.maxTradesPerDay !== null ? ` · max ${settings.maxTradesPerDay}/day` : ""}
        </p>
      </div>
      {warnings.length > 0 ? (
        <ul className="mt-2 flex flex-col gap-1">
          {warnings.map((w) => (
            <li key={w} className="flex items-start gap-2 text-sm font-semibold text-[var(--loss)]">
              <ShieldAlert size={15} className="mt-0.5 shrink-0" /> {w}
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-1.5 flex items-center gap-1.5 text-sm text-[var(--dim)]">
          <Check size={15} className="text-[var(--win)]" />
          {todayTrades.length === 0
            ? "No trades yet today — guardrails are armed. Edit them in Account."
            : "Inside all your guardrails today. Edit them in Account."}
        </p>
      )}
    </section>
  );
}

function RiskPanel(props: { settings: Settings; allTrades: Trade[] }) {
  const { settings, allTrades } = props;
  if (settings.startingBalance === null) {
    return (
      <section className="flex items-start gap-3 rounded-xl border border-[var(--highlight)]/50 bg-[var(--surface)] p-4 shadow-[var(--shadow-card)]">
        <ShieldAlert className="mt-0.5 shrink-0 text-[var(--highlight)]" size={20} />
        <p className="text-sm leading-6">
          <strong>Set your account size and limits</strong> in the Account tab to unlock
          drawdown headroom, daily-loss distance and profit-target progress for your{" "}
          {settings.firmName} account.
        </p>
      </section>
    );
  }
  const start = settings.startingBalance;
  const currency = settings.currency;
  const totalNet = allTrades.reduce((s, t) => s + t.netPnl, 0);
  const balance = start + totalNet;
  const todayKey = dateKey(new Date());
  const todayNet = allTrades
    .filter((t) => dateKey(new Date(t.closeTime)) === todayKey)
    .reduce((s, t) => s + t.netPnl, 0);

  const maxDdAmount =
    settings.maxDrawdownPct !== null ? (start * settings.maxDrawdownPct) / 100 : null;
  const floor = maxDdAmount !== null ? start - maxDdAmount : null;
  const headroom = floor !== null ? balance - floor : null;
  const dailyLimit =
    settings.dailyLossPct !== null ? (start * settings.dailyLossPct) / 100 : null;
  const dailyRemaining = dailyLimit !== null ? dailyLimit + Math.min(todayNet, 0) : null;
  const targetAmount =
    settings.profitTargetPct !== null ? (start * settings.profitTargetPct) / 100 : null;
  const targetProgress =
    targetAmount !== null && targetAmount > 0 ? (totalNet / targetAmount) * 100 : null;

  return (
    <section
      aria-label="Prop firm risk limits"
      className="grid gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-[var(--shadow-card)] p-4 sm:grid-cols-3"
    >
      <div>
        <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-[var(--dim)]">
          <ShieldAlert size={13} /> Max drawdown headroom
        </p>
        {headroom !== null && maxDdAmount !== null ? (
          <>
            <p className={`num mt-1 text-2xl font-bold ${headroom <= maxDdAmount * 0.25 ? "text-[var(--loss)]" : ""}`}>
              {money(headroom, currency)}
            </p>
            <p className="text-xs text-[var(--dim)]">
              Floor {money(floor ?? 0, currency)} · limit {num(settings.maxDrawdownPct, 1)}% (
              {money(maxDdAmount, currency)})
            </p>
            <ProgressBar value={(headroom / maxDdAmount) * 100} danger={headroom <= maxDdAmount * 0.25} />
          </>
        ) : (
          <p className="mt-1 text-sm text-[var(--dim)]">Set max drawdown % in Account.</p>
        )}
      </div>
      <div>
        <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-[var(--dim)]">
          <TrendingDown size={13} /> Today vs daily loss limit
        </p>
        {dailyLimit !== null && dailyRemaining !== null ? (
          <>
            <p className={`num mt-1 text-2xl font-bold ${pnlClass(todayNet)}`}>
              {money(todayNet, currency, true)}
            </p>
            <p className="text-xs text-[var(--dim)]">
              {money(Math.max(dailyRemaining, 0), currency)} of {money(dailyLimit, currency)}{" "}
              daily limit left ({num(settings.dailyLossPct, 1)}%)
            </p>
            <ProgressBar
              value={(Math.max(dailyRemaining, 0) / dailyLimit) * 100}
              danger={dailyRemaining <= dailyLimit * 0.25}
            />
          </>
        ) : (
          <p className="mt-1 text-sm text-[var(--dim)]">Set daily drawdown % in Account.</p>
        )}
      </div>
      <div>
        <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-[var(--dim)]">
          <Target size={13} /> Profit target progress
        </p>
        {targetAmount !== null && targetProgress !== null ? (
          <>
            <p className="num mt-1 text-2xl font-bold">
              {pct(Math.max(targetProgress, 0), 0)}
              <span className="text-sm font-medium text-[var(--dim)]">
                {" "}
                of {money(targetAmount, currency)}
              </span>
            </p>
            <p className="text-xs text-[var(--dim)]">
              {totalNet >= targetAmount
                ? "Target reached"
                : `${money(targetAmount - totalNet, currency)} to go (${num(settings.profitTargetPct, 1)}%)`}
            </p>
            <ProgressBar value={targetProgress} />
          </>
        ) : (
          <p className="mt-1 text-sm text-[var(--dim)]">Set profit target % in Account.</p>
        )}
      </div>
    </section>
  );
}

function ProgressBar(props: { value: number; danger?: boolean }) {
  const clamped = Math.max(0, Math.min(100, props.value));
  return (
    <div
      className="mt-2 h-1.5 overflow-hidden rounded-full bg-[var(--border)]"
      role="progressbar"
      aria-valuenow={Math.round(clamped)}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <div
        className={`h-full rounded-full ${props.danger ? "bg-[var(--loss)]" : "bg-[var(--highlight)]"}`}
        style={{ width: `${clamped}%` }}
      />
    </div>
  );
}

function CalendarPanel(props: {
  days: DailyPoint[];
  currency: string;
  cursorMonth: string;
  onCursorMonthChange: (month: string) => void;
  selectedDate: string | null;
  hoverDate: string | null;
  onSelectDate: (date: string) => void;
  onHoverDate: (date: string | null) => void;
}) {
  const { selectedDate, hoverDate } = props;
  const setSelectedDate = props.onSelectDate;
  const setHoverDate = props.onHoverDate;
  const setCursorMonth = props.onCursorMonthChange;

  // Only days inside the shared Daily P&L range appear, so the month total
  // always equals the sum of that month's chart bars.
  const allDays = props.days;
  const byDate = useMemo(() => new Map(allDays.map((d) => [d.date, d])), [allDays]);
  const monthKey = props.cursorMonth;
  const [year = 1970, monthNum = 1] = monthKey.split("-").map(Number);
  const month = monthNum - 1;
  const cursor = new Date(year, month, 1);
  const firstDow = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const monthDays = allDays.filter((d) => d.date.startsWith(monthKey));
  const maxAbs = Math.max(1, ...monthDays.map((d) => Math.abs(d.net)));
  const monthNet = Math.round(monthDays.reduce((sum, d) => sum + d.net, 0) * 100) / 100;
  const selected = selectedDate ? (byDate.get(selectedDate) ?? null) : null;

  const shiftMonth = (delta: number) => {
    const next = new Date(year, month + delta, 1);
    setCursorMonth(
      `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, "0")}`,
    );
  };

  const cells: (number | null)[] = [
    ...Array.from({ length: firstDow }, () => null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ];

  return (
    <Panel
      title="P&L calendar"
      action={
        <div className="flex items-center gap-1">
          <button
            type="button"
            aria-label="Previous month"
            onClick={() => shiftMonth(-1)}
            className="rounded-md p-1 text-[var(--dim)]"
          >
            <ChevronLeft size={18} />
          </button>
          <span className="min-w-28 text-center text-sm font-bold">
            {cursor.toLocaleDateString("en-IN", { month: "long", year: "numeric" })}
          </span>
          <button
            type="button"
            aria-label="Next month"
            onClick={() => shiftMonth(1)}
            className="rounded-md p-1 text-[var(--dim)]"
          >
            <ChevronRight size={18} />
          </button>
        </div>
      }
    >
      <p className="num mb-2 text-sm">
        Month net{" "}
        <span className={`font-bold ${pnlClass(monthNet)}`}>
          {money(monthNet, props.currency, true)}
        </span>
        <span className="text-xs text-[var(--dim)]">
          {" "}
          · {monthDays.length} trading {monthDays.length === 1 ? "day" : "days"}
        </span>
      </p>
      <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-bold text-[var(--dim)]">
        {["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"].map((d) => (
          <span key={d} className="py-1">
            {d}
          </span>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-1">
        {cells.map((day, i) => {
          if (day === null) return <span key={`blank-${i}`} />;
          const key = `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
          const entry = byDate.get(key);
          const intensity = entry ? 10 + Math.round((Math.abs(entry.net) / maxAbs) * 42) : 0;
          const isSelected = key === selectedDate;
          const isHovered = key === hoverDate;
          return (
            <button
              key={key}
              type="button"
              disabled={!entry}
              onClick={() => setSelectedDate(key)}
              onMouseEnter={() => entry && setHoverDate(key)}
              onMouseLeave={() => setHoverDate(null)}
              onFocus={() => entry && setHoverDate(key)}
              onBlur={() => setHoverDate(null)}
              aria-pressed={entry ? isSelected : undefined}
              aria-label={
                entry
                  ? `${entry.fullLabel}: ${money(entry.net, props.currency, true)} from ${entry.count} trades, ${entry.wins} wins, ${entry.losses} losses`
                  : key
              }
              className={`flex min-h-12 flex-col items-center justify-center rounded-md px-0.5 py-1 ${
                entry ? "" : "text-[var(--dim)]/60"
              }`}
              style={{
                background: entry
                  ? `color-mix(in srgb, ${entry.net >= 0 ? "var(--win)" : "var(--loss)"} ${intensity}%, transparent)`
                  : "var(--surface-2)",
                boxShadow: isSelected
                  ? "inset 0 0 0 2px var(--highlight)"
                  : isHovered
                    ? "inset 0 0 0 2px color-mix(in srgb, var(--highlight) 55%, transparent)"
                    : undefined,
              }}
            >
              <span className="text-xs font-bold">{day}</span>
              {entry && (
                <span className="num whitespace-nowrap text-[9px] font-semibold leading-tight tracking-tight sm:text-[10px]">
                  {entry.net > 0 ? "+" : entry.net < 0 ? "−" : ""}
                  {Number(Math.abs(entry.net).toFixed(2))}
                </span>
              )}
            </button>
          );
        })}
      </div>
      {!selected && (
        <p className="mt-2 flex items-center gap-1 text-xs text-[var(--dim)]">
          <CalendarDays size={13} />
          <span>Tap a day to see its detail.</span>
        </p>
      )}
    </Panel>
  );
}

function BreakdownPanel(props: {
  title: string;
  trades: Trade[];
  currency: string;
  pick: (t: Trade) => string | null;
}) {
  const rows = breakdown(props.trades, props.pick);
  const maxAbs = Math.max(1, ...rows.map((r) => Math.abs(r.netPnl)));
  return (
    <Panel title={props.title}>
      <div className="flex flex-col">
        {rows.map((r) => (
          <div key={r.label} className="border-b border-[var(--border)] py-2 last:border-0">
            <div className="flex items-baseline justify-between gap-2">
              <span className="min-w-0 truncate text-sm font-semibold">{r.label}</span>
              <span className={`num text-sm font-bold ${pnlClass(r.netPnl)}`}>
                {money(r.netPnl, props.currency, true)}
              </span>
            </div>
            <div className="num mt-0.5 flex flex-wrap gap-x-3 text-xs text-[var(--dim)]">
              <span>{r.count} {r.count === 1 ? "trade" : "trades"}</span>
              <span>{pct(r.winRate, 0)} win</span>
              <span>PF {r.profitFactor !== null ? num(r.profitFactor) : "—"}</span>
              <span>{formatRR(r.avgR)} avg</span>
            </div>
            <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-[var(--border)]">
              <div
                className={`h-full rounded-full ${r.netPnl >= 0 ? "bg-[var(--win)]" : "bg-[var(--loss)]"}`}
                style={{ width: `${Math.max(2, (Math.abs(r.netPnl) / maxAbs) * 100)}%` }}
              />
            </div>
          </div>
        ))}
      </div>
    </Panel>
  );
}

function TradeList(props: {
  trades: Trade[];
  currency: string;
  totalCount: number;
  onOpen: (t: Trade) => void;
  onImport: () => void;
  onDeleted: (msg: string) => void;
  onError: (msg: string) => void;
}) {
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const remove = useMutation({
    mutationFn: (id: number) => api.deleteTrade({ id }),
    onSuccess: () => {
      setConfirmDeleteId(null);
      props.onDeleted("Trade deleted.");
    },
    onError: (err) => props.onError(`Couldn't delete: ${err.message}`),
  });
  if (props.totalCount === 0) {
    return (
      <div className="py-12 text-center">
        <p className="text-sm text-[var(--dim)]">No trades yet.</p>
        <button
          type="button"
          onClick={props.onImport}
          className="mt-3 rounded-lg bg-[var(--accent)] px-4 py-2 font-bold text-[var(--on-accent)]"
        >
          Import your CSV export
        </button>
      </div>
    );
  }
  if (props.trades.length === 0) {
    return <p className="py-10 text-center text-sm text-[var(--dim)]">No trades match these filters.</p>;
  }
  const untagged = props.trades.filter((t) => !t.setup || !t.session).length;
  const netPnl = props.trades.reduce((sum, t) => sum + t.netPnl, 0);
  const headClass =
    "sticky top-0 z-10 whitespace-nowrap bg-[var(--surface-2)] px-3 py-2.5 text-left text-[11px] font-bold uppercase tracking-wide text-[var(--dim)]";
  const cellClass = "whitespace-nowrap px-3 py-2.5 align-middle text-sm";
  return (
    <section aria-label="Trade list">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-sm text-[var(--dim)]">
          {props.trades.length} trades
          {untagged > 0 ? ` · ${untagged} still need setup/session tags — tap a row to journal it` : ""}
        </p>
        <p className="num text-sm">
          <span className="text-[var(--dim)]">Net </span>
          <span className={`font-bold ${pnlClass(netPnl)}`}>
            {money(netPnl, props.currency, true)}
          </span>
        </p>
      </div>
      <div className="max-h-[72vh] overflow-auto rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-[var(--shadow-card)]">
        <table className="w-full min-w-[1120px] border-collapse">
          <caption className="sr-only">
            Trades table. Tap a row to open and edit that trade.
          </caption>
          <thead>
            <tr className="border-b border-[var(--border)]">
              <th scope="col" className={`${headClass} text-right`}>#</th>
              <th scope="col" className={headClass}>Date</th>
              <th scope="col" className={headClass}>Pair</th>
              <th scope="col" className={headClass}>Direction</th>
              <th scope="col" className={`${headClass} text-right`}>Lot</th>
              <th scope="col" className={headClass}>Session</th>
              <th scope="col" className={headClass}>Setup</th>
              <th scope="col" className={`${headClass} text-right`}>R:R</th>
              <th scope="col" className={`${headClass} text-right`}>P&amp;L</th>
              <th scope="col" className={headClass}>Checklist</th>
              <th scope="col" className={headClass}>Result</th>
              <th scope="col" className={`${headClass} text-right`}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {props.trades.map((t, index) => {
              const r = tradeR(t);
              const tradeLabel = `${t.symbol} ${t.direction === "long" ? "long" : "short"} trade from ${fmtDateTime(t.closeTime)}`;
              const result = t.netPnl > 0 ? "Win" : t.netPnl < 0 ? "Loss" : "BE";
              return (
                <Fragment key={t.id}>
                  <tr
                    onClick={() => props.onOpen(t)}
                    className={`cursor-pointer border-b border-[var(--border)] transition-colors hover:bg-[var(--surface-2)] ${
                      index % 2 === 1 ? "bg-[var(--surface-2)]/40" : ""
                    }`}
                  >
                    <td className={`${cellClass} num text-right text-[var(--dim)]`}>
                      {props.trades.length - index}
                    </td>
                    <td className={`${cellClass} num text-[var(--dim)]`}>
                      {fmtDateTime(t.closeTime)}
                    </td>
                    <td className={cellClass}>
                      <button
                        type="button"
                        aria-label={`Open ${tradeLabel}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          props.onOpen(t);
                        }}
                        className="flex min-h-0 items-center gap-1.5 font-bold"
                      >
                        {canonicalSymbol(t.symbol)}
                        {t.screenshotUrl && (
                          <ImagePlus size={13} className="text-[var(--dim)]" aria-label="Has screenshot" />
                        )}
                      </button>
                    </td>
                    <td className={cellClass}>
                      <span
                        className={`inline-flex items-center gap-1 text-xs font-bold ${
                          t.direction === "long" ? "text-[var(--win)]" : "text-[var(--loss)]"
                        }`}
                      >
                        {t.direction === "long" ? (
                          <TrendingUp size={14} />
                        ) : (
                          <TrendingDown size={14} />
                        )}
                        {t.direction === "long" ? "LONG" : "SHORT"}
                      </span>
                    </td>
                    <td className={`${cellClass} num text-right`}>
                      {t.volume !== null ? num(t.volume) : "—"}
                    </td>
                    <td className={cellClass}>
                      {canonicalSession(t.session) ?? (
                        <span className="text-[var(--dim)]">Untagged</span>
                      )}
                    </td>
                    <td className={cellClass}>
                      {t.setup ? (
                        <span className="font-semibold text-[var(--highlight)]">
                          {canonicalSetup(t.setup)}
                        </span>
                      ) : (
                        <span className="text-[var(--dim)]">Untagged</span>
                      )}
                      {t.followedPlan === false && (
                        <span className="ml-2 text-xs font-semibold text-[var(--loss)]">Off-plan</span>
                      )}
                      {t.followedPlan === true && (
                        <span className="ml-2 text-xs font-semibold text-[var(--win)]">On-plan</span>
                      )}
                      {tradeFeel(t) && (
                        <span className="ml-2 text-xs text-[var(--dim)]">{tradeFeel(t)}</span>
                      )}
                    </td>
                    <td className={`${cellClass} num text-right`}>
                      {formatRR(r)}
                    </td>
                    <td className={`${cellClass} num text-right font-bold ${pnlClass(t.netPnl)}`}>
                      {money(t.netPnl, props.currency, true)}
                    </td>
                    <td className={`${cellClass} num`}>
                      {t.checklist !== null ? (
                        <span
                          className={
                            t.checklist.length >= 5
                              ? "font-bold text-[var(--win)]"
                              : "font-semibold text-[var(--highlight)]"
                          }
                          aria-label={`Checklist ${t.checklist.length} of 5`}
                        >
                          {t.checklist.length}/5
                        </span>
                      ) : (
                        <span className="text-[var(--dim)]">—</span>
                      )}
                    </td>
                    <td className={cellClass}>
                      <span
                        className={`inline-block rounded-full px-2 py-0.5 text-xs font-bold ${
                          result === "Win"
                            ? "bg-[var(--win)]/15 text-[var(--win)]"
                            : result === "Loss"
                              ? "bg-[var(--loss)]/15 text-[var(--loss)]"
                              : "bg-[var(--surface-2)] text-[var(--dim)]"
                        }`}
                      >
                        {result}
                      </span>
                    </td>
                    <td className={`${cellClass} text-right`}>
                      <button
                        type="button"
                        aria-label={`Delete ${tradeLabel}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          setConfirmDeleteId(t.id);
                        }}
                        className="inline-flex min-h-0 items-center gap-1 rounded-lg border border-[var(--loss)]/60 bg-[var(--loss)]/5 px-2.5 py-1.5 text-xs font-bold text-[var(--loss)]"
                      >
                        <Trash2 size={13} /> Delete
                      </button>
                    </td>
                  </tr>
                  {confirmDeleteId === t.id && (
                    <tr key={`${t.id}-confirm`} className="border-b border-[var(--border)] bg-[var(--surface-2)]">
                      <td colSpan={12} className="px-3 py-3">
                        <div
                          role="alertdialog"
                          aria-label={`Confirm deleting ${tradeLabel}`}
                          className="sticky left-3 flex w-[min(88vw,560px)] flex-wrap items-center gap-3"
                        >
                          <p className="text-sm font-semibold">
                            Delete this {t.symbol} {t.direction === "long" ? "LONG" : "SHORT"} trade (
                            {money(t.netPnl, props.currency, true)})? This can&apos;t be undone.
                          </p>
                          <div className="flex gap-2">
                            <button
                              type="button"
                              disabled={remove.isPending}
                              onClick={() => setConfirmDeleteId(null)}
                              className="rounded-lg border border-[var(--border)] px-4 py-2 text-sm font-semibold disabled:opacity-50"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              aria-label={`Confirm delete ${tradeLabel}`}
                              disabled={remove.isPending}
                              onClick={() => remove.mutate(t.id)}
                              className="flex items-center gap-1.5 rounded-lg bg-[var(--loss)] px-4 py-2 text-sm font-bold text-[var(--on-loss)] disabled:opacity-50"
                            >
                              <Trash2 size={16} />
                              {remove.isPending ? "Deleting…" : "Delete trade"}
                            </button>
                          </div>
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
          <tfoot>
            <tr className="bg-[var(--surface-2)] font-bold">
              <td colSpan={9} className="px-3 py-2.5 text-sm">
                Total · {props.trades.length} trades
              </td>
              <td className={`num px-3 py-2.5 text-right text-sm ${pnlClass(netPnl)}`}>
                {money(netPnl, props.currency, true)}
              </td>
              <td colSpan={2} />
            </tr>
          </tfoot>
        </table>
      </div>
      <p className="mt-2 text-xs text-[var(--dim)] sm:hidden">
        Swipe the table sideways to see all columns. Tap a row to open the trade.
      </p>
    </section>
  );
}

function ImportView(props: {
  imports: { id: number; filename: string; rowsTotal: number; rowsImported: number; rowsSkipped: number; createdAt: string }[];
  onDone: (msg: string) => void;
  onError: (msg: string) => void;
}) {
  const [table, setTable] = useState<CsvTable | null>(null);
  const [filename, setFilename] = useState("");
  const [mapping, setMapping] = useState<Record<FieldKey, number> | null>(null);
  const [datePref, setDatePref] = useState<DatePreference>("dmy");
  const [pnlIsNet, setPnlIsNet] = useState(true);
  const [pasteText, setPasteText] = useState("");
  const [showPaste, setShowPaste] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const loadText = (text: string, name: string) => {
    const parsed = parseCsv(text);
    if (parsed.headers.length < 2 || parsed.rows.length === 0) {
      props.onError("That file doesn't look like a trade-history CSV (no data rows found).");
      return;
    }
    setTable(parsed);
    setFilename(name);
    setMapping(guessMapping(parsed.headers));
  };

  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    loadText(await file.text(), file.name);
    e.target.value = "";
  };

  const notion = table ? isNotionExport(table.headers) : false;

  const converted = useMemo(() => {
    if (!table || !mapping) return null;
    const results = convertRows(table.rows, mapping, { datePref, pnlIsNet, notion });
    const ready = results.flatMap((r) => (r.ok ? [r.trade] : []));
    const errors = results.flatMap((r) => (r.ok ? [] : [r.reason]));
    return { ready, errors };
  }, [table, mapping, datePref, pnlIsNet, notion]);

  const missingRequired =
    mapping !== null
      ? REQUIRED_FIELDS.filter((f) => (mapping[f] ?? -1) < 0)
      : REQUIRED_FIELDS;

  const importMutation = useMutation({
    mutationFn: () =>
      api.importTrades({
        filename: filename || "pasted.csv",
        trades: (converted?.ready ?? []).map((t) => ({ ...t })),
      }),
    onSuccess: (res) => {
      setTable(null);
      setMapping(null);
      props.onDone(
        `Synced ${res.imported} new trade${res.imported === 1 ? "" : "s"}` +
          (res.skipped > 0 ? ` · ${res.skipped} duplicates skipped` : "") +
          ".",
      );
    },
    onError: (err) => props.onError(`Import failed: ${err.message}`),
  });

  return (
    <div className="flex flex-col gap-4">
      <Panel title="Sync trades from CSV">
        <ol className="list-decimal space-y-1 pl-5 text-sm leading-6 text-[var(--dim)]">
          <li>Export your trade history as CSV from The Funded Room, or export your Notion Trading Journal database as CSV.</li>
          <li>Upload it here — columns are detected automatically (Notion session, setup, logic, mistake and planned R:R included), check the mapping.</li>
          <li>Import. Re-importing a newer export only adds new trades; duplicates are skipped.</li>
        </ol>
        <input
          ref={fileRef}
          type="file"
          accept=".csv,text/csv,text/plain"
          aria-label="Choose CSV export file"
          className="hidden"
          onChange={onFile}
        />
        <div className="mt-4 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="flex items-center gap-2 rounded-lg bg-[var(--accent)] px-5 py-3 font-bold text-[var(--on-accent)]"
          >
            <Upload size={18} /> Choose CSV file
          </button>
          <button
            type="button"
            onClick={() => setShowPaste((v) => !v)}
            className="rounded-lg border border-[var(--border)] bg-[var(--surface-2)] px-4 py-3 text-sm font-semibold"
          >
            {showPaste ? "Hide paste box" : "Or paste CSV text"}
          </button>
        </div>
        {showPaste && (
          <div className="mt-3">
            <label htmlFor="paste-csv" className="text-xs font-semibold text-[var(--dim)]">
              Paste the full CSV export, including the header row
            </label>
            <textarea
              id="paste-csv"
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
              rows={6}
              className="num mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--surface-2)] p-3 text-xs"
              placeholder={"Ticket,Symbol,Type,Volume,Open Time,Close Time,Open Price,Close Price,Profit\n…"}
            />
            <button
              type="button"
              disabled={!pasteText.trim()}
              onClick={() => loadText(pasteText, "pasted-export.csv")}
              className="mt-2 rounded-lg border border-[var(--border)] bg-[var(--surface-2)] px-4 py-2 text-sm font-semibold disabled:opacity-50"
            >
              Read pasted CSV
            </button>
          </div>
        )}
      </Panel>

      {table && mapping && converted && (
        <Panel title={`Check mapping — ${filename} (${table.rows.length} rows)`}>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {(Object.keys(FIELD_LABELS) as FieldKey[]).map((field) => (
              <label
                key={field}
                className="flex flex-col gap-1 text-xs font-semibold text-[var(--dim)]"
              >
                {FIELD_LABELS[field]}
                {REQUIRED_FIELDS.includes(field) ? " *" : ""}
                <select
                  aria-label={`Column for ${FIELD_LABELS[field]}`}
                  value={mapping[field]}
                  onChange={(e) =>
                    setMapping({ ...mapping, [field]: Number(e.target.value) })
                  }
                  className="rounded-lg border border-[var(--border)] bg-[var(--surface-2)] px-2 py-2 text-sm font-medium text-[var(--text)]"
                >
                  <option value={-1}>Not in file</option>
                  {table.headers.map((h, i) => (
                    <option key={i} value={i}>
                      {h}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>

          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <fieldset>
              <legend className="text-xs font-semibold text-[var(--dim)]">
                Ambiguous dates like 03/04/2026 mean
              </legend>
              <div className="mt-1 flex gap-2">
                {(
                  [
                    ["dmy", "3 Apr (day first)"],
                    ["mdy", "Mar 4 (month first)"],
                  ] as [DatePreference, string][]
                ).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={datePref === value}
                    onClick={() => setDatePref(value)}
                    className={`rounded-lg px-3 py-2 text-sm font-semibold ${
                      datePref === value
                        ? "bg-[var(--accent)] text-[var(--on-accent)]"
                        : "border border-[var(--border)] bg-[var(--surface-2)]"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </fieldset>
            <fieldset>
              <legend className="text-xs font-semibold text-[var(--dim)]">
                The Profit / P&L column is
              </legend>
              <div className="mt-1 flex gap-2">
                <button
                  type="button"
                  aria-pressed={pnlIsNet}
                  onClick={() => setPnlIsNet(true)}
                  className={`rounded-lg px-3 py-2 text-sm font-semibold ${
                    pnlIsNet
                      ? "bg-[var(--accent)] text-[var(--on-accent)]"
                      : "border border-[var(--border)] bg-[var(--surface-2)]"
                  }`}
                >
                  Already net
                </button>
                <button
                  type="button"
                  aria-pressed={!pnlIsNet}
                  onClick={() => setPnlIsNet(false)}
                  className={`rounded-lg px-3 py-2 text-sm font-semibold ${
                    !pnlIsNet
                      ? "bg-[var(--accent)] text-[var(--on-accent)]"
                      : "border border-[var(--border)] bg-[var(--surface-2)]"
                  }`}
                >
                  Gross — subtract fees
                </button>
              </div>
            </fieldset>
          </div>

          <p className="mt-3 text-xs text-[var(--dim)]">
            Times without a timezone are read as your local time. Check the preview dates
            against your history before importing.
          </p>
          {notion && (
            <p className="mt-2 text-xs text-[var(--dim)]">
              Notion Trading Journal export detected: rows dedupe by Property number, dates
              read day-first, and each trade's R:R is derived from its planned R:R
              (a win keeps the planned ratio, e.g. 1:2; a loss shows 1:1), with the planned R:R kept in the trade notes.
              Screenshots from a Notion zip export aren't in the CSV — attach them per trade
              from the Trades tab.
            </p>
          )}

          {missingRequired.length > 0 && (
            <p role="alert" className="mt-3 text-sm font-semibold text-[var(--loss)]">
              Map these required columns first:{" "}
              {missingRequired.map((f) => FIELD_LABELS[f]).join(", ")}
            </p>
          )}

          <div className="mt-4 overflow-x-auto">
            <table className="num w-full min-w-[560px] text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--border)] text-[var(--dim)]">
                  <th className="py-2 pr-2 font-semibold">Closed</th>
                  <th className="py-2 pr-2 font-semibold">Symbol</th>
                  <th className="py-2 pr-2 font-semibold">Side</th>
                  <th className="py-2 pr-2 font-semibold">Lots</th>
                  <th className="py-2 pr-2 font-semibold">Entry → Exit</th>
                  <th className="py-2 font-semibold">Net P&L</th>
                </tr>
              </thead>
              <tbody>
                {converted.ready.slice(0, 6).map((t, i) => (
                  <tr key={i} className="border-b border-[var(--border)]/60">
                    <td className="py-2 pr-2">{fmtDateTime(t.closeTime)}</td>
                    <td className="py-2 pr-2 font-semibold">{t.symbol}</td>
                    <td className="py-2 pr-2">{t.direction === "long" ? "LONG" : "SHORT"}</td>
                    <td className="py-2 pr-2">{t.volume !== null ? num(t.volume) : "—"}</td>
                    <td className="py-2 pr-2">
                      {t.openPrice !== null ? num(t.openPrice) : "—"} →{" "}
                      {t.closePrice !== null ? num(t.closePrice) : "—"}
                    </td>
                    <td className={`py-2 font-bold ${pnlClass(t.netPnl)}`}>
                      {num(t.netPnl)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <p className="mt-3 text-sm">
            <strong>{converted.ready.length}</strong> of {table.rows.length} rows ready
            {converted.errors.length > 0 && (
              <span className="text-[var(--loss)]">
                {" "}
                · {converted.errors.length} unreadable ({converted.errors[0]})
              </span>
            )}
          </p>
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              disabled={
                converted.ready.length === 0 ||
                missingRequired.length > 0 ||
                importMutation.isPending
              }
              onClick={() => importMutation.mutate()}
              className="rounded-lg bg-[var(--accent)] px-5 py-3 font-bold text-[var(--on-accent)] disabled:opacity-50"
            >
              {importMutation.isPending
                ? "Importing…"
                : `Import ${converted.ready.length} trades`}
            </button>
            <button
              type="button"
              onClick={() => {
                setTable(null);
                setMapping(null);
              }}
              className="rounded-lg border border-[var(--border)] px-4 py-3 text-sm font-semibold"
            >
              Cancel
            </button>
          </div>
        </Panel>
      )}

      {props.imports.length > 0 && (
        <Panel title="Sync history">
          <ul className="flex flex-col">
            {props.imports.map((b) => (
              <li
                key={b.id}
                className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[var(--border)] py-2 text-sm last:border-0"
              >
                <span className="min-w-0 truncate font-medium">{b.filename}</span>
                <span className="num text-xs text-[var(--dim)]">
                  {fmtDateTime(b.createdAt)} · {b.rowsImported} new · {b.rowsSkipped} duplicates
                </span>
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </div>
  );
}

function SettingsView(props: {
  settings: Settings;
  trades: Trade[];
  onSaved: (msg: string) => void;
  onError: (msg: string) => void;
}) {
  const s = props.settings;
  const [firmName, setFirmName] = useState(s.firmName);
  const [accountLabel, setAccountLabel] = useState(s.accountLabel);
  const [startingBalance, setStartingBalance] = useState(
    s.startingBalance !== null ? String(s.startingBalance) : "",
  );
  const [currency, setCurrency] = useState(s.currency);
  const [dailyLossPct, setDailyLossPct] = useState(
    s.dailyLossPct !== null ? String(s.dailyLossPct) : "",
  );
  const [maxDrawdownPct, setMaxDrawdownPct] = useState(
    s.maxDrawdownPct !== null ? String(s.maxDrawdownPct) : "",
  );
  const [profitTargetPct, setProfitTargetPct] = useState(
    s.profitTargetPct !== null ? String(s.profitTargetPct) : "",
  );
  const [maxLotCap, setMaxLotCap] = useState(
    s.maxLotCap !== null ? String(s.maxLotCap) : "",
  );
  const [guardDailyLoss, setGuardDailyLoss] = useState(
    s.guardDailyLoss !== null ? String(s.guardDailyLoss) : "",
  );
  const [maxTradesPerDay, setMaxTradesPerDay] = useState(
    s.maxTradesPerDay !== null ? String(s.maxTradesPerDay) : "",
  );
  const [warnFridayLondon, setWarnFridayLondon] = useState(s.warnFridayLondon);
  const [warnAfterLoss, setWarnAfterLoss] = useState(s.warnAfterLoss);
  const [confirmClear, setConfirmClear] = useState("");

  const parseOptional = (v: string): number | null => {
    const n = Number(v);
    return v.trim() !== "" && Number.isFinite(n) ? n : null;
  };

  const save = useMutation({
    mutationFn: () =>
      api.updateSettings({
        firmName: firmName.trim() || "The Funded Room",
        accountLabel: accountLabel.trim(),
        startingBalance: parseOptional(startingBalance),
        currency,
        dailyLossPct: parseOptional(dailyLossPct),
        maxDrawdownPct: parseOptional(maxDrawdownPct),
        profitTargetPct: parseOptional(profitTargetPct),
        maxLotCap: parseOptional(maxLotCap),
        guardDailyLoss: parseOptional(guardDailyLoss),
        maxTradesPerDay:
          parseOptional(maxTradesPerDay) !== null
            ? Math.round(parseOptional(maxTradesPerDay) ?? 0)
            : null,
        warnFridayLondon,
        warnAfterLoss,
      }),
    onSuccess: () => props.onSaved("Account settings saved."),
    onError: (err) => props.onError(`Couldn't save settings: ${err.message}`),
  });

  const clear = useMutation({
    mutationFn: () => api.clearAllTrades({ confirm: "DELETE ALL" }),
    onSuccess: (res) => {
      setConfirmClear("");
      props.onSaved(`Deleted ${res.deleted} trades. Journal is empty.`);
    },
    onError: (err) => props.onError(`Couldn't clear trades: ${err.message}`),
  });

  const exportCsv = () => {
    const header =
      "Ticket,Symbol,Direction,Volume,Open Time,Close Time,Open Price,Close Price,Stop Loss,Take Profit,Net P&L,Commission,Swap,Setup,Session,Bias,Followed Plan,Mistake,Feel,Checklist,Notes";
    const esc = (v: string | number | null) => {
      const str = v === null ? "" : String(v);
      return /[",\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
    };
    const lines = props.trades.map((t) =>
      [
        t.externalId,
        t.symbol,
        t.direction === "long" ? "Buy" : "Sell",
        t.volume,
        t.openTime ?? "",
        t.closeTime,
        t.openPrice,
        t.closePrice,
        t.stopLoss,
        t.takeProfit,
        t.netPnl,
        t.commission,
        t.swap,
        t.setup,
        t.session,
        t.bias,
        t.followedPlan === null ? "" : t.followedPlan ? "Yes" : "No",
        t.mistake,
        tradeFeel(t),
        t.checklist !== null ? `${t.checklist.length}/5 (${t.checklist.join(", ")})` : "",
        t.notes,
      ]
        .map(esc)
        .join(","),
    );
    const blob = new Blob([[header, ...lines].join("\n")], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "trading-journal-export.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  const inputClass =
    "num w-full rounded-lg border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2.5 text-sm text-[var(--text)]";
  const labelClass = "flex flex-col gap-1 text-xs font-semibold text-[var(--dim)]";

  return (
    <div className="flex flex-col gap-4">
      <Panel title="Prop firm account">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className={labelClass}>
            Prop firm
            <input
              aria-label="Prop firm name"
              className={inputClass}
              name="firmName"
              value={firmName}
              onChange={(e) => setFirmName(e.target.value)}
            />
          </label>
          <label className={labelClass}>
            Account label (e.g. 25K Two-Step, Phase 1)
            <input
              aria-label="Account label"
              className={inputClass}
              name="accountLabel"
              value={accountLabel}
              onChange={(e) => setAccountLabel(e.target.value)}
              placeholder="Optional"
            />
          </label>
          <label className={labelClass}>
            Account size / starting balance
            <input
              aria-label="Starting balance"
              className={inputClass}
              inputMode="decimal"
              value={startingBalance}
              onChange={(e) => setStartingBalance(e.target.value)}
              placeholder="e.g. 25000"
            />
          </label>
          <label className={labelClass}>
            Currency
            <select
              aria-label="Account currency"
              className={inputClass}
              value={currency}
              onChange={(e) => setCurrency(e.target.value)}
            >
              {["USD", "INR", "EUR", "GBP"].map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </label>
          <label className={labelClass}>
            Daily drawdown limit %
            <input
              aria-label="Daily drawdown limit percent"
              className={inputClass}
              inputMode="decimal"
              value={dailyLossPct}
              onChange={(e) => setDailyLossPct(e.target.value)}
              placeholder="e.g. 5"
            />
          </label>
          <label className={labelClass}>
            Max drawdown limit %
            <input
              aria-label="Max drawdown limit percent"
              className={inputClass}
              inputMode="decimal"
              value={maxDrawdownPct}
              onChange={(e) => setMaxDrawdownPct(e.target.value)}
              placeholder="e.g. 10"
            />
          </label>
          <label className={labelClass}>
            Profit target %
            <input
              aria-label="Profit target percent"
              className={inputClass}
              inputMode="decimal"
              value={profitTargetPct}
              onChange={(e) => setProfitTargetPct(e.target.value)}
              placeholder="e.g. 8"
            />
          </label>
        </div>
        <p className="mt-3 text-xs leading-5 text-[var(--dim)]">
          Limits are calculated from your starting balance. Leave a field blank if your
          account doesn&apos;t have that rule.
        </p>
        <button
          type="button"
          disabled={save.isPending}
          onClick={() => save.mutate()}
          className="mt-4 rounded-lg bg-[var(--accent)] px-5 py-3 font-bold text-[var(--on-accent)] disabled:opacity-50"
        >
          {save.isPending ? "Saving…" : "Save account settings"}
        </button>
      </Panel>

      <Panel title="Risk guardrails (your rules, editable)">
        <p className="mb-3 text-xs leading-5 text-[var(--dim)]">
          Personal discipline warnings — not your firm&apos;s limits. Defaults are starting
          points (0.10 lot cap, $100 daily loss, max 2 trades/day); change them to your plan.
          Leave a number blank to switch that guardrail off.
        </p>
        <div className="grid gap-3 sm:grid-cols-3">
          <label className={labelClass}>
            Max lot cap
            <input
              aria-label="Max lot cap"
              className={inputClass}
              inputMode="decimal"
              value={maxLotCap}
              onChange={(e) => setMaxLotCap(e.target.value)}
              placeholder="e.g. 0.10"
            />
          </label>
          <label className={labelClass}>
            Daily loss limit ({currency})
            <input
              aria-label="Daily loss guardrail amount"
              className={inputClass}
              inputMode="decimal"
              value={guardDailyLoss}
              onChange={(e) => setGuardDailyLoss(e.target.value)}
              placeholder="e.g. 100"
            />
          </label>
          <label className={labelClass}>
            Max trades per day
            <input
              aria-label="Max trades per day"
              className={inputClass}
              inputMode="numeric"
              value={maxTradesPerDay}
              onChange={(e) => setMaxTradesPerDay(e.target.value)}
              placeholder="e.g. 2"
            />
          </label>
        </div>
        <div className="mt-3 flex flex-col gap-2">
          <label className="flex min-h-11 items-center gap-2.5 text-sm font-medium">
            <input
              type="checkbox"
              aria-label="Warn on Friday London trades"
              checked={warnFridayLondon}
              onChange={(e) => setWarnFridayLondon(e.target.checked)}
              className="h-5 w-5 accent-[var(--accent)]"
            />
            Warn on Friday + London trades
          </label>
          <label className="flex min-h-11 items-center gap-2.5 text-sm font-medium">
            <input
              type="checkbox"
              aria-label="Warn on trades after a same-day loss"
              checked={warnAfterLoss}
              onChange={(e) => setWarnAfterLoss(e.target.checked)}
              className="h-5 w-5 accent-[var(--accent)]"
            />
            Warn when taking another trade after a same-day loss
          </label>
        </div>
        <button
          type="button"
          disabled={save.isPending}
          onClick={() => save.mutate()}
          className="mt-4 rounded-lg bg-[var(--accent)] px-5 py-3 font-bold text-[var(--on-accent)] disabled:opacity-50"
        >
          {save.isPending ? "Saving…" : "Save guardrails"}
        </button>
      </Panel>

      <Panel title="Your data">
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={exportCsv}
            disabled={props.trades.length === 0}
            className="flex items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface-2)] px-4 py-2.5 text-sm font-semibold disabled:opacity-50"
          >
            <Download size={16} /> Export journal as CSV
          </button>
        </div>
        <div className="mt-5 border-t border-[var(--border)] pt-4">
          <p className="text-sm font-bold text-[var(--loss)]">Delete all trades</p>
          <p className="mt-1 text-xs leading-5 text-[var(--dim)]">
            Removes every trade, screenshot and the sync history. Account settings stay.
            Type DELETE ALL to confirm.
          </p>
          <div className="mt-2 flex gap-2">
            <input
              aria-label="Type DELETE ALL to confirm clearing trades"
              className={inputClass}
              value={confirmClear}
              onChange={(e) => setConfirmClear(e.target.value)}
              placeholder="DELETE ALL"
            />
            <button
              type="button"
              disabled={confirmClear !== "DELETE ALL" || clear.isPending}
              onClick={() => clear.mutate()}
              className="shrink-0 rounded-lg bg-[var(--loss)] px-4 py-2.5 text-sm font-bold text-[var(--on-loss)] disabled:opacity-40"
            >
              Delete all
            </button>
          </div>
        </div>
      </Panel>
    </div>
  );
}

function toLocalInput(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function ChipRow(props: {
  label: string;
  options: string[];
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <fieldset>
      <legend className="text-xs font-semibold text-[var(--dim)]">{props.label}</legend>
      <div className="mt-1.5 flex flex-wrap gap-1.5">
        {props.options.map((opt) => (
          <button
            key={opt}
            type="button"
            aria-pressed={props.value === opt}
            onClick={() => props.onChange(props.value === opt ? "" : opt)}
            className={`rounded-full px-3 py-1.5 text-sm font-semibold ${
              props.value === opt
                ? "bg-[var(--accent)] text-[var(--on-accent)]"
                : "border border-[var(--border)] bg-[var(--surface-2)] text-[var(--dim)]"
            }`}
          >
            {opt}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

function TradeSheet(props: {
  trade: Trade | null;
  currency: string;
  settings: Settings;
  allTrades: Trade[];
  onClose: () => void;
  onSaved: (msg: string) => void;
  onError: (msg: string) => void;
  onChanged: () => void;
}) {
  const t = props.trade;
  const [symbol, setSymbol] = useState(t?.symbol ?? "");
  const [direction, setDirection] = useState<"long" | "short">(t?.direction ?? "long");
  const [volume, setVolume] = useState(t?.volume !== null && t?.volume !== undefined ? String(t.volume) : "");
  const [openTime, setOpenTime] = useState(toLocalInput(t?.openTime ?? null));
  const [closeTime, setCloseTime] = useState(
    t ? toLocalInput(t.closeTime) : toLocalInput(new Date().toISOString()),
  );
  const [openPrice, setOpenPrice] = useState(t?.openPrice != null ? String(t.openPrice) : "");
  const [closePrice, setClosePrice] = useState(t?.closePrice != null ? String(t.closePrice) : "");
  const [stopLoss, setStopLoss] = useState(t?.stopLoss != null ? String(t.stopLoss) : "");
  const [takeProfit, setTakeProfit] = useState(t?.takeProfit != null ? String(t.takeProfit) : "");
  const [netPnl, setNetPnl] = useState(t ? String(t.netPnl) : "");
  const [rMultiple, setRMultiple] = useState(t?.rMultiple != null ? formatRR(t.rMultiple, 4) : "");
  const [setup, setSetup] = useState(canonicalSetup(t?.setup ?? null) ?? "");
  const [session, setSession] = useState(canonicalSession(t?.session ?? null) ?? "");
  const [bias, setBias] = useState(t?.bias ?? "");
  const [followedPlan, setFollowedPlan] = useState<boolean | null>(t?.followedPlan ?? null);
  const [mistake, setMistake] = useState(t?.mistake ?? "");
  const [feel, setFeel] = useState(t ? (tradeFeel(t) ?? "") : "");
  const [checklist, setChecklist] = useState<string[] | null>(
    t ? t.checklist : [],
  );
  const [notes, setNotes] = useState(t?.notes ?? "");
  const [screenshotLink, setScreenshotLink] = useState(t?.screenshotLink ?? "");
  const [formError, setFormError] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const shotRef = useRef<HTMLInputElement>(null);

  const parseOpt = (v: string): number | null => {
    const n = Number(v);
    return v.trim() !== "" && Number.isFinite(n) ? n : null;
  };

  const buildPayload = () => ({
    externalId: t?.externalId ?? null,
    symbol: symbol.trim().toUpperCase(),
    direction,
    volume: parseOpt(volume),
    openTime: openTime ? new Date(openTime).toISOString() : null,
    closeTime: new Date(closeTime).toISOString(),
    openPrice: parseOpt(openPrice),
    closePrice: parseOpt(closePrice),
    stopLoss: parseOpt(stopLoss),
    takeProfit: parseOpt(takeProfit),
    netPnl: Number(netPnl),
    grossPnl: t?.grossPnl ?? null,
    commission: t?.commission ?? null,
    swap: t?.swap ?? null,
    // R:R is entered/shown as a positive ratio (1:1); the stored sign
    // follows the result, so a loss keeps its negative multiple.
    rMultiple: (() => {
      const magnitude = parseRRInput(rMultiple);
      if (magnitude === null) return null;
      return Number(netPnl) < 0 ? -magnitude : magnitude;
    })(),
    setup: setup || null,
    session: session || null,
    bias: bias || null,
    followedPlan,
    mistake: mistake || null,
    checklist: checklist as ("htf" | "confirmation" | "news" | "calm" | "lot")[] | null,
    feel: feel || null,
    notes: notes.trim() || null,
    screenshotLink: screenshotLink.trim() || null,
  });

  const save = useMutation({
    mutationFn: async () => {
      const payload = buildPayload();
      if (t) {
        await api.updateTrade({ id: t.id, trade: payload });
        return "Trade updated.";
      }
      await api.addTrade(payload);
      return "Trade added to your journal.";
    },
    onSuccess: (msg) => props.onSaved(msg),
    onError: (err) => setFormError(err.message),
  });

  const remove = useMutation({
    mutationFn: () => api.deleteTrade({ id: t?.id ?? 0 }),
    onSuccess: () => props.onSaved("Trade deleted."),
    onError: (err) => props.onError(`Couldn't delete: ${err.message}`),
  });

  const uploadShot = useMutation({
    mutationFn: async (file: File) => {
      if (!t) throw new Error("Save the trade first");
      const mimeType = file.type;
      const dataBase64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
        reader.onerror = () => reject(new Error("Could not read image"));
        reader.readAsDataURL(file);
      });
      return api.uploadScreenshot({ tradeId: t.id, dataBase64, mimeType });
    },
    onSuccess: () => {
      props.onChanged();
      props.onError("Screenshot attached. Reopen the trade to view it.");
    },
    onError: (err) => props.onError(`Screenshot upload failed: ${err.message}`),
  });

  const removeShot = useMutation({
    mutationFn: () => api.removeScreenshot({ tradeId: t?.id ?? 0 }),
    onSuccess: () => {
      props.onChanged();
      props.onClose();
    },
    onError: (err) => props.onError(`Couldn't remove screenshot: ${err.message}`),
  });

  const submit = () => {
    if (!symbol.trim()) {
      setFormError("Symbol is required (e.g. XAUUSD or NAS100).");
      return;
    }
    if (!closeTime) {
      setFormError("Close time is required.");
      return;
    }
    if (netPnl.trim() === "" || !Number.isFinite(Number(netPnl))) {
      setFormError(`Net P&L is required — enter the final amount in ${props.currency}, negative for a loss.`);
      return;
    }
    setFormError("");
    save.mutate();
  };

  const inputClass =
    "num w-full rounded-lg border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2.5 text-sm text-[var(--text)]";
  const labelClass = "flex flex-col gap-1 text-xs font-semibold text-[var(--dim)]";

  return (
    <div
      className="fixed inset-0 z-50 flex items-end bg-black/55 backdrop-blur-sm sm:items-center sm:justify-center"
      role="dialog"
      aria-modal="true"
      aria-label={t ? "Edit trade" : "New trade editor"}
    >
      <div className="max-h-[92dvh] w-full overflow-y-auto rounded-t-2xl bg-[var(--surface)] p-4 pb-safe sm:max-w-2xl sm:rounded-2xl">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-extrabold tracking-tight">
            {t ? `${t.symbol} · ${fmtDateTime(t.closeTime)}` : "New trade"}
          </h2>
          <button
            type="button"
            aria-label="Close trade editor"
            onClick={props.onClose}
            className="rounded-lg border border-[var(--border)] p-2"
          >
            <X size={18} />
          </button>
        </div>

        <div className="flex flex-col gap-4">
          <div className="grid grid-cols-2 gap-3">
            <label className={labelClass}>
              Symbol
              <input
                aria-label="Symbol"
                className={inputClass}
                value={symbol}
                onChange={(e) => setSymbol(e.target.value.toUpperCase())}
                name="symbol"
                placeholder="XAUUSD"
              />
            </label>
            <fieldset>
              <legend className="text-xs font-semibold text-[var(--dim)]">Direction</legend>
              <div className="mt-1 grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  aria-pressed={direction === "long"}
                  onClick={() => setDirection("long")}
                  className={`rounded-lg py-2.5 text-sm font-bold ${
                    direction === "long"
                      ? "bg-[var(--win)] text-[var(--on-win)]"
                      : "border border-[var(--border)] bg-[var(--surface-2)] text-[var(--dim)]"
                  }`}
                >
                  Long
                </button>
                <button
                  type="button"
                  aria-pressed={direction === "short"}
                  onClick={() => setDirection("short")}
                  className={`rounded-lg py-2.5 text-sm font-bold ${
                    direction === "short"
                      ? "bg-[var(--loss)] text-[var(--on-loss)]"
                      : "border border-[var(--border)] bg-[var(--surface-2)] text-[var(--dim)]"
                  }`}
                >
                  Short
                </button>
              </div>
            </fieldset>
          </div>
          {!t && (
            <div className="flex gap-1.5">
              {["XAUUSD", "NAS100", "EURUSD", "GBPUSD"].map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setSymbol(s)}
                  className="rounded-full border border-[var(--border)] bg-[var(--surface-2)] px-3 py-1 text-xs font-bold text-[var(--dim)]"
                >
                  {s}
                </button>
              ))}
            </div>
          )}

          <ChipRow
            label="Setup"
            options={setup && !SETUPS.includes(setup) ? [...SETUPS, setup] : SETUPS}
            value={setup}
            onChange={setSetup}
          />
          <ChipRow
            label="Session"
            options={session && !SESSIONS.includes(session) ? [...SESSIONS, session] : SESSIONS}
            value={session}
            onChange={setSession}
          />
          <ChipRow label="Higher-timeframe bias" options={BIASES} value={bias} onChange={setBias} />

          <fieldset>
            <legend className="text-xs font-semibold text-[var(--dim)]">
              Did you follow your plan?
            </legend>
            <div className="mt-1.5 flex gap-1.5">
              {(
                [
                  [true, "Yes — followed plan"],
                  [false, "No — off-plan"],
                  [null, "Not marked"],
                ] as [boolean | null, string][]
              ).map(([value, label]) => (
                <button
                  key={label}
                  type="button"
                  aria-pressed={followedPlan === value}
                  onClick={() => setFollowedPlan(value)}
                  className={`rounded-full px-3 py-1.5 text-sm font-semibold ${
                    followedPlan === value
                      ? "bg-[var(--accent)] text-[var(--on-accent)]"
                      : "border border-[var(--border)] bg-[var(--surface-2)] text-[var(--dim)]"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </fieldset>

          <fieldset className="rounded-xl border border-[var(--border)] bg-[var(--surface-2)]/60 p-3">
            <legend className="flex items-center gap-1.5 px-1 text-xs font-bold text-[var(--dim)]">
              <ClipboardCheck size={14} /> Pre-trade checklist
              <span className="num font-bold text-[var(--highlight)]">
                {checklist === null ? "not recorded" : `${checklist.length}/5`}
              </span>
            </legend>
            <div className="flex flex-col gap-1">
              {CHECKLIST_ITEMS.map((item) => {
                const checked = checklist?.includes(item.key) ?? false;
                return (
                  <label
                    key={item.key}
                    className="flex min-h-11 items-center gap-2.5 text-sm font-medium"
                  >
                    <input
                      type="checkbox"
                      aria-label={item.label}
                      checked={checked}
                      onChange={(e) =>
                        setChecklist((prev) => {
                          const base = prev ?? [];
                          return e.target.checked
                            ? [...base, item.key]
                            : base.filter((k) => k !== item.key);
                        })
                      }
                      className="h-5 w-5 shrink-0 accent-[var(--accent)]"
                    />
                    {item.label}
                  </label>
                );
              })}
            </div>
            <p className="mt-1 text-xs text-[var(--dim)]">
              Tick what was true before entry. Saving is never blocked — an incomplete
              checklist is data, and the leak panel compares full vs incomplete.
            </p>
          </fieldset>

          <ChipRow
            label="Feel before trade"
            options={feel && !FEELS.includes(feel) ? [...FEELS, feel] : FEELS}
            value={feel}
            onChange={(v) => {
              setFeel(v);
              if (v === "Calm") {
                setChecklist((prev) =>
                  prev !== null && !prev.includes("calm") ? [...prev, "calm"] : prev,
                );
              }
            }}
          />
          <div>
            <ChipRow
              label="Mistake tag (one tap)"
              options={MISTAKES}
              value={MISTAKES.includes(mistake) ? mistake : ""}
              onChange={(v) => {
                setMistake(v);
                if (/foll?wed all the rules/i.test(v)) setFollowedPlan(true);
              }}
            />
            <label className={`${labelClass} mt-2`}>
              Mistake detail (free text)
              <input
                aria-label="Mistake detail"
                className={inputClass}
                value={mistake}
                maxLength={120}
                onChange={(e) => setMistake(e.target.value)}
                placeholder="e.g. Early entry, no confirmation candle"
              />
            </label>
          </div>

          {(() => {
            const warnings: string[] = [];
            const vol = parseOpt(volume);
            if (
              props.settings.maxLotCap !== null &&
              vol !== null &&
              vol > props.settings.maxLotCap
            ) {
              warnings.push(
                `Lot ${num(vol)} is above your ${num(props.settings.maxLotCap)} cap.`,
              );
            }
            const when = closeTime ? new Date(closeTime) : new Date();
            if (
              props.settings.warnFridayLondon &&
              when.getDay() === 5 &&
              (canonicalSession(session) ?? "").includes("London")
            ) {
              warnings.push("Friday + London — historically your weakest combo.");
            }
            const dayKey = dateKey(when);
            const sameDay = props.allTrades.filter(
              (x) => x.id !== t?.id && dateKey(new Date(x.closeTime)) === dayKey,
            );
            if (!t && props.settings.maxTradesPerDay !== null && sameDay.length >= props.settings.maxTradesPerDay) {
              warnings.push(
                `Already ${sameDay.length} trades that day — at/over your max of ${props.settings.maxTradesPerDay}.`,
              );
            }
            if (props.settings.warnAfterLoss && sameDay.some((x) => x.netPnl < 0)) {
              warnings.push("A loss already booked that day — is this a revenge trade?");
            }
            const dayNet = sameDay.reduce((sum, x) => sum + x.netPnl, 0);
            if (
              props.settings.guardDailyLoss !== null &&
              dayNet <= -props.settings.guardDailyLoss
            ) {
              warnings.push(
                `That day is already ${money(dayNet, props.currency, true)}, past your ${money(props.settings.guardDailyLoss, props.currency)} daily loss guardrail.`,
              );
            }
            if (warnings.length === 0) return null;
            return (
              <div
                role="alert"
                className="rounded-xl border border-[var(--loss)]/50 bg-[var(--loss)]/5 p-3"
              >
                <p className="flex items-center gap-1.5 text-sm font-bold text-[var(--loss)]">
                  <ShieldAlert size={16} /> Guardrail warning
                </p>
                <ul className="mt-1 flex flex-col gap-0.5">
                  {warnings.map((w) => (
                    <li key={w} className="text-sm font-medium">
                      {w}
                    </li>
                  ))}
                </ul>
                <p className="mt-1 text-xs text-[var(--dim)]">
                  You can still save — the warning is there to make you pause.
                </p>
              </div>
            );
          })()}

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <label className={labelClass}>
              Net P&L ({props.currency}) *
              <input
                aria-label="Net profit or loss"
                className={inputClass}
                inputMode="decimal"
                value={netPnl}
                onChange={(e) => setNetPnl(e.target.value)}
                placeholder="-50 or 120"
              />
            </label>
            <label className={labelClass}>
              Volume / lots
              <input
                aria-label="Volume in lots"
                className={inputClass}
                inputMode="decimal"
                value={volume}
                onChange={(e) => setVolume(e.target.value)}
                placeholder="0.10"
              />
            </label>
            <label className={labelClass}>
              R:R (optional, e.g. 1:2)
              <input
                aria-label="R:R override, for example 1:2"
                className={inputClass}
                value={rMultiple}
                onChange={(e) => setRMultiple(e.target.value)}
                placeholder="1:2 or auto from SL"
              />
            </label>
            <label className={labelClass}>
              Open time
              <input
                aria-label="Open time"
                type="datetime-local"
                className={inputClass}
                value={openTime}
                onChange={(e) => setOpenTime(e.target.value)}
              />
            </label>
            <label className={labelClass}>
              Close time *
              <input
                aria-label="Close time"
                type="datetime-local"
                className={inputClass}
                value={closeTime}
                onChange={(e) => setCloseTime(e.target.value)}
              />
            </label>
            <label className={labelClass}>
              Entry price
              <input
                aria-label="Entry price"
                className={inputClass}
                inputMode="decimal"
                value={openPrice}
                onChange={(e) => setOpenPrice(e.target.value)}
              />
            </label>
            <label className={labelClass}>
              Exit price
              <input
                aria-label="Exit price"
                className={inputClass}
                inputMode="decimal"
                value={closePrice}
                onChange={(e) => setClosePrice(e.target.value)}
              />
            </label>
            <label className={labelClass}>
              Stop loss
              <input
                aria-label="Stop loss price"
                className={inputClass}
                inputMode="decimal"
                value={stopLoss}
                onChange={(e) => setStopLoss(e.target.value)}
              />
            </label>
            <label className={labelClass}>
              Take profit
              <input
                aria-label="Take profit price"
                className={inputClass}
                inputMode="decimal"
                value={takeProfit}
                onChange={(e) => setTakeProfit(e.target.value)}
              />
            </label>
          </div>

          <label className={labelClass}>
            Journal notes — what was the draw on liquidity, what did price do?
            <textarea
              aria-label="Journal notes"
              className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2.5 text-sm text-[var(--text)]"
              rows={3}
              value={notes}
              name="notes"
              onChange={(e) => setNotes(e.target.value)}
              placeholder="1H bias bearish, turtle soup of London high, MSS down, shorted FVG retest…"
            />
          </label>

          <label className={labelClass}>
            Screenshot link (TradingView snapshot etc.)
            <input
              aria-label="Screenshot link"
              className={inputClass}
              value={screenshotLink}
              onChange={(e) => setScreenshotLink(e.target.value)}
              name="screenshotLink"
              placeholder="https://…"
            />
          </label>
          {screenshotLink.trim() && (
            <a
              href={screenshotLink.trim()}
              target="_blank"
              rel="noreferrer"
              className="text-sm font-semibold text-[var(--highlight)] underline underline-offset-4"
            >
              Open screenshot link
            </a>
          )}

          {t && (
            <div>
              <p className="text-xs font-semibold text-[var(--dim)]">Chart screenshot</p>
              {t.screenshotUrl ? (
                <div className="mt-2">
                  <img
                    src={t.screenshotUrl}
                    alt={`Chart screenshot for ${t.symbol} trade`}
                    className="w-full rounded-lg border border-[var(--border)]"
                  />
                  <button
                    type="button"
                    onClick={() => removeShot.mutate()}
                    className="mt-2 text-sm font-semibold text-[var(--loss)]"
                  >
                    Remove screenshot
                  </button>
                </div>
              ) : (
                <p className="mt-1 text-xs text-[var(--dim)]">No screenshot attached yet.</p>
              )}
              <input
                ref={shotRef}
                type="file"
                accept="image/*"
                aria-label="Choose chart screenshot image"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) uploadShot.mutate(file);
                  e.target.value = "";
                }}
              />
              <button
                type="button"
                disabled={uploadShot.isPending}
                onClick={() => shotRef.current?.click()}
                className="mt-2 flex items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface-2)] px-4 py-2.5 text-sm font-semibold disabled:opacity-50"
              >
                <ImagePlus size={16} />
                {uploadShot.isPending ? "Uploading…" : t.screenshotUrl ? "Replace screenshot" : "Attach screenshot"}
              </button>
            </div>
          )}

          {formError && (
            <p role="alert" className="text-sm font-semibold text-[var(--loss)]">
              {formError}
            </p>
          )}

          {t && confirmDelete && (
            <p role="alert" className="text-sm font-semibold text-[var(--loss)]">
              Delete this {t.symbol} trade? This can&apos;t be undone.
            </p>
          )}
          <div className="flex flex-wrap gap-2 pb-2">
            <button
              type="button"
              disabled={save.isPending}
              onClick={submit}
              className="min-w-40 flex-1 rounded-lg bg-[var(--accent)] px-5 py-3 font-bold text-[var(--on-accent)] disabled:opacity-50"
            >
              {save.isPending ? "Saving…" : t ? "Save journal entry" : "Add trade"}
            </button>
            {t &&
              (confirmDelete ? (
                <>
                  <button
                    type="button"
                    disabled={remove.isPending}
                    onClick={() => setConfirmDelete(false)}
                    className="rounded-lg border border-[var(--border)] px-4 py-3 text-sm font-semibold disabled:opacity-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    aria-label="Confirm delete this trade"
                    disabled={remove.isPending}
                    onClick={() => remove.mutate()}
                    className="flex items-center gap-1.5 rounded-lg bg-[var(--loss)] px-4 py-3 text-sm font-bold text-[var(--on-loss)] disabled:opacity-50"
                  >
                    <Trash2 size={16} />
                    {remove.isPending ? "Deleting…" : "Confirm delete"}
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  aria-label="Delete this trade"
                  onClick={() => setConfirmDelete(true)}
                  className="flex items-center gap-1.5 rounded-lg border border-[var(--loss)]/60 bg-[var(--loss)]/5 px-4 py-3 text-sm font-bold text-[var(--loss)]"
                >
                  <Trash2 size={16} /> Delete
                </button>
              ))}
          </div>
        </div>
      </div>
    </div>
  );
}
