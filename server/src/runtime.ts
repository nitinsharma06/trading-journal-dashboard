import { z } from "zod";
import type { BetterSQLite3Database } from "drizzle-orm/better-sqlite3";

export { z };
export type Ctx = {
  db: <T extends Record<string, unknown> = Record<string, never>>() => BetterSQLite3Database<T>;
  blobs: { put(key: string, bytes: Uint8Array, options: { contentType: string }): Promise<void>; getUrl(key: string): Promise<string>; delete(key: string): Promise<void> };
  inference: { complete(prompt: string, options: { system: string; schema: unknown; timeout_secs: number }): Promise<string> };
  invalidateQueries(): void;
};
export function defineAction<T extends { handler: (ctx: Ctx, args: any) => any }>(action: T): T { return action; }
export type ActionsModule = Record<string, { handler: (ctx: Ctx, args: any) => any }>;
