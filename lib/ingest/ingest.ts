/**
 * Ingest one vendor file: parse -> (cache or one Claude call) -> Zod -> store -> re-map that vendor.
 * Retry once on a schema failure, then mark the file "needs_review". Never throws on model output.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { toBlocks } from "./parse";
import { loadRfxContext } from "./context";
import { callTool, modelFor } from "@/lib/llm/client";
import { friendlyError } from "@/lib/llm/errors";
import { precheck } from "./precheck";
import { getCached, putCached, sha256, demoMode } from "@/lib/llm/cache";
import * as EX from "@/lib/llm/prompts/extract.v1";
import { mapVendor, type MapSummary } from "@/lib/mapping/map";
import { isReplyFile, recomputeRfx } from "@/lib/pipeline/recompute";

export interface IngestResult {
  file_id: string;
  file_name: string;
  status: "extracted" | "needs_review" | "failed";
  from_cache: boolean;
  items: number;
  terms: number;
  answers: number;
  error?: string;
  tokens?: { input: number; output: number; cacheRead: number; cacheWrite: number };
  mapping?: MapSummary;
}

const MAX_TOKENS = 16000; // a 30-line spreadsheet with sources used ~11k; only tokens used are billed

export async function ingestFile(db: SupabaseClient, fileId: string, opts: { live?: boolean } = {}): Promise<IngestResult> {
  const f = await db.from("vendor_files").select("id, vendor_id, rfx_id, storage_path, file_name, mime, sha256, status, version, channel, reply_to_draft, received_at").eq("id", fileId).single();
  if (f.error) throw new Error(`vendor file ${fileId}: ${f.error.message}`);
  const file = f.data;
  const reply = isReplyFile(file);
  const base = { file_id: file.id, file_name: file.file_name };
  const model = modelFor("extract");
  const live = opts.live || demoMode() === "live";

  const wasExtracted = file.status === "extracted";
  /** keepReading: a live re-read that failed for an outside reason (API down, budget) keeps the earlier reading in use. */
  const fail = async (status: "needs_review" | "failed", error: string, extra: Partial<IngestResult> = {}, keepReading = false): Promise<IngestResult> => {
    if (keepReading && wasExtracted) {
      await db.from("vendor_files").update({ status: "extracted" }).eq("id", file.id);
      await db.from("extraction_runs").insert({ vendor_file_id: file.id, model, prompt_version: EX.PROMPT_VERSION, status: "failed", error: `${error} The earlier reading is still in use.` });
      return { ...base, status: "extracted", from_cache: true, items: 0, terms: 0, answers: 0, error: `${error} The earlier reading is still in use.`, ...extra };
    }
    await db.from("vendor_files").update({ status }).eq("id", file.id);
    await db.from("extraction_runs").insert({ vendor_file_id: file.id, model, prompt_version: EX.PROMPT_VERSION, status, error, input_tokens: extra.tokens?.input, output_tokens: extra.tokens?.output });
    return { ...base, status, from_cache: false, items: 0, terms: 0, answers: 0, error, ...extra };
  };

  await db.from("vendor_files").update({ status: "reading" }).eq("id", file.id);

  const dl = await db.storage.from("vendor-files").download(file.storage_path);
  if (dl.error || !dl.data) return fail("failed", `Could not read the stored file: ${dl.error?.message ?? "empty"}`);
  const bytes = Buffer.from(await dl.data.arrayBuffer());
  const fileHash = sha256(bytes);

  const pc = await precheck(bytes, file.file_name, file.mime);
  if (!pc.ok) {
    await db.from("audit_log").insert({ actor: "system", action: "file_rejected_precheck", entity: "vendor_files", entity_id: file.id, after: { error: pc.error } });
    return fail(pc.status, pc.error);
  }

  let extraction: EX.Extraction | null = null;
  let fromCache = false;
  let tokens: IngestResult["tokens"];

  const cached = live ? null : await getCached(db, fileHash, EX.PROMPT_VERSION, model);
  const cachedOk = cached ? EX.Extraction.safeParse(cached) : null;
  if (cachedOk?.success) {
    extraction = cachedOk.data;
    fromCache = true;
  } else {
    let ctx, blocks;
    try {
      ctx = await loadRfxContext(db, file.rfx_id);
      ({ blocks } = await toBlocks(bytes, file.file_name, file.mime));
    } catch (e) {
      return fail("failed", `This file could not be opened: ${e instanceof Error ? e.message : e}`);
    }
    let lastError = "";
    for (let attempt = 1; attempt <= 2 && !extraction; attempt++) {
      const user = attempt === 1 ? blocks : [...blocks, { type: "text" as const, text: `Your previous record_extraction call was rejected: ${lastError}. Call record_extraction again with every required field.` }];
      try {
        const res = await callTool({ db, route: "ingest", role: "extract", system: [EX.SYSTEM, ctx.text], tool: EX.TOOL, user, maxTokens: MAX_TOKENS, effort: "medium", strict: false });
        tokens = tokens
          ? { input: tokens.input + res.usage.input, output: tokens.output + res.usage.output, cacheRead: tokens.cacheRead + res.usage.cacheRead, cacheWrite: tokens.cacheWrite + res.usage.cacheWrite }
          : res.usage;
        if (!res.ok) {
          lastError = res.error;
          continue;
        }
        const parsed = EX.Extraction.safeParse(res.input);
        if (parsed.success) extraction = parsed.data;
        else lastError = parsed.error.issues.slice(0, 3).map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
      } catch (e) {
        const fe = friendlyError(e);
        return fail(fe.kind === "budget" || fe.kind === "down" || fe.kind === "rate" ? "needs_review" : "failed", fe.message, { tokens }, fe.kind !== "bad_request");
      }
    }
    if (!extraction) return fail("needs_review", `Extraction did not validate after a retry: ${lastError}`, { tokens });
    await putCached(db, fileHash, EX.PROMPT_VERSION, model, extraction);
  }

  // ---- store: replace everything this file produced before ----
  await db.from("extracted_items").delete().eq("vendor_file_id", file.id);
  await db.from("vendor_terms").delete().eq("vendor_file_id", file.id);
  await db.from("questionnaire_answers").delete().eq("vendor_id", file.vendor_id).eq("source->>vendor_file_id", file.id);

  const withFile = (s: EX.ExtractedItemT["source"]) => ({ ...s, vendor_file_id: file.id, file_name: file.file_name });

  if (extraction.items.length) {
    const ins = await db.from("extracted_items").insert(
      extraction.items.map((i) => ({
        vendor_file_id: file.id,
        vendor_id: file.vendor_id,
        scope: i.scope,
        group_text: i.group_text,
        raw_description: i.raw_description,
        raw_item_code: i.raw_item_code,
        raw_mpn: i.raw_mpn,
        raw_price: i.raw_price,
        raw_currency: i.raw_currency ?? extraction!.document_currency,
        raw_uom: i.raw_uom,
        raw_pack_size: i.raw_pack_size,
        raw_gst_text: i.raw_gst_text,
        raw_lead_time: i.raw_lead_time,
        offered_brand: i.offered_brand,
        is_alternate: i.is_alternate,
        against_reference: i.against_reference,
        bundle_components: i.bundle_components,
        printed_price_before_correction: i.printed_price_before_correction,
        condition: i.condition,
        source: withFile(i.source),
        confidence: Math.round(i.confidence * 100) / 100,
        reason: i.reason,
      })),
    );
    if (ins.error) return fail("failed", `Saving items failed: ${ins.error.message}`);
  }

  if (extraction.terms.length) {
    await db.from("vendor_terms").insert(
      extraction.terms.map((t) => ({
        vendor_id: file.vendor_id,
        rfx_id: file.rfx_id,
        vendor_file_id: file.id,
        term_type: t.term_type,
        value: { text: t.text, amount: t.amount, unit: t.unit, applies_to: t.applies_to, reason: t.reason },
        condition: t.condition,
        source: withFile(t.source),
        confidence: Math.round(t.confidence * 100) / 100,
      })),
    );
  }

  let answers = 0;
  if (extraction.questionnaire_answers.length) {
    const qs = (await db.from("questionnaire_questions").select("id, q_no").eq("rfx_id", file.rfx_id)).data ?? [];
    const qid = new Map(qs.map((q) => [q.q_no, q.id]));
    const best = new Map<number, (typeof extraction.questionnaire_answers)[number]>();
    for (const a of extraction.questionnaire_answers) if (!best.has(a.q_no) || best.get(a.q_no)!.confidence < a.confidence) best.set(a.q_no, a);
    const rows = [...best.values()]
      .filter((a) => qid.has(a.q_no))
      .map((a) => ({
        vendor_id: file.vendor_id,
        question_id: qid.get(a.q_no),
        answer_text: a.answer_text,
        answer_value: a.answer_value,
        evidence_file: a.evidence,
        source: { ...withFile(a.source), confidence: a.confidence },
        status: a.status,
        gate_result: "unknown", // gates are evaluated in Phase 3
      }));
    // One answer per question. If another file from this vendor already answered differently, keep both and mark it
    // conflicting. A reply to a clarification is the vendor's correction: it replaces the earlier answer, which is kept
    // inside the new row's source (history, and what Reset demo restores).
    const prior = (await db.from("questionnaire_answers").select("question_id, answer_text, answer_value, evidence_file, status, source").eq("vendor_id", file.vendor_id)).data ?? [];
    const merged = rows.map((r) => {
      const p = prior.find((x) => x.question_id === r.question_id && x.source?.vendor_file_id !== file.id);
      if (!p || r.status === "unanswered") return p && r.status === "unanswered" ? null : r;
      // an answer the vendor submitted on AerSell after this file arrived is newer: it stands
      if (p.source?.kind === "aersell" && String(p.source.at) > String(file.received_at)) return null;
      if (reply) return { ...r, source: { ...r.source, supersedes: { answer_text: p.answer_text, answer_value: p.answer_value, evidence_file: p.evidence_file, status: p.status, source: p.source } } };
      if (p.answer_value && r.answer_value && String(p.answer_value).trim().toLowerCase() !== String(r.answer_value).trim().toLowerCase())
        return {
          ...r,
          status: "conflicting",
          answer_text: `${p.answer_text} (${p.source?.file_name}) vs ${r.answer_text} (${file.file_name})`,
          source: { ...r.source, conflicts_with: p.source },
        };
      return r;
    }).filter((r): r is NonNullable<typeof r> => r !== null);
    const res = await db.from("questionnaire_answers").upsert(merged, { onConflict: "vendor_id,question_id" });
    if (!res.error) answers = merged.length;
  }

  await db.from("extraction_runs").insert({
    vendor_file_id: file.id,
    model,
    prompt_version: EX.PROMPT_VERSION,
    input_tokens: tokens ? tokens.input + tokens.cacheRead + tokens.cacheWrite : 0,
    output_tokens: tokens?.output ?? 0,
    status: "extracted",
    from_cache: fromCache,
    raw_json: extraction,
  });
  await db.from("vendor_files").update({ status: "extracted", sha256: fileHash }).eq("id", file.id);
  await db.from("audit_log").insert({ actor: "llm", action: fromCache ? "extraction_from_cache" : "extracted", entity: "vendor_files", entity_id: file.id, after: { items: extraction.items.length, terms: extraction.terms.length, answers } });

  const mapping = await mapVendor(db, file.rfx_id, file.vendor_id, { live: opts.live, onlyFile: reply ? file.id : undefined });
  // Deterministic, no LLM: rebuild normalized quotes, gates and exceptions for the whole RFx (outliers compare vendors).
  await recomputeRfx(db, file.rfx_id, reply ? { reply: { vendorId: file.vendor_id, version: file.version } } : {});
  const result = { ...base, from_cache: fromCache, items: extraction.items.length, terms: extraction.terms.length, answers, tokens, mapping };

  // Read fine, but is it a quote for this RFx? Nothing priced and no terms, or nothing that maps to a line, goes to review.
  const doubt = await notAQuote(db, file.id, extraction.items.length, extraction.terms.length, answers);
  if (doubt) {
    await db.from("vendor_files").update({ status: "needs_review" }).eq("id", file.id);
    await db.from("extraction_runs").insert({ vendor_file_id: file.id, model, prompt_version: EX.PROMPT_VERSION, status: "needs_review", error: doubt, from_cache: fromCache });
    return { ...result, status: "needs_review", error: doubt };
  }
  return { ...result, status: "extracted" };
}

/** The file was read, but nothing in it looks like a reply to this RFx. Deterministic; no model call. */
export async function notAQuote(db: SupabaseClient, fileId: string, items: number, terms: number, answers: number): Promise<string | null> {
  if (items + terms + answers === 0)
    return "Nothing quote-like was found in this file: no prices, no commercial terms and no questionnaire answers. It may not be a quotation. Check the file, or ask the vendor.";
  if (items > 0 && terms === 0 && answers === 0) {
    const ids = ((await db.from("extracted_items").select("id").eq("vendor_file_id", fileId)).data ?? []).map((i) => i.id);
    const mapped = ids.length ? ((await db.from("line_mappings").select("id", { count: "exact", head: true }).in("extracted_item_id", ids).neq("status", "rejected")).count ?? 0) : 0;
    if (mapped === 0) return `${items} entries were read, but none matches a line on this RFx and there are no terms or questionnaire answers. This may be a quote for something else. Check the file before using it.`;
  }
  return null;
}
