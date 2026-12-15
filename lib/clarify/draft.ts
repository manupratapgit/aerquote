/**
 * Clarification drafts: load one vendor's facts, build the safe payload, let LLM_LIGHT write it (cached),
 * check it for leaks and completeness, fall back to the deterministic template if anything is off.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { buildQuestions, findLeaks, numbersIn, renderTemplate, type ClarifyLine, type ClarifyPayload, type LeakContext, type OwnQuote, type Leak } from "./build";
import { callTool, modelFor, BudgetExceededError } from "@/lib/llm/client";
import { getCached, putCached, sha256 } from "@/lib/llm/cache";
import * as CL from "@/lib/llm/prompts/clarify.v1";

export const BUYER = { name: "Ananya Rao", role: "Category Buyer" };

async function must<T>(p: PromiseLike<{ data: unknown; error: { message: string } | null }>, what: string): Promise<T> {
  const r = await p;
  if (r.error) throw new Error(`${what}: ${r.error.message}`);
  return r.data as T;
}

type Inputs = { payload: ClarifyPayload; leak: LeakContext; vendor: { id: string; name: string; short_code: string; contact_email: string | null } };

export async function loadClarifyInputs(db: SupabaseClient, rfxId: string, vendorId: string): Promise<Inputs> {
  const [rfx, vendors, linesRaw, exceptions, nq, items, baseline] = await Promise.all([
    must<{ code: string; title: string }>(db.from("rfx").select("code, title").eq("id", rfxId).single(), "rfx"),
    must<{ id: string; name: string; short_code: string; contact_email: string | null }[]>(db.from("vendors").select("id, name, short_code, contact_email"), "vendors"),
    must<{ id: string; line_no: number; uom_requested: string; item_id: string; items: unknown }[]>(
      db.from("rfx_lines").select("id, line_no, uom_requested, item_id, items(buyer_item_code, description, manufacturer, mpn)").eq("rfx_id", rfxId), "rfx_lines"),
    must<{ id: string; vendor_id: string; rfx_line_id: string | null; type: string; severity: string; status: string; message: string }[]>(
      db.from("exceptions").select("id, vendor_id, rfx_line_id, type, severity, status, message").eq("rfx_id", rfxId), "exceptions"),
    must<{ vendor_id: string; rfx_line_id: string; unit_price_inr_ex_gst: number | null; landed_unit_price_inr: number | null; conversion: { inputs?: { raw_price?: number | null; raw_currency?: string | null; raw_uom?: string | null } }; source_item_ids: string[]; is_alternate: boolean }[]>(
      db.from("normalized_quotes").select("vendor_id, rfx_line_id, unit_price_inr_ex_gst, landed_unit_price_inr, conversion, source_item_ids, is_alternate"), "normalized_quotes"),
    must<{ id: string; vendor_id: string; offered_brand: string | null; raw_price: number | null }[]>(db.from("extracted_items").select("id, vendor_id, offered_brand, raw_price"), "extracted_items"),
    must<{ vendor_name: string; unit_price_inr: number }[]>(db.from("baseline_prices").select("vendor_name, unit_price_inr"), "baseline_prices"),
  ]);
  const vendor = vendors.find((v) => v.id === vendorId);
  if (!vendor) throw new Error("Vendor not found");
  const lineIds = new Set(linesRaw.map((l) => l.id));
  const lines: ClarifyLine[] = linesRaw.map((l) => {
    const it = l.items as { buyer_item_code: string; description: string; manufacturer: string | null; mpn: string | null };
    return { id: l.id, line_no: l.line_no, code: it.buyer_item_code, description: it.description, manufacturer: it.manufacturer, mpn: it.mpn, uom_requested: l.uom_requested };
  });
  const quotes = nq.filter((q) => lineIds.has(q.rfx_line_id));
  const brand = new Map(items.map((i) => [i.id, i.offered_brand]));
  const ownRows = quotes.filter((q) => q.vendor_id === vendorId);
  const own: OwnQuote[] = ownRows
    .sort((a, b) => Number(a.is_alternate) - Number(b.is_alternate)) // genuine row first; alternate row wins for its brand
    .map((q) => ({
      rfx_line_id: q.rfx_line_id,
      raw_price: q.conversion?.inputs?.raw_price ?? null,
      raw_currency: q.conversion?.inputs?.raw_currency ?? null,
      raw_uom: q.conversion?.inputs?.raw_uom ?? null,
      offered_brand: q.source_item_ids.map((id) => brand.get(id)).find(Boolean) ?? null,
    }));
  // later rows overwrite earlier in the Map: keep genuine price but alternate brand
  const ownMerged = new Map<string, OwnQuote>();
  for (const o of own) {
    const prev = ownMerged.get(o.rfx_line_id);
    ownMerged.set(o.rfx_line_id, prev ? { ...prev, raw_price: prev.raw_price ?? o.raw_price, offered_brand: o.offered_brand ?? prev.offered_brand } : o);
  }

  const { questions, exception_ids } = buildQuestions(vendor, exceptions, lines, [...ownMerged.values()]);
  const replyBy = new Date(Date.now() + 5 * 864e5).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });
  const payload: ClarifyPayload = { rfx_code: rfx.code, rfx_title: rfx.title, vendor_name: vendor.name, buyer_name: BUYER.name, buyer_role: BUYER.role, reply_by: replyBy, questions, exception_ids };

  const n = (x: number | null | undefined) => (typeof x === "number" && Number.isFinite(x) ? [x] : []);
  const ownItemPrices = items.filter((i) => i.vendor_id === vendorId).flatMap((i) => n(i.raw_price));
  const leak: LeakContext = {
    others: vendors.filter((v) => v.id !== vendorId).map((v) => ({ name: v.name, short_code: v.short_code })),
    own_short_code: vendor.short_code,
    forbidden_prices: [
      ...quotes.filter((q) => q.vendor_id !== vendorId).flatMap((q) => [...n(q.unit_price_inr_ex_gst), ...n(q.landed_unit_price_inr), ...n(q.conversion?.inputs?.raw_price)]),
      ...items.filter((i) => i.vendor_id !== vendorId).flatMap((i) => n(i.raw_price)),
      ...baseline.filter((b) => b.vendor_name !== vendor.name).map((b) => b.unit_price_inr),
    ],
    own_prices: [...ownItemPrices, ...ownRows.flatMap((q) => n(q.conversion?.inputs?.raw_price))],
    rfx_numbers: numbersIn([rfx.code, rfx.title, payload.reply_by, ...questions.flatMap((q) => q.lines.map((l) => l.item))]),
  };
  return { payload, leak, vendor };
}

/** Every line number asked about must appear as "Line N" in the body. */
export function missingLines(body: string, p: ClarifyPayload): number[] {
  const nos = [...new Set(p.questions.flatMap((q) => q.lines.map((l) => l.line_no)))];
  return nos.filter((n) => !new RegExp(`\\bline\\s+${n}\\b`, "i").test(body));
}

export interface DraftOutcome {
  subject: string;
  body: string;
  generated_by: "llm" | "template";
  guard: { leaks: Leak[]; missing_lines: number[]; fallback_reason: string | null; from_cache: boolean; tokens: number };
}

export async function writeEmail(db: SupabaseClient, payload: ClarifyPayload, leak: LeakContext, opts: { useLlm?: boolean } = {}): Promise<DraftOutcome> {
  const tpl = renderTemplate(payload);
  const fallback = (reason: string, leaks: Leak[] = [], missing: number[] = [], tokens = 0): DraftOutcome => ({
    ...tpl, generated_by: "template", guard: { leaks, missing_lines: missing, fallback_reason: reason, from_cache: false, tokens },
  });
  if (opts.useLlm === false) return fallback("Template chosen by the buyer.");
  const model = modelFor("light");
  const { exception_ids: _ids, reply_by: _d, ...stable } = payload; // the cache key ignores row ids and the reply-by date
  void _ids; void _d;
  const key = sha256(JSON.stringify(stable));
  let email: CL.EmailT | null = null, fromCache = false, tokens = 0;
  const cached = await getCached(db, key, CL.PROMPT_VERSION, model);
  const ok = cached ? CL.Email.safeParse(cached) : null;
  if (ok?.success) {
    email = ok.data;
    fromCache = true;
  } else {
    try {
      const res = await callTool({ db, route: "clarify", role: "light", system: [CL.SYSTEM], tool: CL.TOOL, user: [{ type: "text", text: JSON.stringify(stable) }], maxTokens: 1000, effort: "low" });
      tokens = res.usage.input + res.usage.output + res.usage.cacheWrite;
      if (!res.ok) return fallback(`Model draft unavailable: ${res.error}`, [], [], tokens);
      const parsed = CL.Email.safeParse(res.input);
      if (!parsed.success) return fallback("Model draft did not validate.", [], [], tokens);
      email = parsed.data;
      await putCached(db, key, CL.PROMPT_VERSION, model, email);
    } catch (e) {
      if (e instanceof BudgetExceededError) return fallback(e.message);
      return fallback(`Claude API error: ${e instanceof Error ? e.message : e}`);
    }
  }
  // the reply-by date is not part of the cache key, so put today's into a cached draft
  const body = email.body.replace(/\b\d{1,2} [A-Z][a-z]{2} 20\d\d\b/g, payload.reply_by);
  const leaks = findLeaks(`${email.subject}\n${body}`, leak);
  const missing = missingLines(body, payload);
  if (leaks.length) return fallback("The model draft mentioned something this vendor must not see; the template was used instead.", leaks, missing, tokens);
  if (missing.length) return fallback(`The model draft dropped line ${missing.join(", ")}; the template was used instead.`, leaks, missing, tokens);
  if (/—/.test(body)) return fallback("The model draft used an em dash; the template was used instead.", [], [], tokens);
  return { subject: email.subject, body, generated_by: "llm", guard: { leaks: [], missing_lines: [], fallback_reason: null, from_cache: fromCache, tokens } };
}

/** Builds and stores a fresh draft for one vendor, replacing any unsent draft. Returns null when nothing is open. */
export async function generateDraft(db: SupabaseClient, rfxId: string, vendorId: string, opts: { useLlm?: boolean } = {}) {
  const { payload, leak } = await loadClarifyInputs(db, rfxId, vendorId);
  if (!payload.questions.length) return null;
  const out = await writeEmail(db, payload, leak, opts);
  await db.from("clarification_drafts").delete().eq("rfx_id", rfxId).eq("vendor_id", vendorId).in("status", ["draft", "approved"]);
  const ins = await db
    .from("clarification_drafts")
    .insert({ rfx_id: rfxId, vendor_id: vendorId, exception_ids: payload.exception_ids, subject: out.subject, body: out.body, status: "draft", generated_by: out.generated_by, guard: out.guard })
    .select("id")
    .single();
  if (ins.error) throw new Error(`clarification_drafts: ${ins.error.message}`);
  await db.from("audit_log").insert({ actor: out.generated_by === "llm" ? "llm" : "system", action: "clarification_drafted", entity: "clarification_drafts", entity_id: ins.data.id, after: { questions: payload.questions.length, generated_by: out.generated_by, guard: out.guard } });
  return { id: ins.data.id as string, ...out, questions: payload.questions.length };
}

/** Re-check buyer edits before approval and send: the same leak check guards the buyer's own typing. */
export async function checkText(db: SupabaseClient, rfxId: string, vendorId: string, subject: string, body: string) {
  const { leak } = await loadClarifyInputs(db, rfxId, vendorId);
  return findLeaks(`${subject}\n${body}`, leak);
}
