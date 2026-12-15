/**
 * Analyst tools: the only source of numbers in an Analyst answer. Every tool is deterministic TypeScript over the
 * database and the pure libraries; the model chooses tools and explains their results, it never computes.
 * Results return to the model compactly; full rows stay in a per-request registry (data_ref) for tables and charts.
 */
import { createHash } from "node:crypto";
import { invitedFrom } from "@/lib/rfx/invited";
import type { SupabaseClient } from "@supabase/supabase-js";
import { computeRfx, type RfxState } from "@/lib/pipeline/recompute";
import type { NormalizeParams } from "@/lib/normalize/normalize";
import { isTrusted } from "@/lib/normalize/normalize";
import type { CompareQuote } from "@/lib/compare/l1";
import { loadClarifyInputs } from "@/lib/clarify/draft";
import { runScenario, allocationChanges, STRATEGY_LABEL, type ScenarioParams, type ScenarioResult, type ScenarioVendor } from "@/lib/scenarios/engine";
import { spendByGroup, spendByQuarter, fyQuarter, type PoRow } from "@/lib/scenarios/spend";
import { LABEL, type ExceptionType } from "@/lib/exceptions/rules";

export type Artifact =
  | { kind: "table"; title: string; columns: string[]; rows: Record<string, unknown>[]; note?: string }
  | { kind: "chart"; title: string; type: "bar" | "stacked_bar" | "line"; x: string; y: string[]; rows: Record<string, unknown>[]; y_label?: string }
  | { kind: "export"; label: string; href: string };

export interface ToolTrace {
  name: string;
  input: unknown;
  ref?: string;
  summary: string;
  ok: boolean;
}

export interface ToolCtx {
  db: SupabaseClient;
  /** the RFQ the current tool call works on; executeTool switches it per call (see switchRfq) */
  rfxId: string;
  rfqCode: string;
  states: Map<string, RfxState>;
  refs: Map<string, Record<string, unknown>[]>;
  artifacts: Artifact[];
  n: number;
  exceptions?: ExRow[];
  /** the RFQ the buyer opened chat from: the default when a tool call names none */
  focus?: string | null;
  /** per-RFQ caches, so switching between RFQs in one answer does not recompute */
  slots?: Map<string, { rfxId: string; states: Map<string, RfxState>; exceptions?: ExRow[] }>;
}

export type RfqRow = { id: string; code: string; title: string; status: string };

/** Every RFQ, newest first. */
export async function allRfqs(db: SupabaseClient): Promise<RfqRow[]> {
  const r = await db.from("rfx").select("id, code, title, status").order("created_at", { ascending: false });
  if (r.error) throw new Error(r.error.message);
  return (r.data ?? []) as RfqRow[];
}

/** Point the context at one RFQ (by code, any case, or its last digits); its caches come with it. */
export async function switchRfq(ctx: ToolCtx, code: string) {
  const rfqs = await allRfqs(ctx.db);
  const t = code.trim().toUpperCase();
  const hit = rfqs.find((r) => r.code.toUpperCase() === t) ?? rfqs.find((r) => t.length >= 3 && r.code.toUpperCase().endsWith(t.replace(/^RFQ-?/, "")));
  if (!hit) throw new Error(`Unknown RFQ "${code}". RFQs: ${rfqs.map((r) => `${r.code} (${r.title})`).join(", ")}`);
  ctx.slots ??= new Map();
  if (ctx.rfqCode) ctx.slots.set(ctx.rfqCode, { rfxId: ctx.rfxId, states: ctx.states, exceptions: ctx.exceptions });
  const slot = ctx.slots.get(hit.code) ?? { rfxId: hit.id, states: new Map<string, RfxState>(), exceptions: undefined };
  ctx.rfxId = slot.rfxId;
  ctx.rfqCode = hit.code;
  ctx.states = slot.states;
  ctx.exceptions = slot.exceptions;
  return hit;
}

type ExRow = { id: string; vendor_id: string | null; rfx_line_id: string | null; type: ExceptionType; severity: string; message: string; suggested_action: string | null; status: string };

// ---------------------------------------------------------------- tool definitions (sent to the model)

const vendorList = { type: "array", items: { type: "string" }, description: "Vendor codes (V1..V5) or names" };
const scenarioProps = {
  strategy: {
    type: "string",
    enum: ["l1_per_line", "least_lead_time", "consolidation", "split", "single_vendor"],
    description: "l1_per_line: Cost saving, cheapest countable quote per line. least_lead_time: Fastest delivery, shortest stated lead time per line (ties to the lower price). consolidation: award to at most max_vendors vendors, cheapest set covering the most lines. split: Risk spread, L1 then share and vendor-count constraints. single_vendor: whole award to one vendor (omit vendor to rank all).",
  },
  basis: { type: "string", enum: ["unit_ex_gst", "landed"] },
  eligible: { type: "object", properties: { quality_gate_pass: { type: "boolean" }, exclude_vendors: vendorList }, additionalProperties: false },
  constraints: {
    type: "object",
    properties: {
      max_share_per_vendor: { type: "number", description: "Percent of awarded value, e.g. 50" },
      min_vendors: { type: "integer", description: "split only" },
      price_premium_cap_pct: { type: "number", description: "least_lead_time only: a faster quote may cost at most this % over the line's lowest price, e.g. 10" },
      max_vendors: { type: "integer", description: "consolidation only: 1 to 5" },
      like_for_like_only: { type: "boolean", description: "Default true: alternate makes excluded" },
    },
    additionalProperties: false,
  },
  vendor: { type: "string", description: "single_vendor only: evaluate this vendor" },
  compare_to_scenario_id: { type: "string", description: "Optional: an earlier scenario_id; the result then includes the change in total and savings versus it" },
  name: { type: "string", description: "Short name for the saved scenario" },
};

const RFQ_TOOL_DEFS = [
  {
    name: "get_comparison",
    description: "Normalized prices per RFx line and vendor (INR per RFx unit), with status, last PO price and L1. Use for any price question. Filter by lines (numbers, buyer codes) or a text query (part number, make, description, e.g. 'MCB').",
    input_schema: {
      type: "object",
      properties: {
        lines: { type: "array", items: { type: ["string", "integer"] } },
        query: { type: "string" },
        vendors: vendorList,
        basis: { type: "string", enum: ["unit_ex_gst", "landed"] },
        like_for_like_only: { type: "boolean" },
      },
      additionalProperties: false,
    },
  },
  {
    name: "get_questionnaire",
    description: "Questionnaire answers and quality gate results per vendor, with the reason for each failed or unknown gate.",
    input_schema: { type: "object", properties: { vendors: vendorList, gates_only: { type: "boolean" } }, additionalProperties: false },
  },
  {
    name: "run_scenario",
    description: "Run and save an award scenario. Returns scenario_id, allocation, totals, savings vs last PO on the covered lines, lines with no eligible quote, single-source lines and any constraint moves.",
    input_schema: { type: "object", properties: scenarioProps, required: ["strategy", "basis"], additionalProperties: false },
  },
  {
    name: "sensitivity",
    description: "Re-run a saved scenario with one assumption changed by delta_pct percent (relative): fx_usd_inr, freight_pct or duty_pct. Returns the new total, the change and the lines whose awarded vendor changes.",
    input_schema: {
      type: "object",
      properties: { scenario_id: { type: "string" }, variable: { type: "string", enum: ["fx_usd_inr", "freight_pct", "duty_pct"] }, delta_pct: { type: "number" } },
      required: ["scenario_id", "variable", "delta_pct"],
      additionalProperties: false,
    },
  },
  {
    name: "get_spend_trend",
    description: "Past PO spend from purchase history. group_by quarter gives spend, savings vs previous quarter (negative = prices rose) and top-vendor share per quarter; category or vendor gives totals. Optional scenario_id adds the scenario's projected annual savings, savings as % of spend and its top-vendor share.",
    input_schema: {
      type: "object",
      properties: { group_by: { type: "string", enum: ["category", "quarter", "vendor"] }, category: { type: "string" }, scenario_id: { type: "string" } },
      required: ["group_by"],
      additionalProperties: false,
    },
  },
  {
    name: "list_exceptions",
    description: "Exceptions (issues found in quotes) with severity, message and suggested action.",
    input_schema: {
      type: "object",
      properties: {
        severity: { type: "string", enum: ["red", "amber", "info"] },
        vendor: { type: "string" },
        status: { type: "string", enum: ["open", "accepted", "edited", "sent_to_vendor", "ignored", "resolved", "all"] },
        type: { type: "string" },
        line: { type: ["string", "integer"] },
      },
      additionalProperties: false,
    },
  },
  {
    name: "get_source",
    description: "Where a vendor's value for a line came from: file, the quoted words, read confidence and the conversion steps.",
    input_schema: { type: "object", properties: { vendor: { type: "string" }, line: { type: ["string", "integer"] } }, required: ["vendor", "line"], additionalProperties: false },
  },
  {
    name: "show_table",
    description: "Show rows from an earlier tool result (data_ref) as a table under the answer. Prefer this over typing numbers in text.",
    input_schema: {
      type: "object",
      properties: { data_ref: { type: "string" }, title: { type: "string" }, columns: { type: "array", items: { type: "string" } }, limit: { type: "integer" } },
      required: ["data_ref", "title"],
      additionalProperties: false,
    },
  },
  {
    name: "make_chart",
    description: "Chart rows from an earlier tool result (data_ref). x is a field name; y one or more numeric field names.",
    input_schema: {
      type: "object",
      properties: {
        type: { type: "string", enum: ["bar", "stacked_bar", "line"] },
        data_ref: { type: "string" },
        x: { type: "string" },
        y: { type: "array", items: { type: "string" } },
        title: { type: "string" },
        limit: { type: "integer" },
      },
      required: ["type", "data_ref", "x", "y", "title"],
      additionalProperties: false,
    },
  },
  {
    name: "export",
    description: "Create a download: comparison_xlsx (all lines and vendors with status and source), scenario_csv (needs scenario_id) or award_memo_pdf (the approved award's memo; with scenario_id and no approved award, a draft memo of that scenario).",
    input_schema: {
      type: "object",
      properties: { kind: { type: "string", enum: ["comparison_xlsx", "award_memo_pdf", "scenario_csv"] }, scenario_id: { type: "string" } },
      required: ["kind"],
      additionalProperties: false,
    },
  },
  {
    name: "draft_clarification",
    description: "The open questions for one vendor, built only from that vendor's own open exceptions, as the basis of a clarification email.",
    input_schema: { type: "object", properties: { vendor: { type: "string" } }, required: ["vendor"], additionalProperties: false },
  },
];

/** Tools that read across AerQuote, not one RFQ. */
const GLOBAL_TOOL_DEFS = [
  {
    name: "list_rfqs",
    description: "Every RFQ in AerQuote: code, title, status, due date, lines, categories, invited vendors, which vendors have replied, open exceptions and the approved award (code and total) if any. Use for questions across RFQs or when the RFQ is not clear.",
    input_schema: { type: "object", properties: { status: { type: "string", description: "Optional filter, e.g. sent, in_progress, awarded" } }, additionalProperties: false },
  },
  {
    name: "search_items",
    description: "Item master lookup by code, part number, make, description or category: unit, pack options, approved alternates, GST rate and the last PO (vendor, price, date). Also says which RFQs include the item.",
    input_schema: { type: "object", properties: { query: { type: "string" }, category: { type: "string" } }, additionalProperties: false },
  },
  {
    name: "list_vendors",
    description: "Vendor directory: code, name, city and state, categories, GST status, rating, incumbent, MSME, active or blacklisted with the reason, and the RFQs each vendor was invited to.",
    input_schema: { type: "object", properties: { query: { type: "string", description: "Optional: part of a name, code, city or category" } }, additionalProperties: false },
  },
];

const RFQ_PROP = { rfq: { type: "string", description: "RFQ code, e.g. RFQ-MRO-26-0143. Leave out to use the RFQ the buyer opened chat from; with no such RFQ, name one (list_rfqs gives them)." } };
const NO_RFQ = new Set(["show_table", "make_chart"]);
export const RFQ_SCOPED = new Set(RFQ_TOOL_DEFS.map((t) => t.name).filter((n) => !NO_RFQ.has(n)));

export const TOOL_DEFS = [
  ...RFQ_TOOL_DEFS.map((t) => (NO_RFQ.has(t.name) ? t : { ...t, input_schema: { ...t.input_schema, properties: { ...RFQ_PROP, ...t.input_schema.properties } } })),
  ...GLOBAL_TOOL_DEFS,
];

// ---------------------------------------------------------------- helpers

/** Money as the buyer reads it. The model quotes these strings; it never converts units itself. */
export function inr(n: number | null | undefined): string | null {
  if (n == null) return null;
  const a = Math.abs(n), sign = n < 0 ? "-" : "";
  if (a >= 1e7) return `${sign}INR ${(a / 1e7).toFixed(2)} Cr`;
  if (a >= 1e5) return `${sign}INR ${(a / 1e5).toFixed(2)} L`;
  return `${sign}INR ${a.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
}

export async function state(ctx: ToolCtx, overrides: Partial<NormalizeParams> = {}) {
  const k = JSON.stringify(overrides);
  if (!ctx.states.has(k)) ctx.states.set(k, await computeRfx(ctx.db, ctx.rfxId, overrides));
  return ctx.states.get(k)!;
}

export async function exceptionsOf(ctx: ToolCtx) {
  if (!ctx.exceptions) {
    const r = await ctx.db.from("exceptions").select("id, vendor_id, rfx_line_id, type, severity, message, suggested_action, status").eq("rfx_id", ctx.rfxId);
    if (r.error) throw new Error(r.error.message);
    ctx.exceptions = (r.data ?? []) as ExRow[];
  }
  return ctx.exceptions;
}

function ref(ctx: ToolCtx, rows: Record<string, unknown>[]) {
  const id = `t${++ctx.n}`;
  ctx.refs.set(id, rows);
  return id;
}

function resolveVendor(s: RfxState, text: string) {
  const t = text.trim().toLowerCase();
  return s.vendors.find((v) => v.short_code.toLowerCase() === t || v.id === text) ?? s.vendors.find((v) => v.name.toLowerCase().includes(t) || t.includes(v.name.toLowerCase().split(" ")[0]));
}

const SYNONYMS: Record<string, string> = { mcb: "miniature circuit breaker", olr: "overload relay", shcs: "socket head cap screw", "v-belt": "v-belt" };

async function itemText(ctx: ToolCtx) {
  const r = await ctx.db.from("rfx_lines").select("id, items(description)").eq("rfx_id", ctx.rfxId);
  return new Map((r.data ?? []).map((x) => [x.id, (x.items as unknown as { description: string }).description]));
}

async function resolveLines(ctx: ToolCtx, s: RfxState, lines?: (string | number)[], query?: string) {
  let ls = s.lines;
  if (lines?.length) {
    const want = lines.map((x) => String(x).trim().toUpperCase());
    ls = ls.filter((l) => want.includes(String(l.line_no)) || want.includes(l.code.toUpperCase()) || want.some((w) => l.code.toUpperCase().endsWith(w)));
  }
  if (query) {
    const desc = await itemText(ctx);
    const q = query.toLowerCase();
    const terms = [q, SYNONYMS[q] ?? ""].filter(Boolean);
    ls = ls.filter((l) => {
      const hay = `${l.code} ${l.manufacturer ?? ""} ${l.mpn ?? ""} ${desc.get(l.id) ?? ""} ${l.category}`.toLowerCase();
      return terms.some((t) => hay.includes(t)) || q.split(/\s+/).every((w) => hay.includes(SYNONYMS[w] ?? w));
    });
  }
  return ls;
}

export async function compareQuotes(ctx: ToolCtx, s: RfxState): Promise<CompareQuote[]> {
  const ex = await exceptionsOf(ctx);
  const held = new Set(ex.filter((e) => e.type === "price_outlier" && (e.status === "open" || e.status === "sent_to_vendor")).map((e) => `${e.vendor_id}|${e.rfx_line_id}`));
  return s.quotes.map((q) => ({
    vendor_id: q.vendor_id, rfx_line_id: q.rfx_line_id, is_alternate: q.is_alternate, unit_price_inr_ex_gst: q.unit_price_inr_ex_gst,
    landed_unit_price_inr: q.landed_unit_price_inr, status: q.status, held: !q.is_alternate && held.has(`${q.vendor_id}|${q.rfx_line_id}`),
    lead_time_days: q.lead_time_days ?? null,
  }));
}

export function scenarioVendors(s: RfxState): ScenarioVendor[] {
  return s.vendors.map((v) => ({ id: v.id, short_code: v.short_code, name: v.name, gate: s.gates[v.id]?.overall ?? "unknown" }));
}

export function scenarioLines(s: RfxState) {
  return s.lines.map((l) => ({ id: l.id, line_no: l.line_no, code: l.code, category: l.category, annual_qty: l.annual_qty, last_po_price: l.last_po?.unit_price_inr ?? null }));
}

/** Data version: changes whenever any normalized value or exception decision changes. */
export async function dataVersion(ctx: ToolCtx) {
  const s = await state(ctx);
  const ex = await exceptionsOf(ctx);
  const h = createHash("sha256");
  h.update(JSON.stringify(s.quotes.map((q) => [q.vendor_id, q.rfx_line_id, q.is_alternate, q.unit_price_inr_ex_gst, q.landed_unit_price_inr, q.status])));
  h.update(JSON.stringify(ex.map((e) => [e.vendor_id, e.rfx_line_id, e.type, e.status]).sort()));
  h.update(JSON.stringify(s.params));
  return h.digest("hex").slice(0, 16);
}

/** Scenario ids are derived from params and data, so a replayed answer refers to the same saved scenario. */
function scenarioId(rfxId: string, params: unknown, version: string) {
  const h = createHash("sha256").update(JSON.stringify({ rfxId, params, version })).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

function toParams(s: RfxState, input: Record<string, unknown>): ScenarioParams {
  const el = (input.eligible ?? {}) as { quality_gate_pass?: boolean; exclude_vendors?: string[] };
  const cons = (input.constraints ?? {}) as ScenarioParams["constraints"];
  const excl = (el.exclude_vendors ?? []).map((x) => resolveVendor(s, x)?.id).filter(Boolean) as string[];
  const vendor = input.vendor ? resolveVendor(s, String(input.vendor)) : undefined;
  if (input.vendor && !vendor) throw new Error(`Unknown vendor "${input.vendor}"`);
  if (!["l1_per_line", "least_lead_time", "consolidation", "split", "single_vendor"].includes(String(input.strategy))) throw new Error(`Unknown strategy "${input.strategy}"`);
  if (input.strategy === "consolidation") {
    const k = Number(cons?.max_vendors ?? 2);
    if (!Number.isInteger(k) || k < 1 || k > 5) throw new Error("max_vendors must be a whole number from 1 to 5");
  }
  for (const [k, v] of Object.entries({ max_share_per_vendor: cons?.max_share_per_vendor, price_premium_cap_pct: cons?.price_premium_cap_pct }))
    if (v != null && (!Number.isFinite(Number(v)) || Number(v) < 0 || Number(v) > 100)) throw new Error(`${k} must be a percent from 0 to 100`);
  return {
    strategy: input.strategy as ScenarioParams["strategy"],
    basis: (input.basis as ScenarioParams["basis"]) ?? "unit_ex_gst",
    eligible: { quality_gate_pass: !!el.quality_gate_pass, exclude_vendor_ids: excl },
    constraints: { ...cons, like_for_like_only: cons?.like_for_like_only ?? true },
    vendor_id: vendor?.id,
  };
}

function scenarioForModel(id: string, r: ScenarioResult, refs: Record<string, string>) {
  return {
    scenario_id: id,
    data_refs: refs,
    method: r.method,
    excluded_vendors: r.excluded_vendors,
    total: inr(r.total),
    coverage: `${r.lines_covered} of ${r.lines_total} lines`,
    last_po_value_same_lines: inr(r.baseline_same_lines),
    savings_vs_last_po: inr(r.savings),
    savings_pct: r.savings_pct,
    by_vendor: r.by_vendor.map((v) => ({ vendor: v.vendor, name: v.name, lines: v.lines, value: inr(v.value), share_pct: v.share_pct })),
    uncovered_lines: r.uncovered,
    single_source_lines: r.single_source_lines,
    constraint_moves: r.constraint_moves,
    feasible: r.feasible,
    vendors_used: r.vendors_used,
    max_share_pct: r.max_share_pct,
    avg_lead_time_days: r.avg_lead_time_days,
    worst_lead_time_days: r.worst_lead_time_days,
    lines_without_lead_time: r.no_lead_time_lines,
    versus_cost_saving: r.vs_cost_saving ? { lowest_price_same_lines: inr(r.vs_cost_saving.l1_same_lines), premium: inr(r.vs_cost_saving.premium), premium_pct: r.vs_cost_saving.premium_pct } : undefined,
    vendor_set: r.subset,
    options: r.options?.map((o) => ({ ...o, total: inr(o.total), baseline_same_lines: inr(o.baseline_same_lines), savings: inr(o.savings) })),
    allocation: r.allocation.map((a) => `${a.line_no} ${a.code}: ${a.vendor}${a.is_alternate ? " (alt)" : ""} @ ${a.unit_price}`),
  };
}

async function loadScenario(ctx: ToolCtx, id: string) {
  const r = await ctx.db.from("scenarios").select("id, name, params, result").eq("id", id).eq("rfx_id", ctx.rfxId).maybeSingle();
  if (!r.data) throw new Error(`Scenario ${id} not found. Run run_scenario first.`);
  return r.data as { id: string; name: string; params: ScenarioParams; result: ScenarioResult };
}

// ---------------------------------------------------------------- executors

type Exec = (ctx: ToolCtx, input: Record<string, unknown>) => Promise<{ result: unknown; summary: string; ref?: string }>;

const EXEC: Record<string, Exec> = {
  async list_rfqs(ctx, input) {
    const [rfx, lines, files, ex, awards, vendors] = await Promise.all([
      ctx.db.from("rfx").select("id, code, title, status, due_date, terms, created_at").order("created_at", { ascending: false }),
      ctx.db.from("rfx_lines").select("rfx_id, items(category)"),
      ctx.db.from("vendor_files").select("rfx_id, vendor_id"),
      ctx.db.from("exceptions").select("rfx_id, severity").in("status", ["open", "sent_to_vendor"]),
      ctx.db.from("awards").select("rfx_id, code, snapshot, approved_at").eq("status", "approved"),
      ctx.db.from("vendors").select("id, short_code, name"),
    ]);
    const vName = new Map((vendors.data ?? []).map((v) => [v.id, `${v.short_code} ${v.name}`]));
    const want = input.status ? String(input.status).toLowerCase() : null;
    const rows = (rfx.data ?? []).filter((r) => !want || r.status.toLowerCase() === want).map((r) => {
      const ls = (lines.data ?? []).filter((l) => l.rfx_id === r.id);
      const invited = invitedFrom(r.terms);
      const replied = [...new Set((files.data ?? []).filter((f) => f.rfx_id === r.id).map((f) => f.vendor_id))];
      const open = (ex.data ?? []).filter((e) => e.rfx_id === r.id);
      const aw = (awards.data ?? []).filter((a) => a.rfx_id === r.id).sort((a, b) => b.approved_at.localeCompare(a.approved_at))[0];
      const total = aw ? Number((aw.snapshot as { total?: number }).total ?? NaN) : NaN;
      return {
        rfq: r.code, title: r.title, status: r.status, due_date: r.due_date, lines: ls.length,
        categories: [...new Set(ls.map((l) => (l.items as unknown as { category: string }).category))].join("; "),
        invited: invited ? [...invited].map((id) => vName.get(id) ?? id).join(", ") : "all vendors (seeded RFQ)",
        replied: replied.map((id) => vName.get(id) ?? id).join(", ") || "none yet",
        open_exceptions: open.length, open_red: open.filter((e) => e.severity === "red").length,
        award: aw ? `${aw.code}${Number.isFinite(total) ? `, ${inr(total)}` : ""}` : "none",
      };
    });
    const id = ref(ctx, rows);
    return { summary: `${rows.length} RFQs`, ref: id, result: { data_ref: id, rfqs: rows } };
  },

  async search_items(ctx, input) {
    const q = String(input.query ?? "").trim().toLowerCase();
    const cat = String(input.category ?? "").trim().toLowerCase();
    const items = (await ctx.db.from("items").select("id, buyer_item_code, manufacturer, mpn, description, category, uom_base, pack_options, approved_alternates, gst_rate")).data ?? [];
    const hits = items.filter((i) => (!cat || i.category.toLowerCase().includes(cat)) && (!q || `${i.buyer_item_code} ${i.manufacturer ?? ""} ${i.mpn ?? ""} ${i.description} ${i.category}`.toLowerCase().includes(SYNONYMS[q] ?? q))).slice(0, 25);
    const ids = hits.map((i) => i.id);
    const [bp, rl] = ids.length
      ? await Promise.all([
          ctx.db.from("baseline_prices").select("item_id, vendor_name, unit_price_inr, uom, po_date").in("item_id", ids).order("po_date", { ascending: false }),
          ctx.db.from("rfx_lines").select("item_id, rfx(code)").in("item_id", ids),
        ])
      : [{ data: [] }, { data: [] }];
    const rows = hits.map((i) => {
      const po = (bp.data ?? []).find((p) => p.item_id === i.id);
      const alts = (i.approved_alternates as { manufacturer?: string; mpn?: string }[]) ?? [];
      return {
        code: i.buyer_item_code, description: i.description, make: [i.manufacturer, i.mpn].filter(Boolean).join(" ") || "any make", category: i.category, unit: i.uom_base,
        packs: ((i.pack_options as { size?: number; uom?: string }[]) ?? []).map((p) => `${p.size ?? ""} ${p.uom ?? ""}`.trim()).join(", ") || "none",
        approved_alternates: alts.map((a) => [a.manufacturer, a.mpn].filter(Boolean).join(" ")).join(", ") || "none",
        gst_rate: i.gst_rate == null ? null : `${i.gst_rate}%`,
        last_po: po ? `${inr(Number(po.unit_price_inr))} per ${po.uom}, ${po.vendor_name}, ${po.po_date}` : "no PO on record",
        in_rfqs: [...new Set((rl.data ?? []).filter((x) => x.item_id === i.id).map((x) => (x.rfx as unknown as { code: string }).code))].join(", ") || "none",
      };
    });
    const id = ref(ctx, rows);
    return { summary: `${rows.length} items${hits.length === 25 ? " (first 25)" : ""}`, ref: id, result: { data_ref: id, items: rows, ...(rows.length ? {} : { note: "No item matches. Try a shorter word, a part number or a category." }) } };
  },

  async list_vendors(ctx, input) {
    const q = String(input.query ?? "").trim().toLowerCase();
    const [vs, rfx] = await Promise.all([
      ctx.db.from("vendors").select("id, short_code, name, city, state, categories, gstin_status, rating, is_incumbent, msme, active, blacklisted, status_note").order("short_code"),
      ctx.db.from("rfx").select("code, terms"),
    ]);
    const rows = (vs.data ?? [])
      .filter((v) => !q || `${v.short_code} ${v.name} ${v.city ?? ""} ${v.state ?? ""} ${(v.categories ?? []).join(" ")}`.toLowerCase().includes(q))
      .map((v) => ({
        vendor: `${v.short_code} ${v.name}`, location: [v.city, v.state].filter(Boolean).join(", "), categories: (v.categories ?? []).join("; ") || "not set",
        gst: v.gstin_status ?? "unknown", rating: v.rating, incumbent: v.is_incumbent, msme: v.msme,
        status: v.blacklisted ? `blacklisted${v.status_note ? `: ${v.status_note}` : ""}` : v.active ? "active" : `inactive${v.status_note ? `: ${v.status_note}` : ""}`,
        invited_to: (rfx.data ?? []).filter((r) => { const inv = invitedFrom(r.terms); return !inv || inv.has(v.id); }).map((r) => r.code).join(", ") || "none",
      }));
    const id = ref(ctx, rows);
    return { summary: `${rows.length} vendors`, ref: id, result: { data_ref: id, vendors: rows } };
  },

  async get_comparison(ctx, input) {
    const s = await state(ctx);
    const basis = input.basis === "landed" ? "landed" : "unit_ex_gst";
    const lfl = input.like_for_like_only !== false;
    const ls = await resolveLines(ctx, s, input.lines as (string | number)[] | undefined, input.query as string | undefined);
    const vs = (input.vendors as string[] | undefined)?.length ? (input.vendors as string[]).map((x) => resolveVendor(s, x)).filter(Boolean) : s.vendors;
    const quotes = await compareQuotes(ctx, s);
    const rows = ls.map((l) => {
      const row: Record<string, unknown> = { line_no: l.line_no, code: l.code, item: `${l.manufacturer ?? "Generic"} ${l.mpn ?? ""}`.trim(), uom: l.uom_requested, annual_qty: l.annual_qty, last_po: l.last_po?.unit_price_inr ?? null };
      // L1 always looks at every vendor, even when only some vendor columns are requested
      let best: { v: string; p: number } | null = null;
      for (const v of s.vendors) {
        const c = quotes.filter((q) => q.vendor_id === v.id && q.rfx_line_id === l.id && isTrusted(q.status) && !q.held && (!lfl || !q.is_alternate));
        for (const q of c) {
          const p = basis === "landed" ? q.landed_unit_price_inr : q.unit_price_inr_ex_gst;
          if (p != null && (!best || p < best.p)) best = { v: v.short_code, p };
        }
      }
      for (const v of vs) {
        const qs = quotes.filter((q) => q.vendor_id === v!.id && q.rfx_line_id === l.id);
        const q = qs.find((x) => !x.is_alternate && x.status !== "missing") ?? (lfl ? undefined : qs.find((x) => x.is_alternate)) ?? qs.find((x) => !x.is_alternate);
        const alt = qs.find((x) => x.is_alternate);
        const p = q ? (basis === "landed" ? q.landed_unit_price_inr : q.unit_price_inr_ex_gst) : null;
        row[v!.short_code] = p;
        const flagged = s.quotes.find((x) => x.vendor_id === v!.id && x.rfx_line_id === l.id && !x.is_alternate);
        const why = flagged?.flags.find((f) => ["missing_line", "list_price_unknown"].includes(f.type))?.detail;
        row[`${v!.short_code}_status`] = q?.status === "missing" ? `not priced: ${why ?? "no price in the reply"}` : !q ? (alt ? `alternate only (${s.quotes.find((x) => x.vendor_id === v!.id && x.rfx_line_id === l.id && x.is_alternate)?.offered_brand ?? "other make"}), excluded` : "not quoted") : q.held ? `${q.status}, open outlier (held out)` : `${q.status}${q.is_alternate ? " alternate" : ""}`;
      }
      row.l1 = best?.p ?? null;
      row.l1_vendor = best?.v ?? null;
      return row;
    });
    const r = ref(ctx, rows);
    return {
      ref: r,
      summary: `${rows.length} lines x ${vs.length} vendors, ${basis}`,
      result: {
        data_ref: r,
        method: `INR per RFx unit, ${basis === "landed" ? "landed estimate" : "ex-GST"}; ${lfl ? "like-for-like (alternates excluded)" : "alternates allowed"}; L1 counts only confirmed, converted or buyer-accepted values without an open outlier. FX ${s.params.fxUsdInr} INR/USD as of ${s.params.fxDate}.`,
        lines_matched: rows.length,
        // prices as display strings for the model; the numeric rows stay in data_ref for tables and charts
        rows: rows.map((x) => Object.fromEntries(Object.entries(x).map(([k, v]) => [k, typeof v === "number" && (k === "last_po" || k === "l1" || /^V\d$/.test(k)) ? inr(v) : v]))),
      },
    };
  },

  async get_questionnaire(ctx, input) {
    const s = await state(ctx);
    const vs = (input.vendors as string[] | undefined)?.length ? (input.vendors as string[]).map((x) => resolveVendor(s, x)).filter(Boolean) : s.vendors.filter((v) => s.gates[v.id]);
    const qs = await ctx.db.from("questionnaire_questions").select("id, q_no, text, is_gate").eq("rfx_id", ctx.rfxId).order("q_no");
    const ans = await ctx.db.from("questionnaire_answers").select("vendor_id, question_id, answer_text, evidence_file, status").in("question_id", (qs.data ?? []).map((q) => q.id));
    const rows = vs.map((v) => ({ vendor: v!.short_code, name: v!.name, gate: s.gates[v!.id]?.overall ?? "unknown", reasons: (s.gates[v!.id]?.reasons ?? []).join(" ") }));
    const detail = vs.map((v) => ({
      vendor: v!.short_code,
      gate: s.gates[v!.id]?.overall ?? "unknown",
      gate_checks: s.gates[v!.id]?.checks.map((c) => ({ q: c.q_no, result: c.result, reason: c.reason })),
      answers: input.gates_only
        ? undefined
        : (qs.data ?? []).map((q) => {
            const a = (ans.data ?? []).find((x) => x.vendor_id === v!.id && x.question_id === q.id);
            return { q: q.q_no, gate: q.is_gate, answer: a?.answer_text ?? null, evidence: a?.evidence_file ?? null, status: a?.status ?? "unanswered" };
          }),
    }));
    const r = ref(ctx, rows);
    return { ref: r, summary: rows.map((x) => `${x.vendor} ${x.gate}`).join(", "), result: { data_ref: r, questions: (qs.data ?? []).map((q) => `Q${q.q_no}${q.is_gate ? " (gate)" : ""}: ${q.text}`), vendors: detail } };
  },

  async run_scenario(ctx, input) {
    const s = await state(ctx);
    const params = toParams(s, input);
    const r = runScenario(scenarioLines(s), scenarioVendors(s), await compareQuotes(ctx, s), params);
    const id = scenarioId(ctx.rfxId, params, await dataVersion(ctx));
    let vsEarlier: Record<string, unknown> | undefined;
    if (input.compare_to_scenario_id) {
      const prev = await loadScenario(ctx, String(input.compare_to_scenario_id));
      const pr = runScenario(scenarioLines(s), scenarioVendors(s), await compareQuotes(ctx, s), prev.params);
      vsEarlier = { compared_with: prev.name, total_change: inr(r.total - pr.total), savings_change: inr(r.savings - pr.savings), lines_changing_vendor: allocationChanges(pr, r) };
    }
    const pc = params.constraints ?? {};
    const name = String(
      input.name ??
        `${STRATEGY_LABEL[params.strategy]}${params.strategy === "consolidation" ? `, max ${pc.max_vendors ?? 2} vendors` : ""}${params.strategy === "least_lead_time" && pc.price_premium_cap_pct != null ? `, at most ${pc.price_premium_cap_pct}% over L1` : ""}${params.eligible?.quality_gate_pass ? ", qualified only" : ""}${pc.max_share_per_vendor ? `, max ${pc.max_share_per_vendor}% per vendor` : ""}, ${params.basis === "landed" ? "landed" : "ex-GST"}`,
    );
    const up = await ctx.db.from("scenarios").upsert({ id, rfx_id: ctx.rfxId, name, params, result: r, created_by: "analyst" });
    if (up.error) throw new Error(up.error.message);
    const refs: Record<string, string> = {
      allocation: ref(ctx, r.allocation as unknown as Record<string, unknown>[]),
      by_vendor: ref(ctx, r.by_vendor as unknown as Record<string, unknown>[]),
    };
    if (r.options) refs.options = ref(ctx, r.options as unknown as Record<string, unknown>[]);
    if (r.uncovered.length) refs.uncovered = ref(ctx, r.uncovered as unknown as Record<string, unknown>[]);
    return { ref: refs.allocation, summary: `scenario_id ${id} "${name}": ${inr(r.total)} on ${r.lines_covered}/${r.lines_total} lines`, result: { ...scenarioForModel(id, r, refs), versus_earlier: vsEarlier } };
  },

  async sensitivity(ctx, input) {
    const sc = await loadScenario(ctx, String(input.scenario_id));
    const base = await state(ctx);
    const d = Number(input.delta_pct);
    const v = String(input.variable);
    const o: Partial<NormalizeParams> =
      v === "fx_usd_inr" ? { fxUsdInr: +(base.params.fxUsdInr * (1 + d / 100)).toFixed(4) } : v === "duty_pct" ? { dutyPct: +(base.params.dutyPct * (1 + d / 100)).toFixed(4) } : { freightPct: +(base.params.freightPct * (1 + d / 100)).toFixed(4) };
    const s2 = await state(ctx, o);
    const before = runScenario(scenarioLines(base), scenarioVendors(base), await compareQuotes(ctx, base), sc.params);
    const after = runScenario(scenarioLines(s2), scenarioVendors(s2), await compareQuotes(ctx, s2), sc.params);
    const changes = allocationChanges(before, after);
    const usdInAlloc = before.allocation.filter((a) => {
      const line = base.lines.find((l) => l.line_no === a.line_no)!;
      const vend = base.vendors.find((x) => x.short_code === a.vendor)!;
      return base.quotes.some((q) => q.vendor_id === vend.id && q.rfx_line_id === line.id && q.conversion.inputs.fx_usd_inr != null);
    }).length;
    const label = v === "fx_usd_inr" ? `USD/INR ${base.params.fxUsdInr} to ${o.fxUsdInr}` : v === "duty_pct" ? `duty estimate ${base.params.dutyPct}% to ${o.dutyPct}%` : `freight estimate ${base.params.freightPct}% to ${o.freightPct}%`;
    const rows = [
      { case: "Base", total: before.total, savings: before.savings, lines_covered: before.lines_covered },
      { case: `${d > 0 ? "+" : ""}${d}% ${v}`, total: after.total, savings: after.savings, lines_covered: after.lines_covered },
    ];
    const r = ref(ctx, rows);
    return {
      ref: r,
      summary: `${label}: ${(after.total - before.total).toFixed(0)} INR`,
      result: {
        data_ref: r,
        scenario: sc.name,
        assumption_changed: label,
        basis: sc.params.basis,
        base_total: inr(before.total),
        new_total: inr(after.total),
        change: inr(after.total - before.total),
        change_pct: before.total ? +(((after.total - before.total) / before.total) * 100).toFixed(3) : null,
        savings_before: inr(before.savings),
        savings_after: inr(after.savings),
        lines_changing_vendor: changes,
        awarded_lines_priced_in_usd: usdInAlloc,
        note:
          v === "fx_usd_inr"
            ? "Only USD quotes move with FX. If no awarded line is priced in USD, the total only changes when a USD quote becomes cheaper than the current award."
            : sc.params.basis === "unit_ex_gst"
              ? "Duty and freight estimates affect landed prices only; on an ex-GST scenario they change nothing."
              : "Applies to vendors whose price excludes duty or freight.",
      },
    };
  },

  async get_spend_trend(ctx, input) {
    const s = await state(ctx);
    const items = await ctx.db.from("items").select("id, buyer_item_code, category");
    const byId = new Map((items.data ?? []).map((i) => [i.id, i]));
    const bp = await ctx.db.from("baseline_prices").select("item_id, vendor_name, unit_price_inr, qty, po_date").in("item_id", [...byId.keys()]);
    const pos: PoRow[] = (bp.data ?? []).map((p) => ({ item_code: byId.get(p.item_id)!.buyer_item_code, category: byId.get(p.item_id)!.category, vendor_name: p.vendor_name, unit_price_inr: Number(p.unit_price_inr), qty: Number(p.qty ?? 0), po_date: p.po_date }));
    const cat = input.category ? s.lines.map((l) => l.category).find((c) => c.toLowerCase().includes(String(input.category).toLowerCase())) : undefined;
    if (input.category && !cat) throw new Error(`Unknown category "${input.category}". Categories: ${[...new Set(s.lines.map((l) => l.category))].join(", ")}`);
    const g = String(input.group_by);
    const rows = (g === "quarter" ? spendByQuarter(pos, cat) : spendByGroup(pos, g as "category" | "vendor", cat)) as unknown as Record<string, unknown>[];
    const r = ref(ctx, rows);
    let projection: Record<string, unknown> | undefined;
    if (input.scenario_id) {
      const sc = await loadScenario(ctx, String(input.scenario_id));
      const res = runScenario(scenarioLines(s), scenarioVendors(s), await compareQuotes(ctx, s), sc.params);
      const alloc = cat ? res.allocation.filter((a) => a.category === cat) : res.allocation;
      const value = alloc.reduce((t, a) => t + a.annual_value, 0);
      const lastPo = alloc.reduce((t, a) => t + (a.last_po_price ?? 0) * a.annual_qty, 0);
      const byV = new Map<string, number>();
      for (const a of alloc) byV.set(a.vendor, (byV.get(a.vendor) ?? 0) + a.annual_value);
      const top = [...byV.entries()].sort((a, b) => b[1] - a[1])[0];
      const latestQ = [...new Set(pos.map((p) => fyQuarter(p.po_date)))].sort().pop();
      projection = {
        scenario: sc.name,
        lines: alloc.length,
        annual_value: inr(value),
        annual_value_at_last_po: inr(lastPo),
        projected_annual_savings: inr(lastPo - value),
        savings_pct_of_spend: lastPo ? +(((lastPo - value) / lastPo) * 100).toFixed(2) : null,
        top_vendor_after: top ? { vendor: top[0], share_pct: +((top[1] / value) * 100).toFixed(2) } : null,
        note: `Savings are measured against the latest PO price (${latestQ}) on the same annual quantities. Margin impact is shown as savings as a percent of spend; company revenue is not in the data.`,
      };
    }
    const shown = rows.map((x) => Object.fromEntries(Object.entries(x).map(([k, v]) => [k, typeof v === "number" && /spend|savings/.test(k) ? inr(v) : v])));
    return { ref: r, summary: `spend by ${g}${cat ? `, ${cat}` : ""}`, result: { data_ref: r, category: cat ?? "all categories", rows: shown, projection } };
  },

  async list_exceptions(ctx, input) {
    const s = await state(ctx);
    const ex = await exceptionsOf(ctx);
    const vend = input.vendor ? resolveVendor(s, String(input.vendor)) : undefined;
    const lines = input.line != null ? await resolveLines(ctx, s, [input.line as string]) : undefined;
    const status = (input.status as string) ?? "open";
    const code = new Map(s.vendors.map((v) => [v.id, v.short_code]));
    const lc = new Map(s.lines.map((l) => [l.id, l]));
    const rows = ex
      .filter((e) => (status === "all" || e.status === status) && (!input.severity || e.severity === input.severity) && (!vend || e.vendor_id === vend.id) && (!input.type || e.type === input.type) && (!lines || lines.some((l) => l.id === e.rfx_line_id)))
      .map((e) => ({ vendor: code.get(e.vendor_id ?? "") ?? "", line_no: e.rfx_line_id ? lc.get(e.rfx_line_id)!.line_no : null, type: LABEL[e.type] ?? e.type, severity: e.severity, status: e.status, message: e.message }))
      .sort((a, b) => a.vendor.localeCompare(b.vendor) || (a.line_no ?? 0) - (b.line_no ?? 0));
    const r = ref(ctx, rows);
    const counts: Record<string, number> = {};
    for (const x of rows) counts[x.type] = (counts[x.type] ?? 0) + 1;
    return { ref: r, summary: `${rows.length} exceptions`, result: { data_ref: r, total: rows.length, counts_by_type: counts, rows: rows.slice(0, 40), truncated: rows.length > 40 } };
  },

  async get_source(ctx, input) {
    const s = await state(ctx);
    const v = resolveVendor(s, String(input.vendor));
    const [l] = await resolveLines(ctx, s, [input.line as string]);
    if (!v || !l) throw new Error("Vendor or line not found");
    const qs = s.quotes.filter((q) => q.vendor_id === v.id && q.rfx_line_id === l.id);
    const ids = qs.flatMap((q) => q.source_item_ids);
    const src = ids.length ? await ctx.db.from("extracted_items").select("raw_description, raw_price, raw_currency, raw_uom, confidence, reason, source").in("id", ids) : { data: [] };
    return {
      summary: `${v.short_code} line ${l.line_no}`,
      result: {
        vendor: `${v.short_code} ${v.name}`,
        line: `${l.line_no} ${l.code}`,
        quotes: qs.map((q) => ({ alternate: q.is_alternate, status: q.status, unit_price_inr: q.unit_price_inr_ex_gst, steps: q.conversion.steps, notes: q.conversion.notes })),
        sources: (src.data ?? []).map((x) => {
          const so = x.source as { file_name?: string; quote?: string; sheet?: string; cell?: string; page?: number; paragraph_index?: number; line_index?: number };
          return { file: so.file_name, where: so.cell ? `sheet ${so.sheet} cell ${so.cell}` : so.page ? `page ${so.page}` : so.paragraph_index != null ? `paragraph ${so.paragraph_index}` : so.line_index != null ? `line ${so.line_index}` : "image", quoted_text: so.quote, raw: `${x.raw_currency ?? ""} ${x.raw_price ?? "unreadable"} per ${x.raw_uom ?? "unit"}`, confidence: x.confidence, reason: x.reason };
        }),
        note: qs.length && qs.every((q) => q.status === "missing") ? "Not quoted by this vendor." : undefined,
      },
    };
  },

  async show_table(ctx, input) {
    const rows = ctx.refs.get(String(input.data_ref));
    if (!rows) throw new Error(`No data_ref ${input.data_ref}`);
    const limited = input.limit ? rows.slice(0, Number(input.limit)) : rows;
    const cols = (input.columns as string[] | undefined)?.filter((c) => limited.some((r) => c in r)) ?? Object.keys(limited[0] ?? {});
    ctx.artifacts.push({ kind: "table", title: String(input.title), columns: cols, rows: limited.map((r) => Object.fromEntries(cols.map((c) => [c, r[c]]))) });
    return { summary: `table ${input.title}`, result: { shown: limited.length, columns: cols } };
  },

  async make_chart(ctx, input) {
    const rows = ctx.refs.get(String(input.data_ref));
    if (!rows) throw new Error(`No data_ref ${input.data_ref}`);
    const x = String(input.x);
    const y = (input.y as string[]).filter((f) => rows.some((r) => typeof r[f] === "number"));
    if (!rows.some((r) => x in r) || !y.length) throw new Error(`Fields not found. Available: ${Object.keys(rows[0] ?? {}).join(", ")}`);
    const limited = input.limit ? rows.slice(0, Number(input.limit)) : rows;
    ctx.artifacts.push({ kind: "chart", title: String(input.title), type: input.type as "bar", x, y, rows: limited.map((r) => Object.fromEntries([x, ...y].map((f) => [f, r[f]]))) });
    return { summary: `chart ${input.title}`, result: { charted: limited.length, x, y } };
  },

  async export(ctx, input) {
    const kind = String(input.kind);
    if (kind === "award_memo_pdf") {
      const aw = (await ctx.db.from("awards").select("id, code").eq("rfx_id", ctx.rfxId).eq("status", "approved").order("approved_at", { ascending: false }).limit(1).maybeSingle()).data;
      if (aw) {
        const href = `/api/export/award-memo?rfq=${encodeURIComponent(ctx.rfqCode)}&award=${aw.id}`;
        ctx.artifacts.push({ kind: "export", label: `Award memo ${aw.code} (PDF)`, href });
        return { summary: `approved memo ${aw.code}`, result: { ready: true, label: `Award memo ${aw.code} (PDF)`, status: "approved" } };
      }
      if (!input.scenario_id) return { summary: "no approved award", result: { ready: false, note: "No award is approved yet. Pass scenario_id for a draft memo of that scenario, or approve an award on the Award tab." } };
      await loadScenario(ctx, String(input.scenario_id));
      const href = `/api/export/award-memo?rfq=${encodeURIComponent(ctx.rfqCode)}&scenario=${encodeURIComponent(String(input.scenario_id))}`;
      ctx.artifacts.push({ kind: "export", label: "Award memo, draft (PDF)", href });
      return { summary: "draft memo", result: { ready: true, label: "Award memo, draft (PDF)", status: "draft, not approved", contents: "Recommendation, rationale, savings, assumptions, open risks, audit summary, value to each seller, source appendix." } };
    }
    if (kind === "scenario_csv") {
      if (!input.scenario_id) throw new Error("scenario_csv needs scenario_id");
      await loadScenario(ctx, String(input.scenario_id));
      const href = `/api/export/scenario?rfq=${encodeURIComponent(ctx.rfqCode)}&id=${encodeURIComponent(String(input.scenario_id))}`;
      ctx.artifacts.push({ kind: "export", label: "Scenario (CSV)", href });
      return { summary: "scenario csv", result: { ready: true, label: "Scenario (CSV)" } };
    }
    const href = `/api/export/comparison?rfq=${encodeURIComponent(ctx.rfqCode)}`;
    ctx.artifacts.push({ kind: "export", label: "Comparison (Excel)", href });
    return { summary: "comparison xlsx", result: { ready: true, label: "Comparison (Excel)", contents: "Lines x vendors with normalized price, status, landed estimate, L1 and last PO; an exceptions sheet; a method sheet." } };
  },

  async draft_clarification(ctx, input) {
    const s = await state(ctx);
    const v = resolveVendor(s, String(input.vendor));
    if (!v) throw new Error(`Unknown vendor "${input.vendor}"`);
    // Same builder as the Clarification emails screen: fixed wording, RFx line data and the vendor's own values only.
    const { payload } = await loadClarifyInputs(ctx.db, ctx.rfxId, v.id);
    const qs = payload.questions.map((q) => ({ issue: q.topic, ask: q.ask, lines: q.lines.length ? q.lines.map((l) => `${l.line_no}${l.you_quoted ? ` (you quoted ${l.you_quoted})` : ""}${l.you_offered ? ` (offered ${l.you_offered})` : ""}`) : ["whole quote"] }));
    return { summary: `${qs.length} questions for ${v.short_code}`, result: { vendor: `${v.short_code} ${v.name}`, open_questions: qs, note: "Built only from this vendor's own exceptions. The full email, with approve and a stubbed send, is under Exceptions, Clarification emails." } };
  },
};

export async function executeTool(ctx: ToolCtx, name: string, input: Record<string, unknown>): Promise<{ content: string; trace: ToolTrace }> {
  const exec = EXEC[name];
  if (!exec) return { content: JSON.stringify({ error: `Unknown tool ${name}` }), trace: { name, input, summary: "unknown tool", ok: false } };
  try {
    if (RFQ_SCOPED.has(name)) {
      const code = (input?.rfq as string | undefined) ?? ctx.focus ?? null;
      if (!code) {
        const rfqs = await allRfqs(ctx.db);
        throw new Error(`Which RFQ? Pass rfq. RFQs: ${rfqs.map((r) => `${r.code} (${r.title}, ${r.status})`).join(", ")}`);
      }
      await switchRfq(ctx, code);
    }
    const out = await exec(ctx, input ?? {});
    return { content: JSON.stringify(out.result), trace: { name, input, ref: out.ref, summary: out.summary, ok: true } };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return { content: JSON.stringify({ error: msg }), trace: { name, input, summary: msg, ok: false } };
  }
}
