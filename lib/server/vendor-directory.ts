import "server-only";
/**
 * The vendor directory for RFx Studio: every vendor with its PO history and its record on earlier RFQs, searched and
 * scored on the server so the browser only receives one page of results.
 */
import { db } from "./db";
import { invitedFrom } from "@/lib/rfx/invited";
import { suggestVendors, topSuggested, vendorStats, type DirVendor, type PoRow, type RfqRecord, type Suggestion } from "@/lib/studio/suggest";
import { todayIST } from "@/lib/studio/studio";

export interface VendorRow extends DirVendor {
  last_order: string | null;
  spend_12m: number;
  rfqs_invited: number;
  rfqs_replied: number;
  suggestion: Pick<Suggestion, "score" | "reasons" | "excluded" | "covers">;
  suggested: boolean;
}

export interface DirectoryQuery {
  q?: string;
  categories?: string[];
  suggestedOnly?: boolean;
  page?: number;
  /** item codes on the RFQ being built; suggestions follow their categories */
  lineCodes: string[];
}

export const PAGE_SIZE = 20;

export async function loadDirectory() {
  const [vR, pR, rR, fR, aR] = await Promise.all([
    db().from("vendors").select("id, short_code, name, city, state, categories, gstin, gstin_status, rating, active, blacklisted, status_note").order("short_code"),
    db().from("baseline_prices").select("vendor_id, unit_price_inr, qty, po_date, items(buyer_item_code, category)"),
    db().from("rfx").select("id, terms, created_at, status").neq("status", "draft"),
    db().from("vendor_files").select("rfx_id, vendor_id"),
    db().from("questionnaire_answers").select("vendor_id, gate_result, questionnaire_questions!inner(rfx_id)").eq("gate_result", "fail"),
  ]);
  for (const r of [vR, pR, rR, fR, aR]) if (r.error) throw new Error(r.error.message);
  const vendors = ((vR.data ?? []) as DirVendor[]).map((v) => ({ ...v, categories: v.categories ?? [], rating: v.rating == null ? null : Number(v.rating) }));
  type P = { vendor_id: string | null; unit_price_inr: number; qty: number | null; po_date: string; items: { buyer_item_code: string; category: string } };
  const pos: PoRow[] = ((pR.data ?? []) as unknown as P[]).map((p) => ({ vendor_id: p.vendor_id, item_code: p.items.buyer_item_code, category: p.items.category, value: Number(p.unit_price_inr) * Number(p.qty ?? 0), po_date: p.po_date }));
  const replied = new Set((fR.data ?? []).map((f) => `${f.rfx_id}|${f.vendor_id}`));
  type A = { vendor_id: string; questionnaire_questions: { rfx_id: string } };
  const failed = new Set(((aR.data ?? []) as unknown as A[]).map((a) => `${a.questionnaire_questions.rfx_id}|${a.vendor_id}`));
  const rfqs: RfqRecord[] = (rR.data ?? []).flatMap((r) => {
    const inv = invitedFrom(r.terms);
    const issued = ((r.terms as { issued_on?: string } | null)?.issued_on ?? String(r.created_at).slice(0, 10)) as string;
    return vendors.filter((v) => (inv ? inv.has(v.id) : true)).map((v) => ({ rfx_id: r.id, issued_on: issued, vendor_id: v.id, replied: replied.has(`${r.id}|${v.id}`), gate_failed: failed.has(`${r.id}|${v.id}`) }));
  });
  return { vendors, pos, rfqs };
}

/** Item categories for the RFQ's lines, from the item master. */
async function lineCategories(codes: string[]) {
  if (!codes.length) return [];
  const r = await db().from("items").select("buyer_item_code, category").in("buyer_item_code", codes);
  return (r.data ?? []).map((i) => ({ item_code: i.buyer_item_code as string, category: i.category as string }));
}

/** Scores every vendor for the RFQ, then filters and pages. */
export async function searchDirectory(query: DirectoryQuery) {
  const today = todayIST();
  const [{ vendors, pos, rfqs }, lines] = await Promise.all([loadDirectory(), lineCategories(query.lineCodes)]);
  const suggestions = suggestVendors(lines, vendors, { pos, rfqs }, today);
  const top = new Set(topSuggested(suggestions));
  const byId = new Map(vendors.map((v) => [v.id, v]));
  const rows: VendorRow[] = suggestions.map((s) => {
    const v = byId.get(s.vendor_id)!;
    return { ...v, ...vendorStats(v.id, pos, rfqs, today), suggestion: { score: s.score, reasons: s.reasons, excluded: s.excluded, covers: s.covers }, suggested: top.has(v.id) };
  });
  const q = (query.q ?? "").trim().toLowerCase();
  const cats = query.categories ?? [];
  const hits = rows.filter(
    (r) =>
      (!q || [r.name, r.short_code, r.city, r.state, r.gstin, ...r.categories].some((x) => x?.toLowerCase().includes(q))) &&
      (!cats.length || r.categories.some((c) => cats.includes(c))) &&
      (!query.suggestedOnly || r.suggested),
  );
  const page = Math.max(1, Math.min(Math.ceil(hits.length / PAGE_SIZE) || 1, query.page ?? 1));
  return {
    rows: hits.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    total: hits.length,
    page,
    pages: Math.ceil(hits.length / PAGE_SIZE) || 1,
    top: rows.filter((r) => r.suggested),
    lineCategories: [...new Set(lines.map((l) => l.category))],
    allCategories: [...new Set(vendors.flatMap((v) => v.categories))].sort(),
  };
}
