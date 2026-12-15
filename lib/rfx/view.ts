/**
 * The RFx as sent: pure helpers for the record's RFx tab and its Excel export.
 * Live columns follow the Compare defaults (ex-GST, like-for-like) and the trust rule: a vendor counts for a line
 * only with a countable price (confirmed, converted or accepted, no open outlier).
 */
import { countable, l1ByLine, type CompareOptions, type CompareQuote } from "@/lib/compare/l1";

export const RFX_VIEW_OPTIONS: CompareOptions = { basis: "ex_gst", includeAlternates: false };

/** Spot buys ask for one total quantity; every other contract type asks for a yearly volume. */
export function qtyLabel(contractType: string | null | undefined): "Total qty" | "Annual qty" {
  return /spot/i.test(contractType ?? "") ? "Total qty" : "Annual qty";
}

export interface LiveLine {
  rfx_line_id: string;
  quotes_received: number;
  l1_vendor_id: string | null;
  l1_price: number | null;
}

/** Per line: how many vendors have a countable price, and who is L1 (lowest countable, ties by vendor id). */
export function liveColumns(lineIds: string[], quotes: CompareQuote[], o: CompareOptions = RFX_VIEW_OPTIONS): LiveLine[] {
  const l1 = new Map(l1ByLine(lineIds.map((id) => ({ id, annual_qty: 0, last_po_price: null })), quotes, o).map((x) => [x.rfx_line_id, x]));
  return lineIds.map((id) => {
    const vendors = new Set(quotes.filter((q) => q.rfx_line_id === id && countable(q, o)).map((q) => q.vendor_id));
    const best = l1.get(id);
    return { rfx_line_id: id, quotes_received: vendors.size, l1_vendor_id: best?.vendor_id ?? null, l1_price: best?.price ?? null };
  });
}

export type ReplyStatus = { kind: "replied"; at: string; files: number } | { kind: "none" };

/** A vendor's reply status from its files on this RFQ. */
export function replyStatus(fileDates: string[]): ReplyStatus {
  if (!fileDates.length) return { kind: "none" };
  return { kind: "replied", at: [...fileDates].sort()[0], files: fileDates.length };
}
