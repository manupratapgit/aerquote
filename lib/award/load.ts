/**
 * Loads what the Award screen and the award memo need. The saved scenario's parameters are re-run on current data,
 * so an award always reflects the latest normalized quotes and buyer decisions. No LLM calls.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { compareQuotes, exceptionsOf, scenarioLines, scenarioVendors, state, type ToolCtx } from "@/lib/analyst/tools";
import { runScenario, type ScenarioParams } from "@/lib/scenarios/engine";
import { buildAward, type Award, type Override } from "./award";

export interface AwardContext {
  rfx: { id: string; code: string; title: string; plant: string | null; buyer_org: string | null };
  scenario: { id: string; name: string; params: ScenarioParams; method: string[]; eligible_vendors: string[]; excluded_vendors: { vendor: string; reason: string }[]; feasible: boolean; constraint_moves: string[] };
  award: Award;
  vendors: { short_code: string; name: string; gate: string; email: string | null }[];
  /** per line: vendors with a countable price, for the override picker */
  choices: Record<number, { vendor: string; unit_price: number; is_alternate: boolean }[]>;
  fx: { rate: number; date: string };
  landed: { duty_pct: number; freight_pct: number };
}

export async function loadAwardContext(db: SupabaseClient, rfqCode: string, scenarioId: string, overrides: Override[]): Promise<AwardContext> {
  const rfx = (await db.from("rfx").select("id, code, title, plant, buyer_org").eq("code", rfqCode).single()).data;
  if (!rfx) throw new Error("RFx not found");
  // a failed read is retried once and reported as such; only a scenario that is really absent is "not found"
  const read = () => db.from("scenarios").select("id, name, params").eq("id", scenarioId).eq("rfx_id", rfx.id).maybeSingle();
  let scR = await read();
  if (scR.error) scR = await read();
  if (scR.error) throw new Error(`Could not load the scenario: ${scR.error.message}`);
  const sc = scR.data;
  if (!sc) throw new Error("Scenario not found. It may have been deleted; pick another scenario or run one on the Scenarios tab.");
  const ctx: ToolCtx = { db, rfxId: rfx.id, rfqCode, states: new Map(), refs: new Map(), artifacts: [], n: 0 };
  const s = await state(ctx);
  const lines = scenarioLines(s);
  const vendors = scenarioVendors(s);
  const quotes = await compareQuotes(ctx, s);
  const ex = await exceptionsOf(ctx);
  const result = runScenario(lines, vendors, quotes, sc.params as ScenarioParams);
  const usdQuotes = new Set(s.quotes.filter((q) => q.conversion.inputs.fx_usd_inr != null).map((q) => `${q.vendor_id}|${q.rfx_line_id}`));
  const award = buildAward({ scenario: result, lines, vendors, quotes, usdQuotes, exceptions: ex, overrides });

  const basis = result.basis;
  const choices: AwardContext["choices"] = {};
  const code = new Map(vendors.map((v) => [v.id, v.short_code]));
  for (const l of lines) {
    choices[l.line_no] = quotes
      .filter((q) => q.rfx_line_id === l.id && ["confirmed", "converted", "accepted_by_buyer"].includes(q.status) && !q.held)
      .map((q) => ({ vendor: code.get(q.vendor_id)!, unit_price: (basis === "landed" ? q.landed_unit_price_inr : q.unit_price_inr_ex_gst) ?? NaN, is_alternate: q.is_alternate }))
      .filter((c) => Number.isFinite(c.unit_price))
      .sort((a, b) => a.unit_price - b.unit_price);
  }
  const emails = new Map(((await db.from("vendors").select("short_code, contact_email")).data ?? []).map((v) => [v.short_code, v.contact_email as string | null]));
  return {
    rfx,
    scenario: { id: sc.id, name: sc.name, params: sc.params, method: result.method, eligible_vendors: result.eligible_vendors, excluded_vendors: result.excluded_vendors, feasible: result.feasible, constraint_moves: result.constraint_moves },
    award,
    vendors: vendors.map((v) => ({ short_code: v.short_code, name: v.name, gate: v.gate, email: emails.get(v.short_code) ?? null })),
    choices,
    fx: { rate: s.params.fxUsdInr, date: s.params.fxDate },
    landed: { duty_pct: s.params.dutyPct, freight_pct: s.params.freightPct },
  };
}

export interface SourceRef {
  line_no: number;
  vendor: string;
  file: string;
  where: string;
}

/** Where each awarded price came from: file and location, for the memo's source appendix. */
export async function sourceRefs(db: SupabaseClient, rfxId: string, award: Award): Promise<SourceRef[]> {
  const [lines, vendors] = await Promise.all([
    db.from("rfx_lines").select("id, line_no").eq("rfx_id", rfxId),
    db.from("vendors").select("id, short_code"),
  ]);
  const lineId = new Map((lines.data ?? []).map((l) => [l.line_no, l.id]));
  const vId = new Map((vendors.data ?? []).map((v) => [v.short_code, v.id]));
  const nq = (await db.from("normalized_quotes").select("vendor_id, rfx_line_id, is_alternate, source_item_ids, status").in("rfx_line_id", [...lineId.values()])).data ?? [];
  const itemIds = nq.flatMap((q) => q.source_item_ids as string[]);
  const items = new Map(((await db.from("extracted_items").select("id, source").in("id", itemIds.length ? itemIds : ["00000000-0000-0000-0000-000000000000"])).data ?? []).map((i) => [i.id, i.source as Record<string, unknown>]));
  return award.rows.map((r) => {
    const q = nq.find((x) => x.vendor_id === vId.get(r.vendor) && x.rfx_line_id === lineId.get(r.line_no) && x.is_alternate === r.is_alternate);
    const src = q ? items.get((q.source_item_ids as string[])[0]) : undefined;
    const where = !src ? (q?.status === "accepted_by_buyer" ? "value set by buyer" : "n/a")
      : src.kind === "xlsx" ? `sheet ${src.sheet}, cell ${src.cell}`
      : src.kind === "pdf" ? `page ${src.page}`
      : src.kind === "docx" ? `paragraph ${src.paragraph_index}`
      : src.kind === "image" ? `image${src.region_hint ? `, ${src.region_hint}` : ""}`
      : "email text";
    return { line_no: r.line_no, vendor: r.vendor, file: String(src?.file_name ?? "n/a"), where: q?.status === "accepted_by_buyer" ? `${where}; accepted by buyer` : where };
  });
}

/** Counts for the memo's audit summary. */
export async function auditSummary(db: SupabaseClient, rfxId: string) {
  const [ex, files, drafts] = await Promise.all([
    db.from("exceptions").select("status, resolution").eq("rfx_id", rfxId),
    db.from("vendor_files").select("id, status").eq("rfx_id", rfxId),
    db.from("clarification_drafts").select("status").eq("rfx_id", rfxId),
  ]);
  const by = (rows: { status: string }[] | null, st: string) => (rows ?? []).filter((r) => r.status === st).length;
  const atAward = (ex.data ?? []).filter((r) => r.status === "accepted" && (r.resolution as { closed_at_award?: string } | null)?.closed_at_award).length;
  return {
    files_read: by(files.data, "extracted"),
    files_total: (files.data ?? []).length,
    exceptions_total: (ex.data ?? []).length,
    exceptions_open: by(ex.data, "open"),
    accepted: by(ex.data, "accepted") - atAward,
    closed_at_award: atAward,
    edited: by(ex.data, "edited"),
    ignored: by(ex.data, "ignored"),
    asked: by(ex.data, "sent_to_vendor"),
    resolved: by(ex.data, "resolved"),
    clarifications_sent: by(drafts.data, "sent_stub"),
  };
}
