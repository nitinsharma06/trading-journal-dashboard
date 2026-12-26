import express from "express";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import cookieParser from "cookie-parser";
import jwt from "jsonwebtoken";
import { timingSafeEqual } from "node:crypto";
import { mkdir, readFile, writeFile, unlink } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import * as schema from "./schema.js";
import { Actions } from "./actions.js";
import type { Ctx } from "./runtime.js";

const app = express();
const port = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === "production";
const accessPassword = process.env.PRIVATE_ACCESS_PASSWORD;
const sessionSecret = process.env.SESSION_SECRET;
if (isProduction && (!accessPassword || accessPassword.length < 14 || !sessionSecret || sessionSecret.length < 32)) {
  throw new Error("Set PRIVATE_ACCESS_PASSWORD (14+ chars) and SESSION_SECRET (32+ chars) before production start.");
}
const secret = sessionSecret || "local-development-only-secret-change-me";
const dataDir = process.env.DATA_DIR || path.resolve("./data");
const blobDir = path.join(dataDir, "blobs");
await mkdir(blobDir, { recursive: true });
const sqlite = new Database(path.join(dataDir, "journal.sqlite"));
sqlite.pragma("journal_mode = WAL");
sqlite.pragma("foreign_keys = ON");
const db = drizzle(sqlite, { schema });

// Create the exact schema represented by server/src/schema.ts on first boot.
sqlite.exec(`
CREATE TABLE IF NOT EXISTS settings (id INTEGER PRIMARY KEY, firm_name TEXT NOT NULL DEFAULT 'The Funded Room', account_label TEXT NOT NULL DEFAULT '', starting_balance REAL, currency TEXT NOT NULL DEFAULT 'USD', daily_loss_pct REAL, max_drawdown_pct REAL, profit_target_pct REAL, max_lot_cap REAL DEFAULT 0.1, guard_daily_loss REAL DEFAULT 100, max_trades_per_day INTEGER DEFAULT 2, warn_friday_london INTEGER NOT NULL DEFAULT 1, warn_after_loss INTEGER NOT NULL DEFAULT 1, updated_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS trades (id INTEGER PRIMARY KEY AUTOINCREMENT, external_id TEXT, dedupe_key TEXT NOT NULL UNIQUE, symbol TEXT NOT NULL, direction TEXT NOT NULL, volume REAL, open_time INTEGER, close_time INTEGER NOT NULL, open_price REAL, close_price REAL, stop_loss REAL, take_profit REAL, net_pnl REAL NOT NULL, gross_pnl REAL, commission REAL, swap REAL, r_multiple REAL, setup TEXT, session TEXT, bias TEXT, followed_plan INTEGER, mistake TEXT, checklist TEXT, feel TEXT, notes TEXT, screenshot_blob_key TEXT, screenshot_link TEXT, source TEXT NOT NULL DEFAULT 'manual', created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS trades_close_time_idx ON trades(close_time);
CREATE TABLE IF NOT EXISTS import_batches (id INTEGER PRIMARY KEY AUTOINCREMENT, filename TEXT NOT NULL, rows_total INTEGER NOT NULL, rows_imported INTEGER NOT NULL, rows_skipped INTEGER NOT NULL, created_at INTEGER NOT NULL);
`);

app.disable("x-powered-by");
app.get("/health", (_req, res) => res.json({ ok: true }));
app.use(helmet({ contentSecurityPolicy: false, crossOriginEmbedderPolicy: false }));
app.use(express.json({ limit: "18mb" }));
app.use(cookieParser());
const loginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 8, standardHeaders: true, legacyHeaders: false, message: { error: "Too many login attempts. Try again later." } });
const cookieOptions = { httpOnly: true, secure: isProduction, sameSite: "strict" as const, path: "/", maxAge: 12 * 60 * 60 * 1000 };
function authenticated(req: express.Request, res: express.Response, next: express.NextFunction) {
  const token = req.cookies?.tj_session;
  if (!token) return res.status(401).json({ error: "Authentication required" });
  try { jwt.verify(token, secret); next(); } catch { res.clearCookie("tj_session", { path: "/" }); return res.status(401).json({ error: "Session expired. Please sign in again." }); }
}
function passwordMatches(candidate: string) {
  if (!accessPassword) return !isProduction && candidate === "local-dev";
  const a = Buffer.from(candidate); const b = Buffer.from(accessPassword);
  return a.length === b.length && timingSafeEqual(a, b);
}
app.post("/api/login", loginLimiter, (req, res) => {
  const password = typeof req.body?.password === "string" ? req.body.password : "";
  if (!passwordMatches(password)) return res.status(401).json({ error: "Invalid access password" });
  const token = jwt.sign({ scope: "private-journal" }, secret, { expiresIn: "12h", issuer: "trading-journal" });
  res.cookie("tj_session", token, cookieOptions).json({ ok: true });
});
app.post("/api/logout", authenticated, (_req, res) => res.clearCookie("tj_session", { path: "/" }).json({ ok: true }));
app.get("/api/session", authenticated, (_req, res) => res.json({ authenticated: true }));
app.post("/api/actions", authenticated, async (req, res) => {
  try {
    const actionName = req.body?.action;
    const action = (Actions as Record<string, any>)[actionName];
    if (!action || typeof action.handler !== "function") return res.status(404).json({ error: "Unknown action" });
    const args = action.request.parse(req.body?.args ?? {});
    const ctx: Ctx = {
      db: <T extends Record<string, unknown> = Record<string, never>>() => db as any,
      blobs: {
        put: async (key, bytes) => { const target = path.join(blobDir, path.basename(key)); await writeFile(target, bytes); },
        getUrl: async (key) => `/api/blobs/${encodeURIComponent(path.basename(key))}`,
        delete: async (key) => { try { await unlink(path.join(blobDir, path.basename(key))); } catch {} },
      },
      inference: { complete: async (prompt, options) => {
        const endpoint = process.env.AI_BASE_URL || "https://api.openai.com/v1/chat/completions";
        const apiKey = process.env.AI_API_KEY;
        if (!apiKey) throw new Error("Duke AI is not configured yet. Set AI_API_KEY on the server.");
        const response = await fetch(endpoint, { method: "POST", headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" }, body: JSON.stringify({ model: process.env.AI_MODEL || "gpt-4o-mini", temperature: 0.3, messages: [{ role: "system", content: options.system }, { role: "user", content: prompt }] }), signal: AbortSignal.timeout(options.timeout_secs * 1000) });
        if (!response.ok) throw new Error(`AI provider returned ${response.status}`);
        const payload = await response.json() as any;
        return String(payload.choices?.[0]?.message?.content || "");
      } },
      invalidateQueries: () => undefined,
    };
    const result = await action.handler(ctx, args);
    res.json({ result });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Request failed";
    res.status(400).json({ error: message });
  }
});
app.get("/api/blobs/:key", authenticated, async (req, res) => {
  const key = path.basename(req.params.key);
  const file = path.join(blobDir, key);
  if (!existsSync(file)) return res.sendStatus(404);
  const ext = path.extname(key).toLowerCase();
  const type = ext === ".webp" ? "image/webp" : ext === ".jpg" || ext === ".jpeg" ? "image/jpeg" : ext === ".gif" ? "image/gif" : "image/png";
  res.type(type).send(await readFile(file));
});
if (isProduction) app.use(express.static(path.resolve("client/dist")));
app.get("*", (_req, res) => {
  if (isProduction) return res.sendFile(path.resolve("client/dist/index.html"));
  res.status(200).send("Trading Journal API is running. Start the Vite client separately in development.");
});
app.listen(port, "0.0.0.0", () => console.log(`Trading Journal listening on ${port}`));
