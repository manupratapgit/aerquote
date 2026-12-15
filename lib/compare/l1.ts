/**
 * L1 and totals. Pure and deterministic. Trust rule: only confirmed, converted or accepted_by_buyer values enter a total,
 * and every total carries its coverage ("27 of 30 lines"). A value with an open price outlier is held out too.
 */
import { isTrusted, r2, type QuoteStatus } from "@/lib/normalize/normalize";

export interface CompareQuote {
  vendor_id: string;
  rfx_line_id: string;
  is_alternate: boolean;
  unit_price_inr_ex_gst: number | null;
  landed_unit_price_inr: number | null;
  status: QuoteStatus;
  /** An open price_outlier exception: shown, but held out of L1 and totals until the buyer accepts or edits it. */
  held?: boolean;
  /** stated lead time in days, if the vendor gave one */
  lead_time_days?: number | null;
}

export interface CompareLine {
  id: string;
  annual_qty: number;
  last_po_price: number | null;
}

export interface CompareOptions {
  basis: "ex_gst" | "landed";
  includeAlternates: boolean;
}

export const priceOf = (q: CompareQuote, basis: CompareOptions["basis"]) =>
  basis === "landed" ? q.landed_unit_price_inr : q.unit_price_inr_ex_gst;

/** Values that may enter totals under the given options. */
export function countable(q: CompareQuote, o: CompareOptions): boolean {
  return isTrusted(q.status) && !q.held && priceOf(q, o.basis) != null && (o.includeAlternates || !q.is_alternate);
}

export interface L1Line {
  rfx_line_id: string;
  vendor_id: string | null;
  price: number | null;
  is_alternate: boolean;
  /** vendors tied at L1 (same price) */
  ties: string[];
}

/** Lowest countable price per line. Ties broken by vendor id order so the result is stable. */
export function l1ByLine(lines: CompareLine[], quotes: CompareQuote[], o: CompareOptions): L1Line[] {
  return lines.map((l) => {
    const c = quotes.filter((q) => q.rfx_line_id === l.id && countable(q, o));
    if (!c.length) return { rfx_line_id: l.id, vendor_id: null, price: null, is_alternate: false, ties: [] };
    const min = Math.min(...c.map((q) => priceOf(q, o.basis)!));
    const at = c.filter((q) => priceOf(q, o.basis) === min).sort((a, b) => a.vendor_id.localeCompare(b.vendor_id));
    return { rfx_line_id: l.id, vendor_id: at[0].vendor_id, price: min, is_alternate: at[0].is_alternate, ties: at.map((q) => q.vendor_id) };
  });
}

export interface Totals {
  total: number;
  linesCounted: number;
  linesTotal: number;
}

/** Annual value of one vendor's countable quotes (genuine make preferred when both exist). */
export function vendorTotal(vendorId: string, lines: CompareLine[], quotes: CompareQuote[], o: CompareOptions): Totals {
  let total = 0, n = 0;
  for (const l of lines) {
    const c = quotes.filter((q) => q.vendor_id === vendorId && q.rfx_line_id === l.id && countable(q, o));
    const q = c.find((x) => !x.is_alternate) ?? c[0];
    if (!q) continue;
    total += priceOf(q, o.basis)! * l.annual_qty;
    n++;
  }
  return { total: r2(total), linesCounted: n, linesTotal: lines.length };
}

export interface L1Summary extends Totals {
  /** Last PO value of the same lines, for savings */
  lastPoTotal: number;
  savings: number;
  savingsPct: number | null;
  /** lines that have a countable L1 and a last PO price */
  linesWithBaseline: number;
}

export function l1Summary(lines: CompareLine[], quotes: CompareQuote[], o: CompareOptions): L1Summary {
  const l1 = l1ByLine(lines, quotes, o);
  let total = 0, n = 0, last = 0, lastL1 = 0, nb = 0;
  for (const x of l1) {
    if (x.price == null) continue;
    const line = lines.find((l) => l.id === x.rfx_line_id)!;
    total += x.price * line.annual_qty;
    n++;
    if (line.last_po_price != null) {
      last += line.last_po_price * line.annual_qty;
      lastL1 += x.price * line.annual_qty;
      nb++;
    }
  }
  const savings = r2(last - lastL1);
  return { total: r2(total), linesCounted: n, linesTotal: lines.length, lastPoTotal: r2(last), savings, savingsPct: last > 0 ? r2((savings / last) * 100) : null, linesWithBaseline: nb };
}
