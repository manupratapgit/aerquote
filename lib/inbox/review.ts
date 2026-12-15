/**
 * Quote Inbox, one vendor: how the mapping review is grouped and explained. Pure; no database, no LLM.
 *  - Needs review: an open suggestion, a hard-to-read entry, a unit or make that differs from the RFx line, or an
 *    alternate. Once the buyer confirms, the entry is reviewed and moves to Matched.
 *  - Matched automatically: everything else that maps to a line.
 *  - Not on my RFx: entries with no live mapping.
 * "Confirm all exact matches" confirms only automatic exact matches in the Matched group, never a row that needs review.
 */
import { dice, normMpn, sameMake, tokens } from "@/lib/mapping/match";
import { parseRfxUom, parseUnit, resolveUnit, type PackOption } from "@/lib/normalize/units";

export const HARD_TO_READ = 0.8;

export interface RLine {
  id: string;
  line_no: number;
  code: string;
  label: string;
  description: string;
  manufacturer: string | null;
  mpn: string | null;
  uom_requested: string;
  uom_base: string;
  pack_options: PackOption[];
}

export interface RMapping {
  id: string;
  rfx_line_id: string;
  method: string;
  score: number;
  status: string;
  approved_alternate: boolean;
  reason: string | null;
}

export interface RItem {
  id: string;
  vendor_file_id: string;
  scope: string;
  raw_description: string;
  raw_item_code: string | null;
  raw_mpn: string | null;
  offered_brand: string | null;
  is_alternate: boolean;
  bundle_components: string[];
  raw_price: number | null;
  raw_currency: string | null;
  raw_uom: string | null;
  raw_pack_size: string | null;
  raw_gst_text: string | null;
  raw_lead_time?: string | null;
  confidence: number;
  source: { quote?: string | null };
  mappings: RMapping[];
}

/** A normalized quote: what the price becomes on the RFx unit, and which entries it was built from. */
export interface RQuote {
  rfx_line_id: string;
  is_alternate: boolean;
  unit_price_inr_ex_gst: number | null;
  status: string;
  source_item_ids: string[];
  flags: { type: string; detail: string }[];
}

export const live = (i: Pick<RItem, "mappings">) => i.mappings.filter((m) => m.status !== "rejected");
const isGroup = (i: Pick<RItem, "scope" | "bundle_components">) => i.scope === "group" || i.bundle_components.length > 1;

/** Exact: a buyer code, a saved alias or a full part-number match. Description and AI matches never are. */
export const isExact = (m: Pick<RMapping, "method" | "score">) => ["buyer_code", "alias", "mpn"].includes(m.method) && m.score >= 1;

/** Why the entry maps to this line, in words. No percentage next to an exact match. */
export function matchReason(m: Pick<RMapping, "method" | "score"> | null | undefined): string {
  if (!m) return "No match";
  switch (m.method) {
    case "buyer_code":
      return "Exact code";
    case "mpn":
      return "Part number";
    case "alias":
      return "Remembered for this vendor";
    case "fuzzy":
      return m.score >= 1 ? "Description (same wording)" : `Description (${Math.round(m.score * 100)}% similar)`;
    case "llm":
      return "AI suggestion";
    case "buyer":
      return "Picked by you";
    default:
      return m.method;
  }
}

/** The line an entry is compared with: a confirmed one first, then the best-scored suggestion. */
export function primaryMapping(i: Pick<RItem, "mappings">): RMapping | null {
  const l = live(i);
  return [...l].sort((a, b) => Number(b.status === "confirmed") - Number(a.status === "confirmed") || b.score - a.score)[0] ?? null;
}

export type FieldState = "same" | "differs" | "approved" | "unstated";
export interface CompareField {
  field: "Part no." | "Make" | "Unit";
  vendor: string | null;
  rfx: string | null;
  state: FieldState;
  /** what follows from a difference, e.g. "will convert to INR 74.20 per piece" */
  note: string | null;
}

const money = (n: number) => n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** The normalized quote built from this entry for this line, if any. */
export function quoteFor(i: Pick<RItem, "id" | "is_alternate">, lineId: string, quotes: RQuote[]): RQuote | null {
  return quotes.find((q) => q.rfx_line_id === lineId && q.source_item_ids.includes(i.id)) ?? quotes.find((q) => q.rfx_line_id === lineId && q.is_alternate === i.is_alternate && !q.source_item_ids.length) ?? null;
}

/** Same unit when both read to the same base and quantity: "Nos" and "piece" are the same; "box of 100" is not. */
export function sameUnit(i: Pick<RItem, "raw_uom" | "raw_pack_size">, line: Pick<RLine, "uom_requested" | "uom_base" | "pack_options">): boolean | null {
  if (!i.raw_uom?.trim() && !i.raw_pack_size?.trim()) return null;
  const v = resolveUnit(parseUnit(i.raw_uom, i.raw_pack_size), line.pack_options);
  const r = parseRfxUom(line.uom_requested, line.uom_base, line.pack_options);
  return v.base === r.base && v.qty === r.qty;
}

/** Field-by-field compare of what the vendor wrote with the RFx line: part number, make, unit. */
export function compareFields(i: RItem, line: RLine, m: Pick<RMapping, "approved_alternate"> | null, quotes: RQuote[]): CompareField[] {
  const out: CompareField[] = [];
  // part number
  const vp = i.raw_mpn?.trim() || null;
  if (!vp || !line.mpn) out.push({ field: "Part no.", vendor: vp, rfx: line.mpn, state: "unstated", note: null });
  else {
    const a = normMpn(vp), b = normMpn(line.mpn);
    const same = a === b || (a.length >= 5 && b.length >= 5 && (a.includes(b) || b.includes(a)));
    out.push({
      field: "Part no.", vendor: vp, rfx: line.mpn,
      state: same ? "same" : m?.approved_alternate ? "approved" : "differs",
      note: same ? null : m?.approved_alternate ? "approved alternate" : i.is_alternate ? "alternate part, not on the approved list" : "different part number; check it is the same item",
    });
  }
  // make
  const vm = i.offered_brand?.trim() || null;
  if (!vm || !line.manufacturer || /^any\b/i.test(vm)) out.push({ field: "Make", vendor: vm, rfx: line.manufacturer, state: "unstated", note: null });
  else {
    const same = sameMake(vm, line.manufacturer);
    out.push({ field: "Make", vendor: vm, rfx: line.manufacturer, state: same ? "same" : m?.approved_alternate ? "approved" : "differs", note: same ? null : m?.approved_alternate ? "approved alternate" : "not an approved alternate" });
  }
  // unit, with what the price becomes
  const su = sameUnit(i, line);
  const unitText = [i.raw_uom, i.raw_pack_size && !(i.raw_uom ?? "").includes(i.raw_pack_size) ? `(${i.raw_pack_size})` : ""].filter(Boolean).join(" ") || null;
  if (su === true) out.push({ field: "Unit", vendor: unitText, rfx: line.uom_requested, state: "same", note: null });
  else {
    const q = quoteFor(i, line.id, quotes);
    const note =
      q?.unit_price_inr_ex_gst != null
        ? `will convert to INR ${money(q.unit_price_inr_ex_gst)} per ${line.uom_requested}`
        : q?.flags.find((f) => /unit|pack/.test(f.type))?.detail ?? (su === null ? `unit not stated; read as per ${line.uom_requested}` : "cannot be converted yet");
    out.push({ field: "Unit", vendor: unitText, rfx: line.uom_requested, state: su === null ? "unstated" : "differs", note });
  }
  return out;
}

/** Why an entry needs the buyer, in words. Empty: nothing to review. A confirmed entry has been reviewed. */
export function reviewReasons(i: RItem, lineById: Map<string, RLine>, quotes: RQuote[]): string[] {
  const l = live(i);
  if (!l.length || l.every((m) => m.status === "confirmed")) return [];
  const r: string[] = [];
  if (l.some((m) => m.status === "needs_review")) r.push("Needs your decision");
  if (i.confidence < HARD_TO_READ) r.push("Hard to read");
  if (i.is_alternate) r.push("Alternate offered");
  const p = primaryMapping(i);
  const line = p ? lineById.get(p.rfx_line_id) : undefined;
  if (line && !isGroup(i)) {
    const f = compareFields(i, line, p, quotes);
    if (f.find((x) => x.field === "Unit")?.state === "differs") r.push("Unit differs");
    if (f.find((x) => x.field === "Make")?.state === "differs") r.push("Make differs");
  }
  return r;
}

export interface Groups {
  review: { item: RItem; reasons: string[] }[];
  matched: RItem[];
  notOnRfx: RItem[];
}

export function groupItems(items: RItem[], lines: RLine[], quotes: RQuote[]): Groups {
  const byId = new Map(lines.map((l) => [l.id, l]));
  const g: Groups = { review: [], matched: [], notOnRfx: [] };
  for (const i of items) {
    if (!live(i).length) g.notOnRfx.push(i);
    else {
      const reasons = reviewReasons(i, byId, quotes);
      if (reasons.length) g.review.push({ item: i, reasons });
      else g.matched.push(i);
    }
  }
  const lineNo = (i: RItem) => byId.get(primaryMapping(i)?.rfx_line_id ?? "")?.line_no ?? 9999;
  g.matched.sort((a, b) => lineNo(a) - lineNo(b));
  return g;
}

/** Mapping ids "Confirm all exact matches" may confirm: automatic exact matches of Matched rows only. */
export function exactMatchIds(g: Groups): string[] {
  const reviewIds = new Set(g.review.map((r) => r.item.id));
  return g.matched.filter((i) => !reviewIds.has(i.id)).flatMap((i) => live(i).filter((m) => m.status === "auto" && isExact(m)).map((m) => m.id));
}

/** Show the vendor's own words only when they say more than the fields read from them. */
export function quoteDiffers(i: Pick<RItem, "source" | "raw_description" | "raw_item_code" | "raw_mpn" | "offered_brand" | "raw_price" | "raw_currency" | "raw_uom" | "raw_pack_size" | "raw_gst_text" | "raw_lead_time">): boolean {
  const q = i.source.quote?.trim();
  if (!q) return false;
  const known = tokens([i.raw_description, i.raw_item_code, i.raw_mpn, i.offered_brand, i.raw_currency, i.raw_uom, i.raw_pack_size, i.raw_gst_text, i.raw_lead_time, i.raw_price != null ? String(i.raw_price) : ""].filter(Boolean).join(" "));
  const priceish = (t: string) => /^[\d.,]+$/.test(t) || /^(rs|inr|usd|aed|per|each|qty|unit|rate|price|days?|weeks?)$/.test(t);
  return [...tokens(q)].some((t) => !known.has(t) && !priceish(t) && !(i.raw_price != null && Number(t.replace(/,/g, "")) === i.raw_price));
}

/** For "Pick another line": the entry's own other suggestions first, then the closest lines by description. */
export function suggestLines(i: RItem, lines: RLine[], n = 3): RLine[] {
  const current = primaryMapping(i)?.rfx_line_id;
  const byId = new Map(lines.map((l) => [l.id, l]));
  const own = [...i.mappings].filter((m) => m.rfx_line_id !== current).sort((a, b) => b.score - a.score).map((m) => byId.get(m.rfx_line_id)).filter((l): l is RLine => !!l);
  const q = tokens([i.offered_brand, i.raw_mpn, i.raw_description].filter(Boolean).join(" "));
  const scored = lines
    .filter((l) => l.id !== current && !own.includes(l))
    .map((l) => ({ l, s: dice(q, tokens([l.manufacturer, l.mpn, l.description].filter(Boolean).join(" "))) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s || a.l.line_no - b.l.line_no)
    .map((x) => x.l);
  return [...new Set([...own, ...scored])].slice(0, n);
}

/** Terms stated once for the whole file (GST basis, validity, freight...), and a GST note every line repeats. */
export function fileGst(items: Pick<RItem, "vendor_file_id" | "raw_gst_text">[], fileId: string): string | null {
  const texts = items.filter((i) => i.vendor_file_id === fileId).map((i) => i.raw_gst_text?.trim() ?? "");
  const set = new Set(texts);
  return set.size === 1 && texts[0] ? texts[0] : null;
}

/** Next free item code in a category: its most used prefix, one above the highest number ("NAC-BRG-0121"). */
export function nextItemCode(codes: string[], fallbackPrefix = "NAC-NEW"): string {
  const parsed = codes.map((c) => c.match(/^(.*?)(\d+)$/)).filter((m): m is RegExpMatchArray => !!m);
  if (!parsed.length) return `${fallbackPrefix}-0001`;
  const count = new Map<string, number>();
  for (const m of parsed) count.set(m[1], (count.get(m[1]) ?? 0) + 1);
  const prefix = [...count.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0];
  const same = parsed.filter((m) => m[1] === prefix);
  const width = Math.max(...same.map((m) => m[2].length));
  const all = new Set(codes);
  let n = Math.max(...same.map((m) => Number(m[2]))) + 1;
  while (all.has(`${prefix}${String(n).padStart(width, "0")}`)) n++;
  return `${prefix}${String(n).padStart(width, "0")}`;
}
