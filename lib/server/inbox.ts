import "server-only";
import type { PackOption } from "@/lib/normalize/units";
import { invitedVendorIds, onlyInvited } from "@/lib/server/invited";
import { db } from "./db";
import { estimateUsd } from "@/lib/llm/pricing";
import { tokensUsedToday, budgetDayStart, dailyBudget } from "@/lib/llm/client";

export interface InboxFile {
  id: string;
  file_name: string;
  mime: string | null;
  channel: string;
  version: number;
  received_at: string;
  status: string;
  from_cache: boolean | null;
  items: number;
  last_error: string | null;
}
export interface InboxVendor {
  id: string;
  short_code: string;
  name: string;
  city: string | null;
  files: InboxFile[];
  review: number;
  unmapped: number;
  mapped_lines: number;
}

export async function getRfxByCode(code: string) {
  const r = await db().from("rfx").select("id, code, title, status, plant, buyer_org").eq("code", code).maybeSingle();
  if (r.error) throw new Error(r.error.message);
  return r.data;
}

export async function loadInbox(rfxId: string): Promise<{ vendors: InboxVendor[]; spend: { usd: number; tokens: number; budget: number } }> {
  const [vendors, files, runs, items, usage] = await Promise.all([
    db().from("vendors").select("id, short_code, name, city").order("short_code"),
    db().from("vendor_files").select("id, vendor_id, file_name, mime, channel, version, received_at, status").eq("rfx_id", rfxId).order("received_at"),
    db().from("extraction_runs").select("vendor_file_id, from_cache, status, error, created_at").order("created_at", { ascending: false }),
    db().from("extracted_items").select("id, vendor_id, vendor_file_id, line_mappings(status, rfx_line_id)"),
    db().from("llm_usage").select("model, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens").gte("at", budgetDayStart().toISOString()),
  ]);
  const lastRun = new Map<string, { from_cache: boolean; error: string | null; status: string }>();
  const lastGood = new Map<string, { from_cache: boolean }>();
  for (const r of runs.data ?? []) {
    if (!lastRun.has(r.vendor_file_id)) lastRun.set(r.vendor_file_id, r);
    if (r.status === "extracted" && !lastGood.has(r.vendor_file_id)) lastGood.set(r.vendor_file_id, r);
  }
  type It = { id: string; vendor_id: string; vendor_file_id: string; line_mappings: { status: string; rfx_line_id: string }[] };
  const fileIds = new Set((files.data ?? []).map((f) => f.id));
  const its = ((items.data ?? []) as It[]).filter((i) => fileIds.has(i.vendor_file_id));

  const out = onlyInvited(vendors.data ?? [], await invitedVendorIds(rfxId)).map((v) => {
    const mine = its.filter((i) => i.vendor_id === v.id);
    return {
      ...v,
      files: (files.data ?? [])
        .filter((f) => f.vendor_id === v.id)
        .map((f) => {
          const run = lastRun.get(f.id);
          return {
            ...f,
            from_cache: f.status === "extracted" ? lastGood.get(f.id)?.from_cache ?? null : null,
            items: mine.filter((i) => i.vendor_file_id === f.id).length,
            // a failed live re-read keeps the earlier reading; its error still shows
            last_error: run && run.status !== "extracted" ? run.error : null,
          };
        }),
      review: mine.filter((i) => i.line_mappings.some((m) => m.status === "needs_review")).length,
      unmapped: mine.filter((i) => i.line_mappings.length === 0).length,
      mapped_lines: new Set(mine.flatMap((i) => i.line_mappings.filter((m) => m.status !== "rejected").map((m) => m.rfx_line_id))).size,
    };
  });
  return {
    vendors: out,
    spend: { usd: estimateUsd(usage.data ?? []), tokens: await tokensUsedToday(db()), budget: dailyBudget() },
  };
}

export interface ReviewItem {
  id: string;
  vendor_file_id: string;
  file_name: string;
  scope: string;
  group_text: string | null;
  raw_description: string;
  raw_item_code: string | null;
  raw_mpn: string | null;
  offered_brand: string | null;
  is_alternate: boolean;
  against_reference: string | null;
  bundle_components: string[];
  raw_price: number | null;
  printed_price_before_correction: number | null;
  raw_currency: string | null;
  raw_uom: string | null;
  raw_pack_size: string | null;
  raw_gst_text: string | null;
  condition: string | null;
  confidence: number;
  reason: string | null;
  source: { kind: string; sheet?: string | null; cell?: string | null; page?: number | null; paragraph_index?: number | null; line_index?: number | null; region_hint?: string | null; quote: string };
  mappings: { id: string; rfx_line_id: string; method: string; score: number; status: string; approved_alternate: boolean; reason: string | null; line_no: number; buyer_item_code: string; label: string }[];
}

export async function loadVendorReview(rfxId: string, shortCode: string) {
  const v = (await db().from("vendors").select("id, short_code, name, city").eq("short_code", shortCode).maybeSingle()).data;
  if (!v) return null;
  const files = (await db().from("vendor_files").select("id, file_name, mime, channel, received_at, version").eq("rfx_id", rfxId).eq("vendor_id", v.id).order("received_at")).data ?? [];
  const fileName = new Map(files.map((f) => [f.id, f.file_name]));
  const [items, terms, answers, lines, quotes, rfxR, aliases] = await Promise.all([
    db()
      .from("extracted_items")
      .select("*, line_mappings(id, rfx_line_id, method, score, status, approved_alternate, reason, rfx_lines(line_no, items(buyer_item_code, manufacturer, mpn, description)))")
      // only this RFQ's files: the same vendor may have replied to other RFQs
      .in("vendor_file_id", files.length ? files.map((f) => f.id) : ["00000000-0000-0000-0000-000000000000"])
      .order("created_at"),
    db().from("vendor_terms").select("id, vendor_file_id, term_type, value, condition, confidence, source").eq("vendor_id", v.id).eq("rfx_id", rfxId).order("term_type"),
    db().from("questionnaire_answers").select("answer_text, status, evidence_file, source, questionnaire_questions!inner(q_no, text, rfx_id)").eq("vendor_id", v.id).eq("questionnaire_questions.rfx_id", rfxId),
    db().from("rfx_lines").select("id, line_no, uom_requested, items(buyer_item_code, manufacturer, mpn, description, uom_base, pack_options, category)").eq("rfx_id", rfxId).order("line_no"),
    db().from("normalized_quotes").select("rfx_line_id, is_alternate, unit_price_inr_ex_gst, status, source_item_ids, flags:conversion->flags, rfx_lines!inner(rfx_id)").eq("vendor_id", v.id).eq("rfx_lines.rfx_id", rfxId),
    db().from("rfx").select("terms").eq("id", rfxId).single(),
    db().from("item_aliases").select("alias_code, alias_text, items(buyer_item_code)").eq("vendor_id", v.id),
  ]);
  type L = { buyer_item_code: string; manufacturer: string | null; mpn: string | null; description: string };
  const label = (it: L) => (it.mpn ? `${it.manufacturer ?? ""} ${it.mpn}`.trim() : `${it.manufacturer ? `${it.manufacturer} ` : ""}${it.description.split(",")[0]}`);
  const review: ReviewItem[] = (items.data ?? []).map((i) => ({
    ...i,
    file_name: fileName.get(i.vendor_file_id) ?? "",
    raw_price: i.raw_price == null ? null : Number(i.raw_price),
    printed_price_before_correction: i.printed_price_before_correction == null ? null : Number(i.printed_price_before_correction),
    confidence: Number(i.confidence),
    mappings: (i.line_mappings as { id: string; rfx_line_id: string; method: string; score: number; status: string; approved_alternate: boolean; reason: string | null; rfx_lines: { line_no: number; items: L } }[])
      .map((m) => ({ id: m.id, rfx_line_id: m.rfx_line_id, method: m.method, score: Number(m.score), status: m.status, approved_alternate: m.approved_alternate, reason: m.reason, line_no: m.rfx_lines.line_no, buyer_item_code: m.rfx_lines.items.buyer_item_code, label: label(m.rfx_lines.items) }))
      .sort((a, b) => a.line_no - b.line_no),
  }));
  return {
    vendor: v,
    items: review,
    terms: terms.data ?? [],
    answers: (answers.data ?? [])
      .map((a) => ({ ...a, q: a.questionnaire_questions as unknown as { q_no: number; text: string } }))
      .sort((a, b) => a.q.q_no - b.q.q_no),
    lines: (lines.data ?? []).map((l) => {
      const it = l.items as unknown as L & { uom_base: string; pack_options: PackOption[] | null; category: string };
      return { id: l.id, line_no: l.line_no, code: it.buyer_item_code, label: label(it), description: it.description, manufacturer: it.manufacturer, mpn: it.mpn, uom_requested: l.uom_requested as string, uom_base: it.uom_base, pack_options: it.pack_options ?? [], category: it.category };
    }),
    quotes: ((quotes.data ?? []) as { rfx_line_id: string; is_alternate: boolean; unit_price_inr_ex_gst: number | null; status: string; source_item_ids: string[] | null; flags: { type: string; detail: string }[] | null }[]).map((q) => ({
      rfx_line_id: q.rfx_line_id, is_alternate: q.is_alternate, unit_price_inr_ex_gst: q.unit_price_inr_ex_gst == null ? null : Number(q.unit_price_inr_ex_gst), status: q.status, source_item_ids: q.source_item_ids ?? [], flags: q.flags ?? [],
    })),
    files: files.map((f) => ({ id: f.id as string, file_name: f.file_name as string, mime: f.mime as string | null, channel: f.channel as string, received_at: f.received_at as string, version: f.version as number })),
    /** entries the buyer set aside as not on this RFx (kept on the RFx, like the invited vendors) */
    ignored: (((rfxR.data?.terms as { ignored_item_ids?: string[] } | null)?.ignored_item_ids) ?? []) as string[],
    /** this vendor's names already in the item master: entry text or code -> item code */
    inMaster: ((aliases.data ?? []) as unknown as { alias_code: string | null; alias_text: string | null; items: { buyer_item_code: string } | null }[]).filter((a) => a.items).map((a) => ({ code: a.alias_code, text: a.alias_text, item_code: a.items!.buyer_item_code })),
  };
}
