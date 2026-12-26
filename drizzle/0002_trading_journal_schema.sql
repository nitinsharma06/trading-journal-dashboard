DROP TABLE entries;
--> statement-breakpoint
DROP TABLE entry_details;
--> statement-breakpoint
CREATE TABLE settings (
  id INTEGER PRIMARY KEY,
  firm_name TEXT NOT NULL DEFAULT 'The Funded Room',
  account_label TEXT NOT NULL DEFAULT '',
  starting_balance REAL,
  currency TEXT NOT NULL DEFAULT 'USD',
  daily_loss_pct REAL,
  max_drawdown_pct REAL,
  profit_target_pct REAL,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE trades (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  external_id TEXT,
  dedupe_key TEXT NOT NULL UNIQUE,
  symbol TEXT NOT NULL,
  direction TEXT NOT NULL,
  volume REAL,
  open_time INTEGER,
  close_time INTEGER NOT NULL,
  open_price REAL,
  close_price REAL,
  stop_loss REAL,
  take_profit REAL,
  net_pnl REAL NOT NULL,
  gross_pnl REAL,
  commission REAL,
  swap REAL,
  r_multiple REAL,
  setup TEXT,
  session TEXT,
  bias TEXT,
  followed_plan INTEGER,
  mistake TEXT,
  notes TEXT,
  screenshot_blob_key TEXT,
  screenshot_link TEXT,
  source TEXT NOT NULL DEFAULT 'manual',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX trades_close_time_idx ON trades (close_time);
--> statement-breakpoint
CREATE TABLE import_batches (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  filename TEXT NOT NULL,
  rows_total INTEGER NOT NULL,
  rows_imported INTEGER NOT NULL,
  rows_skipped INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
