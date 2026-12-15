/**
 * Suggested vendors for an RFQ. Pure and deterministic; no LLM. Score out of 100:
 * - category coverage 40: share of the RFQ's line categories the vendor covers
 * - purchase history 30: spend on items in those categories over the last 4 quarters, recent quarters weighted more,
 *   relative to the vendor with the most
 * - past RFQ behaviour 20: replied to the RFQs it was invited to (12) and passed the quality gates when it replied (8)
 * - incumbent 10: share of the RFQ's lines it supplied on the last PO
 * Excluded, with the reason: inactive, blacklisted, or failed the gates on each of its last two RFQs.
 * Quote ranks on past RFQs are not used and never shown.
 */
import { r2 } from "@/lib/normalize/normalize";

export interface DirVendor {
  id: string;
  short_code: string;
  name: string;
  city: string | null;
  state: string | null;
  categories: string[];
  gstin: string | null;
  gstin_status: string | null;
  rating: number | null;
  active: boolean;
  blacklisted: boolean;
  status_note: string | null;
}

export interface PoRow {
  vendor_id: string | null;
  item_code: string;
  category: string;
  value: number; // unit price x qty, INR ex-GST
  po_date: string; // YYYY-MM-DD
}

/** One vendor on one earlier RFQ it was invited to. */
export interface RfqRecord {
  rfx_id: string;
  issued_on: string;
  vendor_id: string;
  replied: boolean;
  /** gates failed on that RFQ (only meaningful when replied) */
  gate_failed: boolean;
}

export interface SuggestLine {
  item_code: string;
  category: string;
}

export interface Suggestion {
  vendor_id: string;
  score: number;
  parts: { coverage: number; history: number; behaviour: number; incumbent: number };
  covers: string[];
  reasons: string[];
  excluded: string | null;
}

export const SUGGEST_TOP = 6;

const DAY = 86_400_000;
const days = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / DAY;
const lakh = (n: number) => (n >= 1e7 ? `INR ${(n / 1e7).toFixed(2)} Cr` : n >= 1e5 ? `INR ${(n / 1e5).toFixed(1)} L` : `INR ${Math.round(n).toLocaleString("en-IN")}`);

/** Quarter weight by age: within 3 months 1, then 0.75, 0.5, 0.25; older than a year 0. */
export function recencyWeight(poDate: string, today: string): number {
  const age = days(poDate, today);
  if (age < 0 || age > 365) return 0;
  return [1, 0.75, 0.5, 0.25][Math.min(3, Math.floor(age / 91.25))];
}

/** Why a vendor cannot be invited, or null. */
export function exclusion(v: DirVendor, rfqs: RfqRecord[]): string | null {
  if (v.blacklisted) return v.status_note ?? "Blacklisted";
  if (!v.active) return v.status_note ?? "Inactive";
  const lastTwo = rfqs.filter((r) => r.vendor_id === v.id && r.replied).sort((a, b) => b.issued_on.localeCompare(a.issued_on)).slice(0, 2);
  if (lastTwo.length === 2 && lastTwo.every((r) => r.gate_failed)) return "Failed the quality gates on its last two RFQs";
  return null;
}

export function suggestVendors(lines: SuggestLine[], vendors: DirVendor[], history: { pos: PoRow[]; rfqs: RfqRecord[] }, today: string): Suggestion[] {
  const cats = [...new Set(lines.map((l) => l.category))];
  const lineCodes = new Set(lines.map((l) => l.item_code));
  // weighted spend on this RFQ's categories in the last 4 quarters
  const weighted = new Map<string, number>();
  const spend12 = new Map<string, number>();
  for (const p of history.pos) {
    if (!p.vendor_id || !cats.includes(p.category)) continue;
    const w = recencyWeight(p.po_date, today);
    if (!w) continue;
    weighted.set(p.vendor_id, (weighted.get(p.vendor_id) ?? 0) + p.value * w);
    spend12.set(p.vendor_id, (spend12.get(p.vendor_id) ?? 0) + p.value);
  }
  const maxW = Math.max(0, ...weighted.values());
  // last PO supplier per RFQ line
  const lastPo = new Map<string, PoRow>();
  for (const p of history.pos) if (lineCodes.has(p.item_code) && (!lastPo.has(p.item_code) || p.po_date > lastPo.get(p.item_code)!.po_date)) lastPo.set(p.item_code, p);

  const out = vendors.map((v) => {
    const covers = cats.filter((c) => v.categories.includes(c));
    const coverage = cats.length ? (covers.length / cats.length) * 40 : 0;
    const hist = maxW > 0 ? ((weighted.get(v.id) ?? 0) / maxW) * 30 : 0;
    const mine = history.rfqs.filter((r) => r.vendor_id === v.id);
    const replied = mine.filter((r) => r.replied);
    const passed = replied.filter((r) => !r.gate_failed);
    const behaviour = mine.length ? (replied.length / mine.length) * 12 + (replied.length ? (passed.length / replied.length) * 8 : 0) : 0;
    const lastLines = lines.filter((l) => lastPo.get(l.item_code)?.vendor_id === v.id).length;
    const incumbent = lines.length ? (lastLines / lines.length) * 10 : 0;

    const chips: { pts: number; text: string }[] = [];
    if (covers.length) chips.push({ pts: coverage, text: `Covers ${covers.length === cats.length ? "all" : `${covers.length} of`} ${cats.length} categor${cats.length === 1 ? "y" : "ies"}` });
    if (spend12.get(v.id)) chips.push({ pts: hist, text: `${lakh(spend12.get(v.id)!)} bought in 12 months` });
    if (mine.length) chips.push({ pts: behaviour, text: `Replied to ${replied.length} of ${mine.length} RFQ${mine.length === 1 ? "" : "s"}${replied.length && passed.length === replied.length ? ", gates passed" : ""}` });
    if (lastLines) chips.push({ pts: incumbent, text: `Last supplier on ${lastLines} line${lastLines === 1 ? "" : "s"}` });

    return {
      vendor_id: v.id,
      score: r2(coverage + hist + behaviour + incumbent),
      parts: { coverage: r2(coverage), history: r2(hist), behaviour: r2(behaviour), incumbent: r2(incumbent) },
      covers,
      reasons: chips.sort((a, b) => b.pts - a.pts).slice(0, 3).map((c) => c.text),
      excluded: exclusion(v, history.rfqs),
    };
  });
  const code = new Map(vendors.map((v) => [v.id, v.short_code]));
  return out.sort((a, b) => Number(!!a.excluded) - Number(!!b.excluded) || b.score - a.score || code.get(a.vendor_id)!.localeCompare(code.get(b.vendor_id)!, undefined, { numeric: true }));
}

/** The vendors to pre-select: the top eligible ones that cover at least one category. */
export function topSuggested(s: Suggestion[], n = SUGGEST_TOP): string[] {
  return s.filter((x) => !x.excluded && x.covers.length).slice(0, n).map((x) => x.vendor_id);
}

/** Categories that fewer than two selected vendors cover: "Only 1 vendor covers Lubricants". */
export function thinCategories(lineCategories: string[], selected: Pick<DirVendor, "categories">[]): string[] {
  return [...new Set(lineCategories)].flatMap((c) => {
    const n = selected.filter((v) => v.categories.includes(c)).length;
    return n >= 2 ? [] : [n === 0 ? `No selected vendor covers ${c}` : `Only 1 vendor covers ${c}`];
  });
}

/** Directory columns for one vendor: last order, spend in the last 12 months (all categories), past RFQ replies. */
export function vendorStats(vendorId: string, pos: PoRow[], rfqs: RfqRecord[], today: string) {
  const mine = pos.filter((p) => p.vendor_id === vendorId);
  const last = mine.map((p) => p.po_date).sort().at(-1) ?? null;
  const spend = mine.filter((p) => recencyWeight(p.po_date, today) > 0).reduce((t, p) => t + p.value, 0);
  const r = rfqs.filter((x) => x.vendor_id === vendorId);
  return { last_order: last, spend_12m: r2(spend), rfqs_invited: r.length, rfqs_replied: r.filter((x) => x.replied).length };
}
