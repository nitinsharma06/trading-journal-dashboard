// PLACEHOLDER — private data removed from this source export.
//
// In the live dashboard this file holds the one-time merge payload from
// the owner's Notion Trading Journal export (their personal trade
// history). That data is intentionally NOT included in this package.
//
// The shape below matches what server/src/actions.ts (mergeNotionExport)
// expects, so the project still typechecks. To merge your own Notion
// export, fill this array with objects of this shape — or simply use
// the dashboard's CSV import, which needs no code change.

export interface NotionTrade {
  externalId: string;
  symbol: string;
  direction: "long" | "short";
  closeTime: string; // ISO datetime
  volume: number | null;
  netPnl: number;
  grossPnl: number | null;
  session: string | null;
  setup: string | null;
  followedPlan: boolean | null;
  mistake: string | null;
  notes: string | null;
  rMultiple: number | null;
}

export const NOTION_TRADES: NotionTrade[] = [];
