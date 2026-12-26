import {
  CHECKLIST_ITEMS,
  FEELS,
  SESSIONS,
  canonicalSession,
  canonicalSetup,
  canonicalSymbol,
  computeStats,
  dateKey,
  fmtDate,
  money,
  num,
  pct,
  tradeFeel,
  type Settings,
  type Trade,
} from "./lib";

/**
 * Duke, the AI trading coach — engine. Every number here is computed live from the journal
 * trades + settings using the same bucket definitions as the Overview
 * leak panel, so Duke's answers always reconcile with the dashboard.
 * Discipline/risk coaching only — never buy/sell signals or entry advice.
 */

export type Bucket = {
  label: string;
  count: number;
  wins: number;
  losses: number;
  net: number;
  winRate: number | null;
  avg: number;
};

export type CoachItem = { title: string; detail: string };

export type Verdict = {
  level: "green" | "amber" | "red";
  title: string;
  reasons: string[];
};

export type CoachAnalysis = {
  currency: string;
  settings: Settings;
  trades: Trade[];
  total: Bucket;
  profitFactor: number | null;
  avgWin: number | null;
  avgLoss: number | null;
  onPlan: Bucket;
  offPlan: Bucket;
  planMarked: number;
  weekdays: Bucket[];
  sessions: Bucket[];
  long: Bucket;
  short: Bucket;
  first: Bucket;
  later: Bucket;
  afterLoss: Bucket;
  notAfterLoss: Bucket;
  feels: Bucket[];
  setups: Bucket[];
  symbols: Bucket[];
  checklistFull: Bucket;
  checklistIncomplete: Bucket;
  checklistUnrecorded: Bucket;
  checklistRecorded: number;
  checklistAvgItems: number | null;
  mistakeThemes: Bucket[];
  lot: {
    avgLot: number | null;
    recentAvgLot: number | null;
    earlierAvgLot: number | null;
    maxLot: number | null;
    overCap: Bucket;
    withinCap: Bucket;
  };
  biggestLeak: (Bucket & { section: string }) | null;
  bestEdge: (Bucket & { section: string }) | null;
  today: { trades: Trade[]; net: number; weekday: string; bucket: Bucket | null };
  verdict: Verdict;
  doList: CoachItem[];
  dontList: CoachItem[];
  brief: string;
};

const WEEKDAYS = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
];

function bucket(label: string, trades: Trade[]): Bucket {
  const s = computeStats(trades);
  return {
    label,
    count: s.count,
    wins: s.wins,
    losses: s.losses,
    net: s.netPnl,
    winRate: s.winRate,
    avg: s.count > 0 ? s.netPnl / s.count : 0,
  };
}

function sorted(trades: Trade[]): Trade[] {
  return [...trades].sort(
    (a, b) =>
      new Date(a.closeTime).getTime() - new Date(b.closeTime).getTime() || a.id - b.id,
  );
}

function sequence(trades: Trade[]) {
  const byDay = new Map<string, Trade[]>();
  for (const t of sorted(trades)) {
    const k = dateKey(new Date(t.closeTime));
    byDay.set(k, [...(byDay.get(k) ?? []), t]);
  }
  const first: Trade[] = [];
  const later: Trade[] = [];
  const afterLoss: Trade[] = [];
  const notAfterLoss: Trade[] = [];
  for (const day of byDay.values()) {
    day.forEach((t, i) => {
      (i === 0 ? first : later).push(t);
      if (i > 0) {
        const prev = day[i - 1];
        (prev && prev.netPnl < 0 ? afterLoss : notAfterLoss).push(t);
      }
    });
  }
  return { first, later, afterLoss, notAfterLoss };
}

const MISTAKE_THEMES: { label: string; re: RegExp }[] = [
  {
    label: "Early entry / no confirmation",
    re: /early|no confirmation|without confirmation|before confirmation|no candle|didn'?t wait|not wait/i,
  },
  { label: "FOMO / chasing", re: /fomo|chasing|chased|missed the move/i },
  {
    label: "HTF / bias ignored",
    re: /htf|against (the )?bias|bias ignored|ignored.*bias|higher timeframe|against trend/i,
  },
  { label: "News", re: /\bnews\b/i },
  {
    label: "Gambling / revenge / overtrading",
    re: /gambl|revenge|overtrad|over trad|desperate trade/i,
  },
  { label: "Lot too big", re: /lot (too )?(big|large|high)|oversiz|big lot|position too big/i },
  { label: "No setup / random entry", re: /no setup|random|no plan|without setup/i },
];

function mistakeText(t: Trade): string {
  const notes = (t.notes ?? "").replace(/Feel before trade:[^|]*/i, "");
  return `${t.mistake ?? ""} ${notes}`;
}

export function fmtBucket(b: Bucket, currency: string): string {
  return `${b.label}: ${b.count} ${b.count === 1 ? "trade" : "trades"}, ${money(b.net, currency, true)} net, ${pct(b.winRate, 0)} win, ${money(b.avg, currency, true)}/trade`;
}

function bestOf(buckets: Bucket[], minCount = 3): Bucket | null {
  const eligible = buckets.filter((b) => b.count >= minCount);
  if (eligible.length === 0) return null;
  return eligible.reduce((a, b) => (b.net > a.net ? b : a));
}

function worstOf(buckets: Bucket[], minCount = 3): Bucket | null {
  const eligible = buckets.filter((b) => b.count >= minCount);
  if (eligible.length === 0) return null;
  return eligible.reduce((a, b) => (b.net < a.net ? b : a));
}

export function buildCoach(
  trades: Trade[],
  settings: Settings,
  now: Date = new Date(),
): CoachAnalysis {
  const currency = settings.currency;
  const all = sorted(trades);
  const stats = computeStats(all);
  const seq = sequence(all);

  const onPlan = bucket("On-plan", all.filter((t) => t.followedPlan === true));
  const offPlan = bucket("Off-plan", all.filter((t) => t.followedPlan === false));
  const planMarked = all.filter((t) => t.followedPlan !== null).length;

  const weekdays = WEEKDAYS.map((d) =>
    bucket(
      d,
      all.filter(
        (t) => new Date(t.closeTime).toLocaleDateString("en-IN", { weekday: "long" }) === d,
      ),
    ),
  ).filter((b) => b.count > 0);

  const sessionLabels = [
    ...SESSIONS,
    ...[...new Set(all.map((t) => canonicalSession(t.session)).filter((s): s is string => !!s))]
      .filter((s) => !SESSIONS.includes(s))
      .sort(),
  ];
  const sessions = sessionLabels
    .map((s) => bucket(s, all.filter((t) => canonicalSession(t.session) === s)))
    .filter((b) => b.count > 0);

  const long = bucket("Long", all.filter((t) => t.direction === "long"));
  const short = bucket("Short", all.filter((t) => t.direction === "short"));
  const first = bucket("1st trade of day", seq.first);
  const later = bucket("2nd trade onwards", seq.later);
  const afterLoss = bucket("After a same-day loss", seq.afterLoss);
  const notAfterLoss = bucket("After a win / BE", seq.notAfterLoss);

  const feelLabels = [
    ...FEELS,
    ...[...new Set(all.map((t) => tradeFeel(t)).filter((f): f is string => !!f))]
      .filter((f) => !FEELS.includes(f))
      .sort(),
  ];
  const feels = feelLabels
    .map((f) => bucket(f, all.filter((t) => tradeFeel(t) === f)))
    .filter((b) => b.count > 0);

  const setups = [...new Set(all.map((t) => canonicalSetup(t.setup)).filter((s): s is string => !!s))]
    .map((s) => bucket(s, all.filter((t) => canonicalSetup(t.setup) === s)))
    .sort((a, b) => b.net - a.net);
  const symbols = [...new Set(all.map((t) => canonicalSymbol(t.symbol)))]
    .map((s) => bucket(s, all.filter((t) => canonicalSymbol(t.symbol) === s)))
    .sort((a, b) => b.net - a.net);

  const checklistFull = bucket(
    "Full checklist (5/5)",
    all.filter((t) => t.checklist !== null && t.checklist.length >= 5),
  );
  const checklistIncomplete = bucket(
    "Incomplete checklist",
    all.filter((t) => t.checklist !== null && t.checklist.length < 5),
  );
  const checklistUnrecorded = bucket(
    "Checklist not recorded",
    all.filter((t) => t.checklist === null),
  );
  const recorded = all.filter((t) => t.checklist !== null);
  const checklistAvgItems =
    recorded.length > 0
      ? recorded.reduce((sum, t) => sum + (t.checklist?.length ?? 0), 0) / recorded.length
      : null;

  const mistakeThemes = MISTAKE_THEMES.map((theme) =>
    bucket(theme.label, all.filter((t) => theme.re.test(mistakeText(t)))),
  )
    .filter((b) => b.count > 0)
    .sort((a, b) => a.net - b.net);

  // Lot size: overall, recent (last 30 days of journal data) vs earlier,
  // and performance above vs within the user's lot cap.
  const withLot = all.filter((t) => t.volume !== null);
  const avgLotOf = (ts: Trade[]) =>
    ts.length > 0
      ? ts.reduce((sum, t) => sum + (t.volume ?? 0), 0) / ts.length
      : null;
  const latest = all[all.length - 1];
  const recentCutoff = latest
    ? new Date(latest.closeTime).getTime() - 30 * 86400000
    : 0;
  const recentLot = withLot.filter((t) => new Date(t.closeTime).getTime() >= recentCutoff);
  const earlierLot = withLot.filter((t) => new Date(t.closeTime).getTime() < recentCutoff);
  const cap = settings.maxLotCap;
  const lot = {
    avgLot: avgLotOf(withLot),
    recentAvgLot: avgLotOf(recentLot),
    earlierAvgLot: avgLotOf(earlierLot),
    maxLot: withLot.length > 0 ? Math.max(...withLot.map((t) => t.volume ?? 0)) : null,
    overCap: bucket(
      cap !== null ? `Above ${num(cap)} lot cap` : "Above lot cap",
      cap !== null ? all.filter((t) => t.volume !== null && t.volume > cap) : [],
    ),
    withinCap: bucket(
      cap !== null ? `Within ${num(cap)} lot cap` : "Within lot cap",
      cap !== null ? all.filter((t) => t.volume !== null && t.volume <= cap) : [],
    ),
  };

  // Biggest leak / best edge: same definition as the leak panel
  // (groups of 3+, "not marked/recorded" buckets excluded).
  const sections: { section: string; buckets: Bucket[] }[] = [
    { section: "Plan", buckets: [onPlan, offPlan] },
    { section: "Checklist", buckets: [checklistFull, checklistIncomplete] },
    { section: "Day of week", buckets: weekdays },
    { section: "Session", buckets: sessions },
    { section: "Direction", buckets: [long, short] },
    { section: "Order in day", buckets: [first, later, afterLoss, notAfterLoss] },
    { section: "Feel before trade", buckets: feels },
  ];
  let biggestLeak: CoachAnalysis["biggestLeak"] = null;
  let bestEdge: CoachAnalysis["bestEdge"] = null;
  for (const { section, buckets } of sections) {
    for (const b of buckets) {
      if (b.count < 3) continue;
      if (biggestLeak === null || b.net < biggestLeak.net)
        biggestLeak = { ...b, section };
      if (bestEdge === null || b.net > bestEdge.net) bestEdge = { ...b, section };
    }
  }
  if (biggestLeak && biggestLeak.net >= 0) biggestLeak = null;
  if (bestEdge && bestEdge.net <= 0) bestEdge = null;

  // Today + verdict (guardrails first, then weekday history).
  const todayKey = dateKey(now);
  const todayTrades = all.filter((t) => dateKey(new Date(t.closeTime)) === todayKey);
  const todayNet = todayTrades.reduce((sum, t) => sum + t.netPnl, 0);
  const todayWeekday = now.toLocaleDateString("en-IN", { weekday: "long" });
  const todayBucket = weekdays.find((b) => b.label === todayWeekday) ?? null;
  const verdict = buildVerdict(settings, todayTrades, todayNet, todayWeekday, todayBucket, currency);

  const doList = buildDoList({
    currency, onPlan, offPlan, sessions, weekdays, long, short, first, later,
    feels, checklistFull, checklistRecorded: recorded.length, settings,
  });
  const dontList = buildDontList({
    currency, onPlan, offPlan, sessions, weekdays, long, short, later, afterLoss,
    feels, mistakeThemes, lot, settings,
  });

  const brief =
    all.length === 0
      ? "I'm Duke, your trading coach. Your journal is empty — sync a CSV or add a trade and I will learn your patterns from your own numbers."
      : `I'm Duke, your trading coach. I have read all ${all.length} trades (${money(stats.netPnl, currency, true)} net, ${pct(stats.winRate, 0)} win rate). ` +
        (onPlan.count > 0 && offPlan.count > 0
          ? `Your edge is clear: on-plan trades made ${money(onPlan.net, currency, true)} over ${onPlan.count} trades, off-plan trades made ${money(offPlan.net, currency, true)} over ${offPlan.count}. `
          : "") +
        (biggestLeak
          ? `Biggest leak right now: ${biggestLeak.label} (${money(biggestLeak.net, currency, true)}, ${biggestLeak.count} trades).`
          : "No single losing bucket stands out yet.");

  return {
    currency,
    settings,
    trades: all,
    total: bucket("All trades", all),
    profitFactor: stats.profitFactor,
    avgWin: stats.avgWin,
    avgLoss: stats.avgLoss,
    onPlan,
    offPlan,
    planMarked,
    weekdays,
    sessions,
    long,
    short,
    first,
    later,
    afterLoss,
    notAfterLoss,
    feels,
    setups,
    symbols,
    checklistFull,
    checklistIncomplete,
    checklistUnrecorded,
    checklistRecorded: recorded.length,
    checklistAvgItems,
    mistakeThemes,
    lot,
    biggestLeak,
    bestEdge,
    today: { trades: todayTrades, net: todayNet, weekday: todayWeekday, bucket: todayBucket },
    verdict,
    doList,
    dontList,
    brief,
  };
}

function buildVerdict(
  settings: Settings,
  todayTrades: Trade[],
  todayNet: number,
  weekday: string,
  weekdayBucket: Bucket | null,
  currency: string,
): Verdict {
  const red: string[] = [];
  const amber: string[] = [];
  const green: string[] = [];

  if (settings.guardDailyLoss !== null && todayNet <= -settings.guardDailyLoss) {
    red.push(
      `Today is ${money(todayNet, currency, true)} — past your ${money(settings.guardDailyLoss, currency)} daily loss guardrail.`,
    );
  } else if (
    settings.guardDailyLoss !== null &&
    todayNet < 0 &&
    todayNet <= -settings.guardDailyLoss * 0.8
  ) {
    amber.push(
      `Today is ${money(todayNet, currency, true)}, close to your ${money(settings.guardDailyLoss, currency)} daily loss guardrail.`,
    );
  }
  if (settings.maxTradesPerDay !== null && todayTrades.length >= settings.maxTradesPerDay) {
    red.push(
      `You have taken ${todayTrades.length} trades today — your max is ${settings.maxTradesPerDay}/day.`,
    );
  } else if (
    settings.maxTradesPerDay !== null &&
    todayTrades.length > 0 &&
    todayTrades.length === settings.maxTradesPerDay - 1
  ) {
    amber.push(
      `${todayTrades.length} trade(s) today — one left before your max of ${settings.maxTradesPerDay}. Make it your best setup only.`,
    );
  }
  if (settings.maxLotCap !== null) {
    const over = todayTrades.filter(
      (t) => t.volume !== null && t.volume > (settings.maxLotCap ?? 0),
    );
    if (over.length > 0) {
      amber.push(
        `${over.length} trade(s) today above your ${num(settings.maxLotCap)} lot cap. Size is where accounts die — back inside the cap.`,
      );
    }
  }
  const seq = sequence(todayTrades);
  if (settings.warnAfterLoss && seq.afterLoss.length > 0) {
    amber.push("You already traded after a same-day loss today. No revenge trades.");
  }
  if (weekday === "Saturday" || weekday === "Sunday") {
    amber.push(`It is ${weekday} — gold/forex markets are closed or illiquid. Review, don't trade.`);
  } else if (weekdayBucket && weekdayBucket.count >= 5 && weekdayBucket.net < 0) {
    amber.push(
      `${weekday} is historically red for you: ${fmtBucket(weekdayBucket, currency)}. Trade smaller, only A+ setups${weekday === "Friday" && settings.warnFridayLondon ? ", and skip Friday London" : ""}.`,
    );
  } else if (weekdayBucket && weekdayBucket.net > 0) {
    green.push(`${weekday} history is in your favour: ${fmtBucket(weekdayBucket, currency)}.`);
  }
  if (todayTrades.length === 0 && red.length === 0) {
    green.push("No trades yet today and guardrails are armed. First trade of the day is statistically your best — protect it.");
  } else if (todayNet > 0 && red.length === 0) {
    green.push(`Today is green (${money(todayNet, currency, true)}). Protect the day — don't give it back.`);
  }

  if (red.length > 0)
    return { level: "red", title: "Red — stop for today", reasons: [...red, ...amber] };
  if (amber.length > 0)
    return { level: "amber", title: "Caution — trade only A+ setups, small size", reasons: [...amber, ...green] };
  return {
    level: "green",
    title: "Green — trade your plan",
    reasons: green.length > 0 ? green : ["Inside all guardrails. Checklist first, then your setup."],
  };
}

type ListInput = {
  currency: string;
  onPlan: Bucket;
  offPlan: Bucket;
  sessions: Bucket[];
  weekdays: Bucket[];
  long: Bucket;
  short: Bucket;
  first?: Bucket;
  later: Bucket;
  afterLoss?: Bucket;
  feels: Bucket[];
  checklistFull?: Bucket;
  checklistRecorded?: number;
  mistakeThemes?: Bucket[];
  lot?: CoachAnalysis["lot"];
  settings: Settings;
};

function buildDoList(i: ListInput): CoachItem[] {
  const items: CoachItem[] = [];
  const c = i.currency;
  if (i.onPlan.count > 0) {
    items.push({
      title: "Follow your plan — it is your edge",
      detail: `${fmtBucket(i.onPlan, c)} vs off-plan ${money(i.offPlan.net, c, true)} over ${i.offPlan.count} trades. Every trade: checklist first, confirmation candle, then entry.`,
    });
  }
  const bestSession = bestOf(i.sessions, 5);
  if (bestSession && bestSession.net > 0) {
    items.push({
      title: `Focus on ${bestSession.label}`,
      detail: `Your best session — ${fmtBucket(bestSession, c)}. Be fresh and ready for this window.`,
    });
  }
  const bestDay = bestOf(i.weekdays, 5);
  if (bestDay && bestDay.net > 0) {
    items.push({
      title: `Lean into ${bestDay.label}s`,
      detail: `Your best weekday — ${fmtBucket(bestDay, c)}.`,
    });
  }
  const bestDir = i.long.net >= i.short.net ? i.long : i.short;
  const worstDir = bestDir === i.long ? i.short : i.long;
  if (bestDir.net > 0 && bestDir.count >= 5) {
    items.push({
      title: `Trust your ${bestDir.label} setups more`,
      detail: `${fmtBucket(bestDir, c)} vs ${worstDir.label} ${money(worstDir.net, c, true)} over ${worstDir.count} trades.`,
    });
  }
  if (i.first && i.first.count >= 5 && i.first.net > i.later.net) {
    items.push({
      title: "Make the 1st trade count, then be picky",
      detail: `1st trade of day: ${money(i.first.net, c, true)} over ${i.first.count} trades. 2nd onwards: ${money(i.later.net, c, true)} over ${i.later.count}. Quality over quantity.`,
    });
  }
  const calm = i.feels.find((f) => f.label === "Calm");
  if (calm && calm.count >= 3) {
    items.push({
      title: "Trade only when Calm",
      detail: `Calm trades: ${fmtBucket(calm, c)}. If you are not calm, the checklist box stays unticked and so does the trade.`,
    });
  }
  if (i.checklistFull && i.checklistFull.count >= 3) {
    items.push({
      title: "Complete the 5/5 checklist",
      detail: `Full-checklist trades: ${fmtBucket(i.checklistFull, c)}.`,
    });
  } else if ((i.checklistRecorded ?? 0) === 0) {
    items.push({
      title: "Tick the pre-trade checklist every time",
      detail: "No checklist data yet. Tick HTF bias, confirmation candle, news, Calm and lot in Add trade — then I can prove in dollars what it saves you.",
    });
  }
  return items.slice(0, 5);
}

function buildDontList(i: ListInput): CoachItem[] {
  const items: CoachItem[] = [];
  const c = i.currency;
  if (i.offPlan.count > 0 && i.offPlan.net < 0) {
    items.push({
      title: "No off-plan trades",
      detail: `Off-plan cost you ${money(i.offPlan.net, c, true)} over ${i.offPlan.count} trades (${pct(i.offPlan.winRate, 0)} win). If it is not your setup, it is not your trade.`,
    });
  }
  const worstDay = worstOf(i.weekdays, 5);
  if (worstDay && worstDay.net < 0) {
    items.push({
      title: `Be very careful on ${worstDay.label}s`,
      detail: `Your worst weekday — ${fmtBucket(worstDay, c)}. Smaller size or sit out${worstDay.label === "Friday" ? ", especially London session" : ""}.`,
    });
  }
  const worstSession = worstOf(i.sessions, 5);
  if (worstSession && worstSession.net < 0) {
    items.push({
      title: `Avoid forcing trades in ${worstSession.label}`,
      detail: `Your weakest session — ${fmtBucket(worstSession, c)}. Only A+ setups there.`,
    });
  }
  if (i.afterLoss && i.afterLoss.count >= 3 && i.afterLoss.net < 0) {
    items.push({
      title: "No revenge trade after a loss",
      detail: `After a same-day loss: ${fmtBucket(i.afterLoss, c)}. Walk away, reset, or stop for the day.`,
    });
  }
  const worstDir = i.long.net <= i.short.net ? i.long : i.short;
  if (worstDir.net < 0 && worstDir.count >= 5) {
    items.push({
      title: `Demand extra confirmation on ${worstDir.label}s`,
      detail: `${fmtBucket(worstDir, c)}. This direction needs the full checklist, no exceptions.`,
    });
  }
  const topMistake = (i.mistakeThemes ?? []).find((m) => m.count >= 3 && m.net < 0);
  if (topMistake) {
    items.push({
      title: `Kill this mistake: ${topMistake.label}`,
      detail: `${fmtBucket(topMistake, c)} across trades tagged with it. This is a habit to break, not bad luck.`,
    });
  }
  if (i.lot && i.lot.overCap.count >= 3 && i.lot.overCap.net < 0) {
    items.push({
      title: "Never exceed your lot cap",
      detail: `${fmtBucket(i.lot.overCap, c)} vs within cap ${money(i.lot.withinCap.net, c, true)} over ${i.lot.withinCap.count} trades.`,
    });
  }
  const worstFeel = worstOf(i.feels, 3);
  if (worstFeel && worstFeel.net < 0 && worstFeel.label !== "Calm") {
    items.push({
      title: `Don't trade when you feel ${worstFeel.label}`,
      detail: `${fmtBucket(worstFeel, c)}. Close the chart until you are Calm.`,
    });
  }
  return items.slice(0, 5);
}

/** Compact factual context for the AI model (free-text questions). */
export function coachContext(a: CoachAnalysis): string {
  const c = a.currency;
  const lines: string[] = [
    `Journal: ${a.total.count} trades, net ${money(a.total.net, c, true)}, win rate ${pct(a.total.winRate, 0)}, profit factor ${a.profitFactor !== null ? num(a.profitFactor) : "—"}, avg win ${a.avgWin !== null ? money(a.avgWin, c, true) : "—"}, avg loss ${a.avgLoss !== null ? money(a.avgLoss, c, true) : "—"}.`,
    `Firm: ${a.settings.firmName}. Guardrails: lot cap ${a.settings.maxLotCap !== null ? num(a.settings.maxLotCap) : "not set"}, daily loss ${a.settings.guardDailyLoss !== null ? money(a.settings.guardDailyLoss, c) : "not set"}, max trades/day ${a.settings.maxTradesPerDay ?? "not set"}.`,
    fmtBucket(a.onPlan, c),
    fmtBucket(a.offPlan, c),
    ...a.weekdays.map((b) => fmtBucket(b, c)),
    ...a.sessions.map((b) => fmtBucket(b, c)),
    fmtBucket(a.long, c),
    fmtBucket(a.short, c),
    fmtBucket(a.first, c),
    fmtBucket(a.later, c),
    fmtBucket(a.afterLoss, c),
    ...a.feels.map((b) => fmtBucket(b, c)),
    ...a.setups.slice(0, 6).map((b) => fmtBucket(b, c)),
    ...a.mistakeThemes.map((b) => `Mistake theme ${fmtBucket(b, c)}`),
    `Checklist recorded on ${a.checklistRecorded} trades, avg ${a.checklistAvgItems !== null ? num(a.checklistAvgItems, 1) : "—"}/5 items.`,
    `Avg lot ${a.lot.avgLot !== null ? num(a.lot.avgLot, 3) : "—"}, recent 30d avg lot ${a.lot.recentAvgLot !== null ? num(a.lot.recentAvgLot, 3) : "—"}, earlier avg lot ${a.lot.earlierAvgLot !== null ? num(a.lot.earlierAvgLot, 3) : "—"}, max lot ${a.lot.maxLot !== null ? num(a.lot.maxLot) : "—"}.`,
    fmtBucket(a.lot.overCap, c),
    fmtBucket(a.lot.withinCap, c),
    `Today (${a.today.weekday}): ${a.today.trades.length} trades, ${money(a.today.net, c, true)}. Verdict: ${a.verdict.title}. ${a.verdict.reasons.join(" ")}`,
    "Recent trades (newest last): " +
      a.trades
        .slice(-15)
        .map(
          (t) =>
            `${fmtDate(t.closeTime)} ${canonicalSymbol(t.symbol)} ${t.direction} lot ${t.volume ?? "—"} ${money(t.netPnl, c, true)} ${canonicalSession(t.session) ?? ""} ${t.followedPlan === null ? "" : t.followedPlan ? "on-plan" : "off-plan"}${t.mistake ? ` mistake: ${t.mistake}` : ""}`,
        )
        .join("; "),
  ];
  return lines.join("\n");
}

function listItems(items: CoachItem[]): string {
  return items.map((item) => `• **${item.title}** — ${item.detail}`).join("\n");
}

function weeklyReview(a: CoachAnalysis): string {
  const c = a.currency;
  if (a.trades.length === 0) return "No trades yet — sync your CSV and I will review your week.";
  const weekStartOf = (d: Date) => {
    const start = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
    return start;
  };
  const inWeek = (start: Date) =>
    a.trades.filter((t) => {
      const close = new Date(t.closeTime);
      return close >= start && close < new Date(start.getTime() + 7 * 86400000);
    });
  let start = weekStartOf(new Date());
  let week = inWeek(start);
  let label = "This week";
  if (week.length === 0) {
    const latest = a.trades[a.trades.length - 1];
    if (latest) {
      start = weekStartOf(new Date(latest.closeTime));
      week = inWeek(start);
      label = "Last active week (no trades yet this week)";
    }
  }
  const prev = inWeek(new Date(start.getTime() - 7 * 86400000));
  const wb = bucket(label, week);
  const marked = week.filter((t) => t.followedPlan !== null);
  const onPlanPct =
    marked.length > 0
      ? (marked.filter((t) => t.followedPlan).length / marked.length) * 100
      : null;
  const recorded = week.filter((t) => t.checklist !== null);
  const checklistPct =
    recorded.length > 0
      ? (recorded.reduce((s, t) => s + (t.checklist?.length ?? 0), 0) /
          (recorded.length * CHECKLIST_ITEMS.length)) *
        100
      : null;
  const buckets = [
    bucket("Off-plan", week.filter((t) => t.followedPlan === false)),
    bucket("Long", week.filter((t) => t.direction === "long")),
    bucket("Short", week.filter((t) => t.direction === "short")),
    ...[...new Set(week.map((t) => canonicalSession(t.session)).filter((s): s is string => !!s))].map(
      (s) => bucket(s, week.filter((t) => canonicalSession(t.session) === s)),
    ),
  ];
  const leak = buckets.filter((b) => b.count > 0 && b.net < 0).sort((x, y) => x.net - y.net)[0];
  const lines = [
    `**${label}** (${fmtDate(start.toISOString())} onwards): ${wb.count} trades, ${money(wb.net, c, true)} net, ${pct(wb.winRate, 0)} win.`,
    `• On-plan: ${pct(onPlanPct, 0)} (${marked.filter((t) => t.followedPlan).length} of ${marked.length} marked)`,
    `• Checklist: ${checklistPct !== null ? pct(checklistPct, 0) : "not recorded — tick it in Add trade"}`,
    leak
      ? `• Biggest leak this week: **${leak.label}** — ${money(leak.net, c, true)} over ${leak.count} trades`
      : "• No losing bucket this week. Protect this form.",
  ];
  if (prev.length > 0) {
    const pb = bucket("Previous week", prev);
    lines.push(
      `Previous week: ${pb.count} trades, ${money(pb.net, c, true)}. ${wb.net >= pb.net ? "You are improving — keep the same process." : "Down vs last week — check what changed: plan adherence, lot size, or session."}`,
    );
  }
  lines.push(
    onPlanPct !== null && onPlanPct < 50
      ? "Focus next week: raise on-plan % above 50%. That single number matters more than any new setup."
      : "Focus next week: keep on-plan % high and lot inside your cap.",
  );
  return lines.join("\n");
}

function lastTen(a: CoachAnalysis): string {
  const c = a.currency;
  const last = a.trades.slice(-10);
  if (last.length === 0) return "No trades yet.";
  const b = bucket(`Last ${last.length} trades`, last);
  const onPlanCount = last.filter((t) => t.followedPlan === true).length;
  const offPlanCount = last.filter((t) => t.followedPlan === false).length;
  const best = last.reduce((x, t) => (t.netPnl > x.netPnl ? t : x), last[0] as Trade);
  const worst = last.reduce((x, t) => (t.netPnl < x.netPnl ? t : x), last[0] as Trade);
  const lots = last.filter((t) => t.volume !== null);
  const avgLot =
    lots.length > 0 ? lots.reduce((s, t) => s + (t.volume ?? 0), 0) / lots.length : null;
  const mistakes = last
    .map((t) => t.mistake)
    .filter((m): m is string => !!m && !/foll?owed all/i.test(m));
  const lines = [
    `**Last ${last.length} trades:** ${money(b.net, c, true)} net, ${b.wins}W / ${b.losses}L (${pct(b.winRate, 0)} win), ${money(b.avg, c, true)}/trade.`,
    `• On-plan ${onPlanCount}, off-plan ${offPlanCount}${offPlanCount > onPlanCount ? " — discipline is slipping, tighten up" : ""}`,
    `• Best: ${money(best.netPnl, c, true)} (${canonicalSymbol(best.symbol)} ${best.direction}, ${fmtDate(best.closeTime)}). Worst: ${money(worst.netPnl, c, true)} (${canonicalSymbol(worst.symbol)} ${worst.direction}, ${fmtDate(worst.closeTime)})`,
    `• Avg lot ${avgLot !== null ? num(avgLot, 3) : "—"}${a.settings.maxLotCap !== null ? ` (cap ${num(a.settings.maxLotCap)})` : ""}`,
  ];
  if (mistakes.length > 0)
    lines.push(`• Mistakes you wrote: ${[...new Set(mistakes)].slice(0, 4).join("; ")}`);
  lines.push(
    b.net >= 0
      ? "Verdict: recent form is positive. Same process, same size — don't get greedy."
      : "Verdict: recent form is negative. Cut size, trade only your best session, and stop after a loss.",
  );
  return lines.join("\n");
}

function profitable(a: CoachAnalysis): string {
  const c = a.currency;
  const lines = [
    `Honest answer: you already have an edge — you just don't use it on every trade.`,
    `• On-plan: ${fmtBucket(a.onPlan, c)}`,
    `• Off-plan: ${fmtBucket(a.offPlan, c)}`,
    `• Overall: ${a.total.count} trades, ${money(a.total.net, c, true)}, ${pct(a.total.winRate, 0)} win, profit factor ${a.profitFactor !== null ? num(a.profitFactor) : "—"}`,
  ];
  if (a.onPlan.count > 0 && a.offPlan.count > 0) {
    const shift = Math.min(30, a.offPlan.count);
    const gain = shift * (a.onPlan.avg - a.offPlan.avg);
    lines.push(
      `If just ${shift} of your off-plan trades had been taken on-plan at your on-plan average, that is roughly ${money(gain, c, true)} difference. Profitability for you = fewer off-plan trades, not a new strategy.`,
    );
  }
  lines.push(
    "**Your path:**",
    "1. Checklist 5/5 before every entry (HTF bias, confirmation candle, news, Calm, lot in plan).",
    `2. Lot never above ${a.settings.maxLotCap !== null ? num(a.settings.maxLotCap) : "your cap"}; daily loss stop at ${a.settings.guardDailyLoss !== null ? money(a.settings.guardDailyLoss, c) : "your guardrail"}; max ${a.settings.maxTradesPerDay ?? "—"} trades/day.`,
    a.biggestLeak
      ? `3. Fix the biggest leak first: ${a.biggestLeak.label} (${money(a.biggestLeak.net, c, true)}, ${a.biggestLeak.count} trades).`
      : "3. Keep tagging setup/mistake/feel so leaks stay visible.",
    "4. Weekly review here every Sunday. Target: on-plan % from where it is now to 60%+.",
  );
  return lines.join("\n");
}

/**
 * Deterministic answer for known topics (exact journal numbers).
 * Returns null when the question needs the AI model / fallback.
 */
export function answerQuestion(question: string, a: CoachAnalysis): string | null {
  const q = question.toLowerCase();
  const c = a.currency;
  if (/your name|who are you|what are you called/.test(q)) {
    return "I'm Duke, your trading coach. I know your whole journal — every trade, session, mistake note and guardrail — and I will tell you what to do and what not to do, from your own numbers. Ask me: \"What should I do?\", \"My biggest leak?\" or \"Should I trade today?\"";
  }
  if (a.trades.length === 0) {
    return "Your journal is empty, so I have nothing to learn from yet. Sync your Funded Room CSV or add a trade, then ask me again — I will answer from your own numbers.";
  }

  if (/should i trade|trade today|today.*trade|can i trade/.test(q)) {
    return [
      `**Today (${a.today.weekday}): ${a.verdict.title}**`,
      ...a.verdict.reasons.map((r) => `• ${r}`),
      `Guardrails: lot cap ${a.settings.maxLotCap !== null ? num(a.settings.maxLotCap) : "not set"}, daily loss ${a.settings.guardDailyLoss !== null ? money(a.settings.guardDailyLoss, c) : "not set"}, max ${a.settings.maxTradesPerDay ?? "—"} trades/day. Trades today so far: ${a.today.trades.length} (${money(a.today.net, c, true)}).`,
      "This is discipline coaching from your journal, not a buy/sell signal. Your setup + checklist decide the entry.",
    ].join("\n");
  }
  if (/biggest leak|my leak|where.*los|why.*los/.test(q)) {
    if (!a.biggestLeak) return "No single losing bucket of 3+ trades stands out. Keep tagging trades so leaks stay visible.";
    const themes = a.mistakeThemes.filter((m) => m.count >= 3 && m.net < 0).slice(0, 3);
    return [
      `**Biggest leak: ${a.biggestLeak.label}** (${a.biggestLeak.section}) — ${fmtBucket(a.biggestLeak, c)}.`,
      a.bestEdge
        ? `For contrast, your best edge is ${a.bestEdge.label}: ${fmtBucket(a.bestEdge, c)}.`
        : "",
      themes.length > 0
        ? `Mistake themes behind the losses:\n${themes.map((m) => `• ${fmtBucket(m, c)}`).join("\n")}`
        : "",
      "Fix this one bucket first. One leak at a time beats five half-fixes.",
    ]
      .filter(Boolean)
      .join("\n");
  }
  if (/profitable|become.*profit|how.*profit|make money/.test(q)) return profitable(a);
  if (/weekly|week review|this week|last week/.test(q)) return weeklyReview(a);
  if (/last (10|ten)|recent trades|last trades/.test(q)) return lastTen(a);
  if (/what should i not|should not|don't|dont|avoid|stop doing/.test(q)) {
    return `**What you should NOT do** (from your ${a.total.count} trades):\n${listItems(a.dontList)}`;
  }
  if (/what should i do|should i do|advice|recommend|help me|plan for me/.test(q)) {
    return [
      `**What you should do** (from your ${a.total.count} trades):`,
      listItems(a.doList),
      "",
      `**And avoid:**`,
      listItems(a.dontList.slice(0, 3)),
    ].join("\n");
  }
  if (/best session|best day|which session|which day/.test(q)) {
    const bs = bestOf(a.sessions, 3);
    const ws = worstOf(a.sessions, 3);
    const bd = bestOf(a.weekdays, 3);
    const wd = worstOf(a.weekdays, 3);
    return [
      bs ? `Best session: **${bs.label}** — ${fmtBucket(bs, c)}` : "",
      ws ? `Weakest session: **${ws.label}** — ${fmtBucket(ws, c)}` : "",
      bd ? `Best day: **${bd.label}** — ${fmtBucket(bd, c)}` : "",
      wd ? `Worst day: **${wd.label}** — ${fmtBucket(wd, c)}` : "",
      "Be fresh for your best window; be defensive in your worst.",
    ]
      .filter(Boolean)
      .join("\n");
  }
  if (/london|new york|\bny\b|asia|session/.test(q)) {
    return [
      "**Your sessions:**",
      ...[...a.sessions].sort((x, y) => y.net - x.net).map((b) => `• ${fmtBucket(b, c)}`),
      /friday/.test(q)
        ? `Friday overall: ${a.weekdays.find((b) => b.label === "Friday") ? fmtBucket(a.weekdays.find((b) => b.label === "Friday") as Bucket, c) : "no Friday trades"}. Friday + London is your caution combo — smallest size or skip.`
        : "Trade your best session with full focus; in your weakest, only A+ setups.",
    ].join("\n");
  }
  const weekdayMatch = WEEKDAYS.find((d) => q.includes(d.toLowerCase()));
  if (weekdayMatch || /weekday|day of week/.test(q)) {
    const lines = ["**Your weekdays:**", ...a.weekdays.map((b) => `• ${fmtBucket(b, c)}`)];
    if (weekdayMatch) {
      const b = a.weekdays.find((x) => x.label === weekdayMatch);
      lines.push(
        b
          ? b.net < 0
            ? `${weekdayMatch} is red for you. Smaller size, best session only, stop after one loss.`
            : `${weekdayMatch} is green for you. Trade your normal plan there.`
          : `No ${weekdayMatch} trades in your journal yet.`,
      );
    }
    return lines.join("\n");
  }
  if (/long|short|direction|buy or sell/.test(q)) {
    return [
      `• ${fmtBucket(a.long, c)}`,
      `• ${fmtBucket(a.short, c)}`,
      a.long.net >= a.short.net
        ? "Longs are your stronger direction. Shorts need extra confirmation — full checklist, HTF bias aligned."
        : "Shorts are your stronger direction. Longs need extra confirmation — full checklist, HTF bias aligned.",
      "I won't give buy/sell signals; direction comes from your HTF bias and setup.",
    ].join("\n");
  }
  if (/lot|size|risk|position/.test(q)) {
    return [
      `Avg lot ${a.lot.avgLot !== null ? num(a.lot.avgLot, 3) : "—"}, recent 30 days ${a.lot.recentAvgLot !== null ? num(a.lot.recentAvgLot, 3) : "—"} vs earlier ${a.lot.earlierAvgLot !== null ? num(a.lot.earlierAvgLot, 3) : "—"}, biggest lot ${a.lot.maxLot !== null ? num(a.lot.maxLot) : "—"}.`,
      `• ${fmtBucket(a.lot.withinCap, c)}`,
      `• ${fmtBucket(a.lot.overCap, c)}`,
      a.lot.recentAvgLot !== null &&
      a.lot.earlierAvgLot !== null &&
      a.lot.recentAvgLot > a.lot.earlierAvgLot * 1.3
        ? "Your size has crept up recently. That is how a normal losing streak becomes an account problem. Back to cap size until on-plan % is 60%+."
        : `Keep lot at or below ${a.settings.maxLotCap !== null ? num(a.settings.maxLotCap) : "your cap"} and daily loss inside ${a.settings.guardDailyLoss !== null ? money(a.settings.guardDailyLoss, c) : "your guardrail"}.`,
    ].join("\n");
  }
  if (/checklist/.test(q)) {
    return [
      `Checklist recorded on ${a.checklistRecorded} of ${a.total.count} trades${a.checklistAvgItems !== null ? `, averaging ${num(a.checklistAvgItems, 1)}/5 items` : ""}.`,
      `• ${fmtBucket(a.checklistFull, c)}`,
      `• ${fmtBucket(a.checklistIncomplete, c)}`,
      `• ${fmtBucket(a.checklistUnrecorded, c)}`,
      a.checklistRecorded === 0
        ? "Start ticking it in Add trade: HTF bias marked, confirmation candle closed, news checked, Feel = Calm, lot within plan. In a few weeks I can show you checklist vs no-checklist in dollars."
        : "Aim for 5/5 before entry. An unticked box is information — respect it.",
    ].join("\n");
  }
  if (/feel|emotion|calm|fear|desperate|doubt|psychology|mindset/.test(q)) {
    if (a.feels.length === 0)
      return "No feel tags recorded yet. Tag Calm/Doubt/Desperate/Confident/Fearful on each trade and I will show you which state makes or loses money.";
    return [
      "**Feel before trade:**",
      ...[...a.feels].sort((x, y) => y.net - x.net).map((b) => `• ${fmtBucket(b, c)}`),
      "Rule: if you are not Calm, you are not trading. Close the chart, reset, come back.",
    ].join("\n");
  }
  if (/mistake|error|habit/.test(q)) {
    if (a.mistakeThemes.length === 0)
      return "No mistake themes found in your notes yet. Write the mistake honestly on every losing trade — that is where the fixes hide.";
    return [
      "**Your mistake themes** (from your own notes):",
      ...a.mistakeThemes.map((b) => `• ${fmtBucket(b, c)}`),
      "Pick the top one and make it this month's single fix. Track it weekly here.",
    ].join("\n");
  }
  if (/setup|strategy|turtle|mss|fvg|ttp/.test(q)) {
    if (a.setups.length === 0)
      return "Setups are mostly untagged. Tag Turtle Soup / MSS / FVG Retest etc. on each trade and I will rank your setups by real P&L.";
    const untagged = a.total.count - a.setups.reduce((s, b) => s + b.count, 0);
    return [
      "**Your setups by P&L:**",
      ...a.setups.map((b) => `• ${fmtBucket(b, c)}`),
      untagged > 0 ? `${untagged} trades have no setup tag — tag them so this ranking is complete.` : "",
      "Trade more of the top setup, less of the bottom. Small samples (under 10 trades) need caution.",
    ]
      .filter(Boolean)
      .join("\n");
  }
  if (/xauusd|gold|btc|symbol|pair|instrument/.test(q)) {
    return [
      "**Your symbols:**",
      ...a.symbols.map((b) => `• ${fmtBucket(b, c)}`),
      "Master one instrument first. Spreading across symbols usually spreads the leaks too.",
    ].join("\n");
  }
  if (/off.?plan|on.?plan|follow.*plan|discipline/.test(q)) {
    const markedPct = a.planMarked > 0 ? (a.onPlan.count / a.planMarked) * 100 : null;
    return [
      `• ${fmtBucket(a.onPlan, c)}`,
      `• ${fmtBucket(a.offPlan, c)}`,
      `On-plan rate: ${pct(markedPct, 0)} of ${a.planMarked} marked trades. Target 60%+.`,
      "This gap is your whole story: the plan works, execution is the leak. Checklist + guardrails close it.",
    ].join("\n");
  }
  if (/revenge|after.*loss|second trade|overtrad/.test(q)) {
    return [
      `• ${fmtBucket(a.first, c)}`,
      `• ${fmtBucket(a.later, c)}`,
      `• ${fmtBucket(a.afterLoss, c)}`,
      `• ${fmtBucket(a.notAfterLoss, c)}`,
      `Rule: after a loss, stop or wait for your best session's A+ setup only. Max ${a.settings.maxTradesPerDay ?? "—"} trades/day, daily loss stop ${a.settings.guardDailyLoss !== null ? money(a.settings.guardDailyLoss, c) : "—"}.`,
    ].join("\n");
  }
  if (/guardrail|limit|daily loss|drawdown|account/.test(q)) {
    const s = a.settings;
    return [
      `**Your guardrails** (edit in Account tab): lot cap ${s.maxLotCap !== null ? num(s.maxLotCap) : "not set"}, daily loss ${s.guardDailyLoss !== null ? money(s.guardDailyLoss, c) : "not set"}, max ${s.maxTradesPerDay ?? "—"} trades/day, Friday-London warning ${s.warnFridayLondon ? "on" : "off"}, after-loss warning ${s.warnAfterLoss ? "on" : "off"}.`,
      s.startingBalance !== null
        ? `Account: start ${money(s.startingBalance, c)}, now ${money(s.startingBalance + a.total.net, c)} (${money(a.total.net, c, true)} net over ${a.total.count} trades).`
        : "Set your account size and firm limits in Account to unlock drawdown headroom tracking.",
      `Today: ${a.today.trades.length} trades, ${money(a.today.net, c, true)}. Verdict: ${a.verdict.title}.`,
    ].join("\n");
  }
  if (/improv|trend|month|progress|getting better/.test(q)) {
    const byMonth = new Map<string, Trade[]>();
    for (const t of a.trades) {
      const k = dateKey(new Date(t.closeTime)).slice(0, 7);
      byMonth.set(k, [...(byMonth.get(k) ?? []), t]);
    }
    const months = [...byMonth.entries()].sort(([x], [y]) => x.localeCompare(y));
    return [
      "**Month by month:**",
      ...months.map(([k, ts]) => `• ${fmtBucket(bucket(k, ts), c)}`),
      "Judge progress by on-plan % and avg loss, not one month's P&L. Size creep in a red month is the classic account killer.",
    ].join("\n");
  }
  if (/win rate|stats|overview|summary|performance|how am i/.test(q)) {
    return [
      `**Your journal:** ${a.total.count} trades, ${money(a.total.net, c, true)} net, ${pct(a.total.winRate, 0)} win rate, profit factor ${a.profitFactor !== null ? num(a.profitFactor) : "—"}.`,
      `Avg win ${a.avgWin !== null ? money(a.avgWin, c, true) : "—"}, avg loss ${a.avgLoss !== null ? money(a.avgLoss, c, true) : "—"}, expectancy ${money(a.total.avg, c, true)}/trade.`,
      `• ${fmtBucket(a.onPlan, c)}`,
      `• ${fmtBucket(a.offPlan, c)}`,
      a.biggestLeak
        ? `Biggest leak: ${a.biggestLeak.label} (${money(a.biggestLeak.net, c, true)}). Ask me "What should I do?" for the full plan.`
        : "Ask me \"What should I do?\" for the full plan.",
    ].join("\n");
  }
  return null;
}

export function fallbackAnswer(a: CoachAnalysis): string {
  return [
    a.brief,
    "",
    "Try asking me: \"What should I do?\", \"What should I not do?\", \"My biggest leak?\", \"Should I trade today?\", \"Weekly review\", or about Friday, London, lot size, checklist, feel or setups.",
  ].join("\n");
}

export const QUICK_PROMPTS = [
  "What should I do?",
  "What should I not do?",
  "My biggest leak?",
  "Best session/day?",
  "Should I trade today?",
  "Weekly review",
  "How to become profitable?",
  "Analyse my last 10 trades",
];
