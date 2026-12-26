ALTER TABLE trades ADD COLUMN checklist text;
--> statement-breakpoint
ALTER TABLE trades ADD COLUMN feel text;
--> statement-breakpoint
ALTER TABLE settings ADD COLUMN max_lot_cap real DEFAULT 0.1;
--> statement-breakpoint
ALTER TABLE settings ADD COLUMN guard_daily_loss real DEFAULT 100;
--> statement-breakpoint
ALTER TABLE settings ADD COLUMN max_trades_per_day integer DEFAULT 2;
--> statement-breakpoint
ALTER TABLE settings ADD COLUMN warn_friday_london integer NOT NULL DEFAULT 1;
--> statement-breakpoint
ALTER TABLE settings ADD COLUMN warn_after_loss integer NOT NULL DEFAULT 1;
