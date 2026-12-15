/**
 * Rebuild the derived layer for one RFx: normalized_quotes, questionnaire gate results and exceptions.
 * All math lives in lib/normalize and lib/exceptions (pure); this file only loads and writes. No LLM calls.
 * Buyer decisions (exception status and resolution) survive every recompute.
 */
import { invitedFrom, onlyInvited } from "@/lib/rfx/invited";
import type { SupabaseClient } from "@supabase/supabase-js";
import { analyzeTerms, type TermInput, type VendorTermFacts } from "@/lib/normalize/terms";
import {
  normalizeVendor, type BuyerResolution, type ItemInput, type LineInput, type NormalizedQuote, type NormalizeParams, type VendorInput,
} from "@/lib/normalize/normalize";
import { evaluateGates, type AnswerInput, type GateSummary, type QuestionInput } from "@/lib/exceptions/gates";
import { buildExceptions, exceptionKey, type ExceptionDraft } from "@/lib/exceptions/rules";

export interface LandedEstimates {
  duty_pct: number;
  freight_pct: number;
}
export const DEFAULT_LANDED: LandedEstimates = { duty_pct: 8.25, freight_pct: 2 };

export function fxParams() {
  return { fxUsdInr: Number(process.env.FX_USD_INR ?? 84.5), fxDate: process.env.FX_RATE_DATE ?? "2026-12-14" };
}

/** A file that answers the buyer: a pasted or uploaded reply to a clarification, or anything sent through AerSell. */
export function isReplyFile(f: { reply_to_draft?: string | null; channel?: string | null }): boolean {
  return !!f.reply_to_draft || f.channel === "aersell";
}

type FileStamp = { received_at: string; reply_to_draft: string | null; channel: string | null };

/**
 * Latest version wins per field. When a reply states a term (lead time, freight, duty...), the same kind of term from
 * that vendor's earlier files no longer counts. The earlier rows stay in the database as history. Without a reply,
 * different values across files remain a conflict for the buyer, never silently picked.
 */
export function supersedeTerms<T extends { vendor_id: string; term_type: string; vendor_files: FileStamp | null }>(terms: T[]): T[] {
  const latestReply = new Map<string, string>(); // vendor|term_type -> received_at of the newest reply stating it
  for (const t of terms) {
    if (!t.vendor_files || !isReplyFile(t.vendor_files)) continue;
    const k = `${t.vendor_id}|${t.term_type}`;
    if (!latestReply.has(k) || latestReply.get(k)! < t.vendor_files.received_at) latestReply.set(k, t.vendor_files.received_at);
  }
  return terms.filter((t) => {
    const cut = latestReply.get(`${t.vendor_id}|${t.term_type}`);
    return !cut || (t.vendor_files?.received_at ?? "") >= cut;
  });
}

// Supabase infers joined rows as arrays; callers state the real shape.
async function must<T>(p: PromiseLike<{ data: unknown; error: { message: string } | null }>, what: string): Promise<T> {
  const r = await p;
  if (r.error) throw new Error(`${what}: ${r.error.message}`);
  return r.data as T;
}

export interface RfxState {
  rfxId: string;
  lines: LineInput[];
  vendors: VendorInput[];
  quotes: NormalizedQuote[];
  facts: Record<string, VendorTermFacts>;
  gates: Record<string, GateSummary>;
  drafts: ExceptionDraft[];
  params: NormalizeParams;
}

/** Load inputs and compute everything in memory. Used by recompute and by the eval script. */
/** overrides: what-if parameters (FX, duty, freight) for sensitivity runs; never persisted. */
export async function computeRfx(db: SupabaseClient, rfxId: string, overrides: Partial<NormalizeParams> = {}): Promise<RfxState> {
  type Rx = { terms: Record<string, unknown> | null };
  const rfx = await must<Rx>(db.from("rfx").select("terms").eq("id", rfxId).single(), "rfx");
  const est = { ...DEFAULT_LANDED, ...((rfx.terms?.landed_estimates as Partial<LandedEstimates>) ?? {}) };
  const params: NormalizeParams = { ...fxParams(), dutyPct: est.duty_pct, freightPct: est.freight_pct, ...overrides };

  type LineRow = { id: string; line_no: number; uom_requested: string; annual_qty: number; items: { id: string; buyer_item_code: string; category: string; manufacturer: string | null; mpn: string | null; uom_base: string; pack_options: LineInput["pack_options"]; gst_rate: number | null } };
  const lineRows = await must<LineRow[]>(
    db.from("rfx_lines").select("id, line_no, uom_requested, annual_qty, items(id, buyer_item_code, category, manufacturer, mpn, uom_base, pack_options, gst_rate)").eq("rfx_id", rfxId).order("line_no"),
    "rfx_lines",
  );
  const itemIds = lineRows.map((l) => l.items.id);
  const baseline = await must<{ item_id: string; vendor_name: string; unit_price_inr: number; po_date: string; po_number: string | null }[]>(
    db.from("baseline_prices").select("item_id, vendor_name, unit_price_inr, po_date, po_number").in("item_id", itemIds).order("po_date", { ascending: false }),
    "baseline_prices",
  );
  const lastPo = new Map<string, (typeof baseline)[number]>();
  for (const b of baseline) if (!lastPo.has(b.item_id)) lastPo.set(b.item_id, b);

  const lines: LineInput[] = lineRows.map((l) => {
    const lp = lastPo.get(l.items.id);
    return {
      id: l.id, line_no: l.line_no, code: l.items.buyer_item_code, category: l.items.category, manufacturer: l.items.manufacturer, mpn: l.items.mpn,
      uom_requested: l.uom_requested, uom_base: l.items.uom_base, pack_options: l.items.pack_options ?? [],
      gst_rate: l.items.gst_rate == null ? null : Number(l.items.gst_rate), annual_qty: Number(l.annual_qty),
      last_po: lp ? { unit_price_inr: Number(lp.unit_price_inr), vendor_name: lp.vendor_name, po_date: lp.po_date, po_number: lp.po_number } : null,
    };
  });

  // only the vendors this RFQ was sent to (every vendor when it has no list)
  const rfxTerms = (await db.from("rfx").select("terms").eq("id", rfxId).single()).data?.terms;
  const vendors = onlyInvited(await must<VendorInput[]>(db.from("vendors").select("id, short_code, name").order("short_code"), "vendors"), invitedFrom(rfxTerms));
  type ItemRow = Omit<ItemInput, "received_at" | "mappings"> & { vendor_files: { received_at: string; rfx_id: string; reply_to_draft: string | null; channel: string | null }; line_mappings: ItemInput["mappings"] };
  const itemRows = await must<ItemRow[]>(
    db.from("extracted_items")
      .select("id, vendor_id, scope, group_text, raw_price, raw_currency, raw_uom, raw_pack_size, raw_gst_text, raw_lead_time, offered_brand, is_alternate, confidence, reason, bundle_components, printed_price_before_correction, condition, vendor_files!inner(received_at, rfx_id, reply_to_draft, channel), line_mappings(rfx_line_id, status, approved_alternate)")
      .eq("vendor_files.rfx_id", rfxId),
    "extracted_items",
  );
  const items: ItemInput[] = itemRows.map(({ vendor_files, line_mappings, ...r }) => ({
    ...r,
    raw_price: r.raw_price == null ? null : Number(r.raw_price),
    confidence: r.confidence == null ? null : Number(r.confidence),
    printed_price_before_correction: r.printed_price_before_correction == null ? null : Number(r.printed_price_before_correction),
    bundle_components: r.bundle_components ?? [],
    received_at: vendor_files.received_at,
    is_reply: isReplyFile(vendor_files),
    mappings: line_mappings ?? [],
  }));

  const terms: TermInput[] = supersedeTerms(
    await must<(TermInput & { vendor_files: FileStamp | null })[]>(
      db.from("vendor_terms").select("vendor_id, term_type, value, condition, vendor_files(received_at, reply_to_draft, channel)").eq("rfx_id", rfxId),
      "vendor_terms",
    ),
  );
  const questions = await must<QuestionInput[]>(db.from("questionnaire_questions").select("id, q_no, text, is_gate, gate_rule, applies_to_category").eq("rfx_id", rfxId), "questions");
  const answers = await must<(AnswerInput & { vendor_id: string })[]>(
    db.from("questionnaire_answers").select("vendor_id, question_id, answer_text, answer_value, evidence_file, status, source").in("question_id", questions.map((q) => q.id)),
    "answers",
  );
  const decided = await must<{ vendor_id: string; rfx_line_id: string | null; type: string; status: string; resolution: { unit_price_inr?: number; reason?: string; is_alternate?: boolean } | null }[]>(
    db.from("exceptions").select("vendor_id, rfx_line_id, type, status, resolution").eq("rfx_id", rfxId).in("status", ["accepted", "edited"]),
    "exceptions",
  );
  const resolutions: BuyerResolution[] = decided
    .filter((d) => d.rfx_line_id)
    .map((d) => ({
      vendor_id: d.vendor_id, rfx_line_id: d.rfx_line_id!, is_alternate: !!d.resolution?.is_alternate,
      action: d.status === "edited" ? "edit" : "accept", unit_price_inr: d.resolution?.unit_price_inr, exception_type: d.type, reason: d.resolution?.reason ?? null,
    }));

  const facts: Record<string, VendorTermFacts> = {};
  const gates: Record<string, GateSummary> = {};
  const quotes: NormalizedQuote[] = [];
  const conflictingAnswers: Record<string, number[]> = {};
  const qNo = new Map(questions.map((q) => [q.id, q.q_no]));
  const catOf = new Map(lines.map((l) => [l.id, l.category]));

  for (const v of vendors) {
    const vItems = items.filter((i) => i.vendor_id === v.id);
    const vFiles = vItems.length > 0;
    const vTerms = terms.filter((t) => t.vendor_id === v.id);
    facts[v.id] = analyzeTerms(vTerms);
    if (!vFiles && vTerms.length === 0) continue; // no reply yet
    const vq = normalizeVendor(v, lines, vItems, facts[v.id], resolutions, params);
    quotes.push(...vq);
    const quoted = vq.filter((q) => q.status !== "missing");
    gates[v.id] = evaluateGates(questions, answers.filter((a) => a.vendor_id === v.id), {
      // nothing priced yet: the RFQ's categories, as AerSell asks them (hidden questions are n/a, never a fail)
      categoriesQuoted: [...new Set((quoted.length ? quoted.map((q) => q.rfx_line_id) : lines.map((l) => l.id)).map((id) => catOf.get(id)!))],
      offersAlternates: vq.some((q) => q.is_alternate),
    });
    conflictingAnswers[v.id] = answers.filter((a) => a.vendor_id === v.id && a.status === "conflicting").map((a) => qNo.get(a.question_id)!).sort((a, b) => a - b);
  }

  const drafts = buildExceptions({ lines, vendors, quotes, facts, gates, conflictingAnswers });
  return { rfxId, lines, vendors, quotes, facts, gates, drafts, params };
}

export interface RecomputeSummary {
  quotes: number;
  exceptions: { inserted: number; updated: number; removed: number; total: number };
}

/** Compute and persist. Idempotent: the same inputs and buyer decisions always give the same rows. */
export interface RecomputeOptions {
  /** Set when this recompute follows a vendor's reply: what the reply cleared is resolved, with an audit entry. */
  reply?: { vendorId: string; version?: number; label?: string };
}

export async function recomputeRfx(db: SupabaseClient, rfxId: string, opts: RecomputeOptions = {}): Promise<RecomputeSummary> {
  const s = await computeRfx(db, rfxId);
  const lineIds = s.lines.map((l) => l.id);

  await must(db.from("normalized_quotes").delete().in("rfx_line_id", lineIds), "clear normalized_quotes");
  if (s.quotes.length) {
    await must(
      db.from("normalized_quotes").insert(
        s.quotes.map((q) => ({
          rfx_line_id: q.rfx_line_id, vendor_id: q.vendor_id, is_alternate: q.is_alternate, unit_price_inr_ex_gst: q.unit_price_inr_ex_gst,
          landed_unit_price_inr: q.landed_unit_price_inr, line_total_inr: q.line_total_inr, status: q.status, lead_time_days: q.lead_time_days,
          source_item_ids: q.source_item_ids,
          conversion: { ...q.conversion, offered_brand: q.offered_brand, confidence: q.confidence, flags: q.flags },
        })),
      ),
      "insert normalized_quotes",
    );
  }

  // Gate result per answer row. Rows for unanswered questions may not exist; the summary covers those.
  await Promise.all(
    Object.entries(s.gates).flatMap(([vendorId, g]) =>
      g.checks.map((c) =>
        must(db.from("questionnaire_answers").update({ gate_result: c.result === "n/a" ? "unknown" : c.result }).eq("vendor_id", vendorId).eq("question_id", c.question_id), "gate_result"),
      ),
    ),
  );

  // Exceptions: keep buyer decisions, refresh wording, add new, drop open ones that no longer apply.
  type Ex = { id: string; vendor_id: string | null; rfx_line_id: string | null; type: string; status: string; severity: string; message: string; suggested_action: string | null; resolution: { by?: string; reason?: string } | null };
  const existing = await must<Ex[]>(db.from("exceptions").select("id, vendor_id, rfx_line_id, type, status, severity, message, suggested_action, resolution").eq("rfx_id", rfxId), "exceptions");
  // closed by the system after a vendor reply, not by the buyer: if the rule fires again, the reply did not settle it.
  // It reopens as a new question (created_at now), so AerSell shows it open rather than answered by the older reply.
  const systemClosed = (e: Ex) => e.status === "resolved" && (e.resolution?.by === "vendor_reply" || e.resolution?.reason === "Cleared by the vendor's reply.");
  const reopened: Ex[] = [];
  const byKey = new Map(existing.map((e) => [exceptionKey(e), e]));
  const want = new Map(s.drafts.map((d) => [exceptionKey(d), d]));
  let inserted = 0, updated = 0, removed = 0;
  const toInsert = [];
  const updates: PromiseLike<unknown>[] = [];
  for (const [k, d] of want) {
    const e = byKey.get(k);
    if (!e) toInsert.push({ rfx_id: rfxId, ...d, status: "open" });
    else if (systemClosed(e)) {
      updates.push(must(db.from("exceptions").update({ severity: d.severity, message: d.message, suggested_action: d.suggested_action, status: "open", resolution: null, created_at: new Date().toISOString() }).eq("id", e.id), "reopen exception"));
      reopened.push(e);
      updated++;
    } else if (e.message !== d.message || e.severity !== d.severity || e.suggested_action !== d.suggested_action) {
      updates.push(must(db.from("exceptions").update({ severity: d.severity, message: d.message, suggested_action: d.suggested_action }).eq("id", e.id), "update exception"));
      updated++;
    }
  }
  await Promise.all(updates);
  if (reopened.length)
    await must(db.from("audit_log").insert(reopened.map((e) => ({ actor: "system", action: "exception_reopened", entity: "exceptions", entity_id: e.id, before: { status: e.status, message: e.message }, after: { status: "open", message: want.get(exceptionKey(e))!.message } }))), "audit");
  if (toInsert.length) {
    await must(db.from("exceptions").insert(toInsert), "insert exceptions");
    inserted = toInsert.length;
  }
  const stale = existing.filter((e) => !want.has(exceptionKey(e)));
  // The vendor's reply answered these: close them as resolved and keep them as a record.
  const byReply = opts.reply ? stale.filter((e) => e.vendor_id === opts.reply!.vendorId && (e.status === "open" || e.status === "sent_to_vendor")) : [];
  if (byReply.length) {
    const reason = `Resolved by ${opts.reply!.label ?? `vendor reply v${opts.reply!.version}`}`;
    const at = new Date().toISOString();
    await must(db.from("exceptions").update({ status: "resolved", resolution: { reason, by: "vendor_reply", version: opts.reply!.version, at } }).in("id", byReply.map((e) => e.id)), "resolve by reply");
    await must(db.from("audit_log").insert(byReply.map((e) => ({ actor: "system", action: "exception_resolved_by_reply", entity: "exceptions", entity_id: e.id, before: { status: e.status, message: e.message }, after: { status: "resolved", reason: reason.toLowerCase() } }))), "audit");
  }
  const replyIds = new Set(byReply.map((e) => e.id));
  const staleOpen = stale.filter((e) => e.status === "open" && !replyIds.has(e.id)).map((e) => e.id);
  if (staleOpen.length) await must(db.from("exceptions").delete().in("id", staleOpen), "remove stale exceptions");
  // Asked of the vendor and no longer firing: the vendor's reply cleared it. Kept as a record, marked resolved.
  const cleared = stale.filter((e) => e.status === "sent_to_vendor" && !replyIds.has(e.id)).map((e) => e.id);
  if (cleared.length) {
    await must(db.from("exceptions").update({ status: "resolved", resolution: { reason: "Cleared by the vendor's reply.", at: new Date().toISOString() } }).in("id", cleared), "resolve answered exceptions");
    await must(db.from("audit_log").insert(cleared.map((id) => ({ actor: "system", action: "exception_cleared_by_reply", entity: "exceptions", entity_id: id, after: { status: "resolved" } }))), "audit");
  }
  // Decided exceptions stay as the buyer left them, even when the rule no longer fires (an edited value clears its own
  // outlier): the decision is the record, and its resolution keeps applying on every recompute.
  removed = staleOpen.length;

  return { quotes: s.quotes.length, exceptions: { inserted, updated, removed, total: want.size } };
}
