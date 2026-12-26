import { integer, real, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const settings = sqliteTable("settings", {
  id: integer("id").primaryKey(),
  firmName: text("firm_name").notNull().default("The Funded Room"),
  accountLabel: text("account_label").notNull().default(""),
  startingBalance: real("starting_balance"),
  currency: text("currency").notNull().default("USD"),
  dailyLossPct: real("daily_loss_pct"),
  maxDrawdownPct: real("max_drawdown_pct"),
  profitTargetPct: real("profit_target_pct"),
  maxLotCap: real("max_lot_cap").default(0.1),
  guardDailyLoss: real("guard_daily_loss").default(100),
  maxTradesPerDay: integer("max_trades_per_day").default(2),
  warnFridayLondon: integer("warn_friday_london").notNull().default(1),
  warnAfterLoss: integer("warn_after_loss").notNull().default(1),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const trades = sqliteTable("trades", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  externalId: text("external_id"),
  dedupeKey: text("dedupe_key").notNull().unique(),
  symbol: text("symbol").notNull(),
  direction: text("direction", { enum: ["long", "short"] }).notNull(),
  volume: real("volume"),
  openTime: integer("open_time", { mode: "timestamp_ms" }),
  closeTime: integer("close_time", { mode: "timestamp_ms" }).notNull(),
  openPrice: real("open_price"),
  closePrice: real("close_price"),
  stopLoss: real("stop_loss"),
  takeProfit: real("take_profit"),
  netPnl: real("net_pnl").notNull(),
  grossPnl: real("gross_pnl"),
  commission: real("commission"),
  swap: real("swap"),
  rMultiple: real("r_multiple"),
  setup: text("setup"),
  session: text("session"),
  bias: text("bias"),
  followedPlan: integer("followed_plan"),
  mistake: text("mistake"),
  checklist: text("checklist"),
  feel: text("feel"),
  notes: text("notes"),
  screenshotBlobKey: text("screenshot_blob_key"),
  screenshotLink: text("screenshot_link"),
  source: text("source", { enum: ["csv", "manual"] }).notNull().default("manual"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const importBatches = sqliteTable("import_batches", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  filename: text("filename").notNull(),
  rowsTotal: integer("rows_total").notNull(),
  rowsImported: integer("rows_imported").notNull(),
  rowsSkipped: integer("rows_skipped").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});
