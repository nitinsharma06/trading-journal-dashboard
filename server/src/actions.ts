import { defineAction, z, type ActionsModule, type Ctx } from "./runtime";
import { asc, desc, eq } from "drizzle-orm";
import * as schema from "./schema";
import { NOTION_TRADES } from "./notionTrades";
import { NOTION_SCREENSHOTS } from "./notionScreenshots";

const nullableNumber = z.number().finite().nullable().optional();
const nullableText = (max: number) => z.string().trim().max(max).nullable().optional();

const tradeInput = z.object({
  externalId: nullableText(120),
  symbol: z.string().trim().min(1, "Symbol is required").max(32),
  direction: z.enum(["long", "short"]),
  volume: nullableNumber,
  openTime: z.string().nullable().optional(),
  closeTime: z.string().min(1, "Close time is required"),
  openPrice: nullableNumber,
  closePrice: nullableNumber,
  stopLoss: nullableNumber,
  takeProfit: nullableNumber,
  netPnl: z.number().finite(),
  grossPnl: nullableNumber,
  commission: nullableNumber,
  swap: nullableNumber,
  rMultiple: nullableNumber,
  setup: nullableText(80),
  session: nullableText(80),
  bias: nullableText(40),
  followedPlan: z.boolean().nullable().optional(),
  mistake: nullableText(120),
  checklist: z
    .array(z.enum(["htf", "confirmation", "news", "calm", "lot"]))
    .max(5)
    .nullable()
    .optional(),
  feel: nullableText(40),
  notes: nullableText(4000),
  screenshotLink: nullableText(500),
});

const tradeOut = z.object({
  id: z.number(),
  externalId: z.string().nullable(),
  symbol: z.string(),
  direction: z.enum(["long", "short"]),
  volume: z.number().nullable(),
  openTime: z.string().nullable(),
  closeTime: z.string(),
  openPrice: z.number().nullable(),
  closePrice: z.number().nullable(),
  stopLoss: z.number().nullable(),
  takeProfit: z.number().nullable(),
  netPnl: z.number(),
  grossPnl: z.number().nullable(),
  commission: z.number().nullable(),
  swap: z.number().nullable(),
  rMultiple: z.number().nullable(),
  setup: z.string().nullable(),
  session: z.string().nullable(),
  bias: z.string().nullable(),
  followedPlan: z.boolean().nullable(),
  mistake: z.string().nullable(),
  checklist: z.array(z.string()).nullable(),
  feel: z.string().nullable(),
  notes: z.string().nullable(),
  screenshotUrl: z.string().nullable(),
  screenshotLink: z.string().nullable(),
  source: z.enum(["csv", "manual"]),
});

const settingsOut = z.object({
  firmName: z.string(),
  accountLabel: z.string(),
  startingBalance: z.number().nullable(),
  currency: z.string(),
  dailyLossPct: z.number().nullable(),
  maxDrawdownPct: z.number().nullable(),
  profitTargetPct: z.number().nullable(),
  maxLotCap: z.number().nullable(),
  guardDailyLoss: z.number().nullable(),
  maxTradesPerDay: z.number().nullable(),
  warnFridayLondon: z.boolean(),
  warnAfterLoss: z.boolean(),
});

type TradeInput = z.infer<typeof tradeInput>;

function parseDate(value: string | null | undefined, field: string): Date | null {
  if (!value) return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) throw new Error(`Invalid ${field}: ${value}`);
  return d;
}

function cleanText(value: string | null | undefined): string | null {
  const t = value?.trim();
  return t ? t : null;
}

function toRow(input: TradeInput) {
  const closeTime = parseDate(input.closeTime, "close time");
  if (!closeTime) throw new Error("Close time is required");
  return {
    externalId: cleanText(input.externalId),
    symbol: input.symbol.trim().toUpperCase(),
    direction: input.direction,
    volume: input.volume ?? null,
    openTime: parseDate(input.openTime, "open time"),
    closeTime,
    openPrice: input.openPrice ?? null,
    closePrice: input.closePrice ?? null,
    stopLoss: input.stopLoss ?? null,
    takeProfit: input.takeProfit ?? null,
    netPnl: input.netPnl,
    grossPnl: input.grossPnl ?? null,
    commission: input.commission ?? null,
    swap: input.swap ?? null,
    rMultiple: input.rMultiple ?? null,
    setup: cleanText(input.setup),
    session: cleanText(input.session),
    bias: cleanText(input.bias),
    followedPlan:
      input.followedPlan === null || input.followedPlan === undefined
        ? null
        : input.followedPlan
          ? 1
          : 0,
    mistake: cleanText(input.mistake),
    checklist:
      input.checklist === null || input.checklist === undefined
        ? null
        : JSON.stringify([...new Set(input.checklist)]),
    feel: cleanText(input.feel),
    notes: cleanText(input.notes),
    screenshotLink: cleanText(input.screenshotLink),
    updatedAt: new Date(),
  };
}

/**
 * True when the mistake text affirmatively says the trader "followed all
 * the rules" (the journal also spells it "Follwed all the rules"). Negated
 * forms ("Not follwed all the rules", "Did not followed all the rules")
 * do not count. Such trades followed the plan and must not be off-plan.
 * Keep in sync with the same helper in client/src/csv.ts.
 */
function mistakeSaysFollowedAllRules(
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
 * Setup named by the Logic section recorded in the notes, if any:
 * "Logic: Flash Strategy | Planned R:R 1:2" => "Flash Strategy",
 * "Logic: ICT" => "ICT". Only the Logic segment counts — a mention
 * elsewhere (mistake, feel) does not. Keep in sync with the same rule
 * in client/src/csv.ts.
 */
function logicSetupTag(
  notes: string | null | undefined,
): "Flash Strategy" | "ICT" | null {
  if (!notes) return null;
  const segment = notes.match(/(?:^|\|)\s*Logic:\s*([^|]*)/i)?.[1];
  if (segment === undefined) return null;
  if (/\bflash\s+strategy\b/i.test(segment)) return "Flash Strategy";
  if (/\bict\b/i.test(segment)) return "ICT";
  return null;
}

/**
 * Setup for an imported trade: an existing setup always wins; only an
 * untagged/blank setup is filled from the Logic section's setup tag.
 */
function setupWithLogicFallback(
  setup: string | null | undefined,
  notes: string | null | undefined,
): string | null {
  const current = cleanText(setup);
  if (current && current.toLowerCase() !== "untagged") return current;
  return logicSetupTag(notes) ?? current;
}

function dedupeKeyFor(input: TradeInput): string {
  const ext = cleanText(input.externalId);
  if (ext) return `ext:${ext}`;
  return [
    "row",
    input.symbol.trim().toUpperCase(),
    input.direction,
    input.openTime ?? "",
    input.closeTime,
    input.volume ?? "",
    input.openPrice ?? "",
    input.closePrice ?? "",
    input.netPnl,
  ].join("|");
}

function parseChecklist(value: string | null): string[] | null {
  if (value === null) return null;
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed)
      ? parsed.filter((v): v is string => typeof v === "string")
      : null;
  } catch {
    return null;
  }
}

async function loadSettings(ctx: Ctx) {
  const db = ctx.db<typeof schema>();
  const rows = await db.select().from(schema.settings).where(eq(schema.settings.id, 1));
  const row = rows[0];
  if (row) return row;
  const [inserted] = await db
    .insert(schema.settings)
    .values({ id: 1, firmName: "The Funded Room" })
    .returning();
  if (!inserted) throw new Error("Could not create settings");
  return inserted;
}

export const Actions = {
  getState: defineAction({
    description:
      "Returns the journal settings, all trades (oldest first), and recent CSV import history.",
    request: z.object({}),
    response: z.object({
      settings: settingsOut,
      trades: z.array(tradeOut),
      imports: z.array(
        z.object({
          id: z.number(),
          filename: z.string(),
          rowsTotal: z.number(),
          rowsImported: z.number(),
          rowsSkipped: z.number(),
          createdAt: z.string(),
        }),
      ),
    }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const s = await loadSettings(ctx);
      const rows = await db
        .select()
        .from(schema.trades)
        .orderBy(asc(schema.trades.closeTime), asc(schema.trades.id))
        .limit(10000);
      const batches = await db
        .select()
        .from(schema.importBatches)
        .orderBy(desc(schema.importBatches.id))
        .limit(20);
      const trades = await Promise.all(
        rows.map(async (r) => ({
          id: r.id,
          externalId: r.externalId,
          symbol: r.symbol,
          direction: r.direction,
          volume: r.volume,
          openTime: r.openTime ? r.openTime.toISOString() : null,
          closeTime: r.closeTime.toISOString(),
          openPrice: r.openPrice,
          closePrice: r.closePrice,
          stopLoss: r.stopLoss,
          takeProfit: r.takeProfit,
          netPnl: r.netPnl,
          grossPnl: r.grossPnl,
          commission: r.commission,
          swap: r.swap,
          rMultiple: r.rMultiple,
          setup: r.setup,
          session: r.session,
          bias: r.bias,
          followedPlan: r.followedPlan === null ? null : r.followedPlan === 1,
          mistake: r.mistake,
          checklist: parseChecklist(r.checklist),
          feel: r.feel,
          notes: r.notes,
          screenshotUrl: r.screenshotBlobKey
            ? await ctx.blobs.getUrl(r.screenshotBlobKey).catch(() => null)
            : null,
          screenshotLink: r.screenshotLink,
          source: r.source,
        })),
      );
      return {
        settings: {
          firmName: s.firmName,
          accountLabel: s.accountLabel,
          startingBalance: s.startingBalance,
          currency: s.currency,
          dailyLossPct: s.dailyLossPct,
          maxDrawdownPct: s.maxDrawdownPct,
          profitTargetPct: s.profitTargetPct,
          maxLotCap: s.maxLotCap,
          guardDailyLoss: s.guardDailyLoss,
          maxTradesPerDay: s.maxTradesPerDay,
          warnFridayLondon: s.warnFridayLondon === 1,
          warnAfterLoss: s.warnAfterLoss === 1,
        },
        trades,
        imports: batches.map((b) => ({
          id: b.id,
          filename: b.filename,
          rowsTotal: b.rowsTotal,
          rowsImported: b.rowsImported,
          rowsSkipped: b.rowsSkipped,
          createdAt: b.createdAt.toISOString(),
        })),
      };
    },
  }),

  updateSettings: defineAction({
    description:
      "Updates the prop firm account settings and personal risk guardrails: firm, account label, starting balance, currency, limits, profit target, lot cap, daily loss guardrail, max trades per day, and warning toggles.",
    request: z.object({
      firmName: z.string().trim().min(1).max(80),
      accountLabel: z.string().trim().max(80),
      startingBalance: z.number().finite().positive().nullable(),
      currency: z.string().trim().min(1).max(8),
      dailyLossPct: z.number().finite().min(0).max(100).nullable(),
      maxDrawdownPct: z.number().finite().min(0).max(100).nullable(),
      profitTargetPct: z.number().finite().min(0).max(1000).nullable(),
      maxLotCap: z.number().finite().positive().max(1000).nullable(),
      guardDailyLoss: z.number().finite().positive().max(10000000).nullable(),
      maxTradesPerDay: z.number().int().min(1).max(100).nullable(),
      warnFridayLondon: z.boolean(),
      warnAfterLoss: z.boolean(),
    }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args): Promise<{ ok: true }> {
      const db = ctx.db<typeof schema>();
      await loadSettings(ctx);
      await db
        .update(schema.settings)
        .set({
          ...args,
          warnFridayLondon: args.warnFridayLondon ? 1 : 0,
          warnAfterLoss: args.warnAfterLoss ? 1 : 0,
          updatedAt: new Date(),
        })
        .where(eq(schema.settings.id, 1));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  importTrades: defineAction({
    description:
      "Imports trades parsed from a prop firm CSV export, skipping duplicates already in the journal, and records the import in the sync history.",
    request: z.object({
      filename: z.string().trim().min(1).max(200),
      trades: z.array(tradeInput).min(1).max(5000),
    }),
    response: z.object({
      imported: z.number(),
      skipped: z.number(),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      let imported = 0;
      const values = args.trades.map((t) => ({
        ...toRow({
          ...t,
          // "Followed all the rules" in the mistake column means on-plan,
          // whatever the source file's plan/logic column recorded.
          followedPlan: mistakeSaysFollowedAllRules(t.mistake)
            ? true
            : t.followedPlan,
          // Untagged + Flash Strategy/ICT in the Logic section => tag it.
          setup: setupWithLogicFallback(t.setup, t.notes),
        }),
        dedupeKey: dedupeKeyFor(t),
        source: "csv" as const,
      }));
      for (let i = 0; i < values.length; i += 100) {
        const chunk = values.slice(i, i + 100);
        const inserted = await db
          .insert(schema.trades)
          .values(chunk)
          .onConflictDoNothing({ target: schema.trades.dedupeKey })
          .returning({ id: schema.trades.id });
        imported += inserted.length;
      }
      const skipped = args.trades.length - imported;
      await db.insert(schema.importBatches).values({
        filename: args.filename,
        rowsTotal: args.trades.length,
        rowsImported: imported,
        rowsSkipped: skipped,
      });
      ctx.invalidateQueries();
      return { imported, skipped };
    },
  }),

  addTrade: defineAction({
    description: "Adds one manually entered trade with its journal fields.",
    request: tradeInput,
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [inserted] = await db
        .insert(schema.trades)
        .values({
          ...toRow(args),
          dedupeKey: `manual:${crypto.randomUUID()}`,
          source: "manual",
        })
        .returning({ id: schema.trades.id });
      if (!inserted) throw new Error("Could not add trade");
      ctx.invalidateQueries();
      return { id: inserted.id };
    },
  }),

  updateTrade: defineAction({
    description:
      "Updates a trade's core fields and journal fields (setup, session, bias, plan adherence, mistake, notes, R multiple).",
    request: z.object({ id: z.number().int().positive(), trade: tradeInput }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args): Promise<{ ok: true }> {
      const db = ctx.db<typeof schema>();
      await db
        .update(schema.trades)
        .set(toRow(args.trade))
        .where(eq(schema.trades.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  deleteTrade: defineAction({
    description: "Deletes one trade and its screenshot from the journal.",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args): Promise<{ ok: true }> {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.trades)
        .where(eq(schema.trades.id, args.id));
      const row = rows[0];
      if (row?.screenshotBlobKey) {
        await ctx.blobs.delete(row.screenshotBlobKey).catch(() => undefined);
      }
      await db.delete(schema.trades).where(eq(schema.trades.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  uploadScreenshot: defineAction({
    description: "Attaches a chart screenshot image to a trade.",
    request: z.object({
      tradeId: z.number().int().positive(),
      dataBase64: z.string().min(1).max(20_000_000),
      mimeType: z.string().max(60),
    }),
    response: z.object({ url: z.string() }),
    async handler(ctx, args) {
      if (!args.mimeType.startsWith("image/")) {
        throw new Error("Screenshot must be an image file");
      }
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.trades)
        .where(eq(schema.trades.id, args.tradeId));
      const row = rows[0];
      if (!row) throw new Error("Trade not found");
      const ext = args.mimeType.split("/")[1]?.replace(/[^a-z0-9]/gi, "") || "png";
      const key = `screenshots/trade-${args.tradeId}-${Date.now()}.${ext}`;
      const binary = atob(args.dataBase64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      await ctx.blobs.put(key, bytes, { contentType: args.mimeType });
      if (row.screenshotBlobKey) {
        await ctx.blobs.delete(row.screenshotBlobKey).catch(() => undefined);
      }
      await db
        .update(schema.trades)
        .set({ screenshotBlobKey: key, updatedAt: new Date() })
        .where(eq(schema.trades.id, args.tradeId));
      ctx.invalidateQueries();
      return { url: await ctx.blobs.getUrl(key) };
    },
  }),

  removeScreenshot: defineAction({
    description: "Removes the chart screenshot attached to a trade.",
    request: z.object({ tradeId: z.number().int().positive() }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args): Promise<{ ok: true }> {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.trades)
        .where(eq(schema.trades.id, args.tradeId));
      const row = rows[0];
      if (row?.screenshotBlobKey) {
        await ctx.blobs.delete(row.screenshotBlobKey).catch(() => undefined);
      }
      await db
        .update(schema.trades)
        .set({ screenshotBlobKey: null, updatedAt: new Date() })
        .where(eq(schema.trades.id, args.tradeId));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  mergeNotionExport: defineAction({
    description:
      "One-time merge of the user's Notion Trading Journal export (155 trades with chart screenshots) into the journal, skipping duplicates; safe to run again, it will not re-add trades after the first merge.",
    request: z.object({}),
    response: z.object({
      imported: z.number(),
      skipped: z.number(),
      screenshotsAttached: z.number(),
      notionTrades: z.number(),
      notionNetPnl: z.number(),
      totalTrades: z.number(),
    }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const filename = "Notion Trading Journal export";
      const batches = await db
        .select()
        .from(schema.importBatches)
        .where(eq(schema.importBatches.filename, filename));
      const notionIds = new Set<string>(NOTION_TRADES.map((t) => t.externalId));

      let imported = 0;
      let screenshotsAttached = 0;

      if (batches.length === 0) {
        const values = NOTION_TRADES.map((t) => ({
          ...toRow({
            externalId: t.externalId,
            symbol: t.symbol,
            direction: t.direction,
            volume: t.volume,
            closeTime: t.closeTime,
            netPnl: t.netPnl,
            grossPnl: t.grossPnl,
            rMultiple: t.rMultiple,
            // Untagged + Flash Strategy/ICT in the Logic section => tag it.
            setup: setupWithLogicFallback(t.setup, t.notes),
            session: t.session,
            // "Followed all the rules" in the mistake column means on-plan.
            followedPlan: mistakeSaysFollowedAllRules(t.mistake)
              ? true
              : t.followedPlan,
            mistake: t.mistake,
            notes: t.notes,
          }),
          dedupeKey: `ext:${t.externalId}`,
          source: "csv" as const,
        }));
        for (let i = 0; i < values.length; i += 100) {
          const inserted = await db
            .insert(schema.trades)
            .values(values.slice(i, i + 100))
            .onConflictDoNothing({ target: schema.trades.dedupeKey })
            .returning({ id: schema.trades.id });
          imported += inserted.length;
        }

        // Attach the first chart screenshot per trade where the export had
        // one and the trade doesn't already carry a screenshot.
        const rows = await db.select().from(schema.trades);
        const pending = rows.filter(
          (r) =>
            r.externalId !== null &&
            notionIds.has(r.externalId) &&
            !r.screenshotBlobKey &&
            NOTION_SCREENSHOTS[r.externalId] !== undefined,
        );
        for (let i = 0; i < pending.length; i += 10) {
          await Promise.all(
            pending.slice(i, i + 10).map(async (r) => {
              const externalId = r.externalId as string;
              const dataBase64 = NOTION_SCREENSHOTS[externalId] as string;
              const binary = atob(dataBase64);
              const bytes = new Uint8Array(binary.length);
              for (let j = 0; j < binary.length; j++) bytes[j] = binary.charCodeAt(j);
              const key = `screenshots/${externalId}.webp`;
              await ctx.blobs.put(key, bytes, { contentType: "image/webp" });
              await db
                .update(schema.trades)
                .set({ screenshotBlobKey: key, updatedAt: new Date() })
                .where(eq(schema.trades.id, r.id));
            }),
          );
          screenshotsAttached += Math.min(10, pending.length - i);
        }

        await db.insert(schema.importBatches).values({
          filename,
          rowsTotal: NOTION_TRADES.length,
          rowsImported: imported,
          rowsSkipped: NOTION_TRADES.length - imported,
        });
        ctx.invalidateQueries();
      }

      const all = await db.select().from(schema.trades);
      const notion = all.filter(
        (r) => r.externalId !== null && notionIds.has(r.externalId),
      );
      return {
        imported,
        skipped: NOTION_TRADES.length - imported,
        screenshotsAttached,
        notionTrades: notion.length,
        notionNetPnl:
          Math.round(notion.reduce((sum, r) => sum + r.netPnl, 0) * 100) / 100,
        totalTrades: all.length,
      };
    },
  }),

  fixFollowedAllRulesPlan: defineAction({
    description:
      "One-time correction: trades whose mistake text affirmatively says 'followed all the rules' (including the 'Follwed' spelling) are marked as followed-plan so the Off-plan label is removed; negated texts and the mistake text itself are left unchanged. Safe to run again.",
    request: z.object({}),
    response: z.object({
      matched: z.number(),
      changed: z.number(),
      alreadyOnPlan: z.number(),
      totalTrades: z.number(),
      netPnl: z.number(),
      planYesBefore: z.number(),
      planYesAfter: z.number(),
      planCount: z.number(),
    }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.trades);
      const matched = rows.filter((r) =>
        mistakeSaysFollowedAllRules(r.mistake),
      );
      const toFix = matched.filter((r) => r.followedPlan !== 1);
      const planRows = rows.filter((r) => r.followedPlan !== null);
      const planYesBefore = planRows.filter((r) => r.followedPlan === 1).length;
      for (const r of toFix) {
        await db
          .update(schema.trades)
          .set({ followedPlan: 1, updatedAt: new Date() })
          .where(eq(schema.trades.id, r.id));
      }
      if (toFix.length > 0) ctx.invalidateQueries();
      return {
        matched: matched.length,
        changed: toFix.length,
        alreadyOnPlan: matched.length - toFix.length,
        totalTrades: rows.length,
        netPnl:
          Math.round(rows.reduce((sum, r) => sum + r.netPnl, 0) * 100) / 100,
        planYesBefore,
        planYesAfter: planYesBefore + toFix.length,
        planCount: planRows.length + toFix.filter((r) => r.followedPlan === null).length,
      };
    },
  }),

  tagLogicSetups: defineAction({
    description:
      "One-time correction: trades whose Logic section mentions Flash Strategy or ICT and whose setup is untagged/blank get that setup tag; trades with an existing setup are never overwritten. Safe to run again.",
    request: z.object({}),
    response: z.object({
      flashMatched: z.number(),
      flashChanged: z.number(),
      ictMatched: z.number(),
      ictChanged: z.number(),
      alreadyTagged: z.number(),
      otherSetupKept: z.number(),
      totalTrades: z.number(),
      netPnl: z.number(),
      flashCountAfter: z.number(),
      flashNetAfter: z.number(),
      ictCountAfter: z.number(),
      ictNetAfter: z.number(),
      untaggedAfter: z.number(),
    }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.trades);
      let flashMatched = 0;
      let flashChanged = 0;
      let ictMatched = 0;
      let ictChanged = 0;
      let alreadyTagged = 0;
      let otherSetupKept = 0;
      const finalSetup = new Map<number, string | null>();
      for (const r of rows) {
        const tag = logicSetupTag(r.notes);
        const current = cleanText(r.setup);
        const untagged = !current || current.toLowerCase() === "untagged";
        finalSetup.set(r.id, current);
        if (!tag) continue;
        if (tag === "Flash Strategy") flashMatched++;
        else ictMatched++;
        if (untagged) {
          await db
            .update(schema.trades)
            .set({ setup: tag, updatedAt: new Date() })
            .where(eq(schema.trades.id, r.id));
          finalSetup.set(r.id, tag);
          if (tag === "Flash Strategy") flashChanged++;
          else ictChanged++;
        } else if (current.toLowerCase() === tag.toLowerCase()) {
          alreadyTagged++;
        } else {
          otherSetupKept++;
        }
      }
      if (flashChanged + ictChanged > 0) ctx.invalidateQueries();
      const after = (label: string) =>
        rows.filter(
          (r) => (finalSetup.get(r.id) ?? "").toLowerCase() === label,
        );
      const flashAfter = after("flash strategy");
      const ictAfter = after("ict");
      const round2 = (n: number) => Math.round(n * 100) / 100;
      return {
        flashMatched,
        flashChanged,
        ictMatched,
        ictChanged,
        alreadyTagged,
        otherSetupKept,
        totalTrades: rows.length,
        netPnl: round2(rows.reduce((sum, r) => sum + r.netPnl, 0)),
        flashCountAfter: flashAfter.length,
        flashNetAfter: round2(flashAfter.reduce((sum, r) => sum + r.netPnl, 0)),
        ictCountAfter: ictAfter.length,
        ictNetAfter: round2(ictAfter.reduce((sum, r) => sum + r.netPnl, 0)),
        untaggedAfter: rows.filter((r) => {
          const s = finalSetup.get(r.id);
          return !s || s.toLowerCase() === "untagged";
        }).length,
      };
    },
  }),

  askCoach: defineAction({
    description:
      "Duke, the AI trading coach: answers a free-text question about the user's trading journal using a factual summary computed from their trades; discipline and risk coaching only, never buy/sell signals.",
    request: z.object({
      question: z.string().trim().min(1).max(500),
      context: z.string().trim().min(1).max(12000),
      history: z
        .array(
          z.object({
            role: z.enum(["user", "assistant"]),
            text: z.string().max(4000),
          }),
        )
        .max(10)
        .optional(),
    }),
    response: z.object({ answer: z.string() }),
    async handler(ctx, args) {
      const history = (args.history ?? [])
        .map((m) => `${m.role === "user" ? "Trader" : "Duke"}: ${m.text}`)
        .join("\n");
      const answer = await ctx.inference.complete(
        [
          "Facts computed live from the trader's own journal (the only numbers you may cite):",
          args.context,
          history ? `\nConversation so far:\n${history}` : "",
          `\nTrader's question: ${args.question}`,
        ].join("\n"),
        {
          system:
            "You are Duke, the trader's personal AI trading coach inside his journal dashboard. Your name is Duke: if asked who you are, introduce yourself as Duke, his trading coach; otherwise just answer as Duke without repeating your name every time. Answer only from the journal facts provided; cite his actual counts, net P&L and win rates, and never invent numbers. Be direct, supportive and specific: tell him what to do and what not to do based on his data. Discipline, risk management and process coaching only — never give buy/sell signals, entry prices, stop-loss or take-profit levels, or market predictions. Keep it under 220 words, use short bullet lines starting with '•' where helpful, and bold key figures with **.",
          schema: z.string(),
          timeout_secs: 60,
        },
      );
      return { answer: answer.trim() };
    },
  }),

  clearAllTrades: defineAction({
    description:
      "Deletes every trade and the import history, for starting the journal over. Account settings are kept.",
    request: z.object({ confirm: z.literal("DELETE ALL") }),
    response: z.object({ deleted: z.number() }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.trades);
      for (const r of rows) {
        if (r.screenshotBlobKey) {
          await ctx.blobs.delete(r.screenshotBlobKey).catch(() => undefined);
        }
      }
      await db.delete(schema.trades);
      await db.delete(schema.importBatches);
      ctx.invalidateQueries();
      return { deleted: rows.length };
    },
  }),
} satisfies ActionsModule;
