import "server-only";
import { db } from "./db";
import { computeRfx } from "@/lib/pipeline/recompute";
import { distinctLeadTimes } from "@/lib/normalize/terms";
import type { QuoteStatus } from "@/lib/normalize/normalize";
import { LABEL, SEVERITY, type ExceptionType } from "@/lib/exceptions/rules";
import { sourceView, type SourcePointer, type SourceView } from "./source";

export interface CompareLineView {
  id: string;
  line_no: number;
  code: string;
  category: string;
  manufacturer: string | null;
  mpn: string | null;
  description: string;
  uom: string;
  annual_qty: number;
  image_path: string | null;
  image_source: string | null;
  last_po: { price: number; vendor: string; date: string } | null;
}

export interface CompareQuoteView {
  vendor_id: string;
  rfx_line_id: string;
  is_alternate: boolean;
  unit_price_inr_ex_gst: number | null;
  landed_unit_price_inr: number | null;
  status: QuoteStatus;
  offered_brand: string | null;
  open: { red: number; amber: number; info: number };
  outlier: boolean;
  held: boolean;
}

export interface CompareVendorView {
  id: string;
  short_code: string;
  name: string;
  replied: boolean;
  gate: "pass" | "fail" | "unknown";
  gateReasons: string[];
  leadTime: string | null;
  payment: string | null;
  open: { red: number; amber: number; info: number };
  vendorLevel: { type: string; label: string; severity: string; message: string }[];
}

export interface ExceptionRow {
  id: string;
  vendor_id: string | null;
  rfx_line_id: string | null;
  type: ExceptionType;
  severity: "red" | "amber" | "info";
  message: string;
  suggested_action: string | null;
  status: string;
  resolution: Record<string, unknown> | null;
  created_at: string;
}

export async function loadExceptions(rfxId: string): Promise<ExceptionRow[]> {
  const r = await db().from("exceptions").select("id, vendor_id, rfx_line_id, type, severity, message, suggested_action, status, resolution, created_at").eq("rfx_id", rfxId);
  if (r.error) throw new Error(r.error.message);
  return (r.data ?? []) as ExceptionRow[];
}

/** Header pill: open exceptions by severity. */
export async function exceptionCounts(rfxId: string) {
  const r = await db().from("exceptions").select("severity").eq("rfx_id", rfxId).eq("status", "open");
  const rows = r.data ?? [];
  return { red: rows.filter((x) => x.severity === "red").length, amber: rows.filter((x) => x.severity === "amber").length, info: rows.filter((x) => x.severity === "info").length, total: rows.length };
}

const zero = () => ({ red: 0, amber: 0, info: 0 });

export async function loadCompare(rfxId: string) {
  const [s, exceptions, itemsRes] = await Promise.all([
    computeRfx(db(), rfxId),
    loadExceptions(rfxId),
    db().from("rfx_lines").select("id, items(description, image_path, image_source)").eq("rfx_id", rfxId),
  ]);
  const meta = new Map((itemsRes.data ?? []).map((r) => [r.id, r.items as unknown as { description: string; image_path: string | null; image_source: string | null }]));
  const lines: CompareLineView[] = s.lines.map((l) => ({
    id: l.id, line_no: l.line_no, code: l.code, category: l.category, manufacturer: l.manufacturer, mpn: l.mpn,
    description: meta.get(l.id)?.description ?? "", uom: l.uom_requested, annual_qty: l.annual_qty,
    image_path: meta.get(l.id)?.image_path ?? null, image_source: meta.get(l.id)?.image_source ?? null,
    last_po: l.last_po ? { price: l.last_po.unit_price_inr, vendor: l.last_po.vendor_name, date: l.last_po.po_date } : null,
  }));

  const open = exceptions.filter((e) => e.status === "open");
  const cellOpen = new Map<string, ReturnType<typeof zero>>();
  const outliers = new Set<string>();
  for (const e of open) {
    if (!e.rfx_line_id || !e.vendor_id) continue;
    const k = `${e.vendor_id}|${e.rfx_line_id}`;
    const c = cellOpen.get(k) ?? zero();
    c[e.severity]++;
    cellOpen.set(k, c);
    if (e.type === "price_outlier") outliers.add(k);
  }
  // An outlier asked of the vendor stays held out until the reply clears it or the buyer decides.
  for (const e of exceptions) if (e.type === "price_outlier" && e.status === "sent_to_vendor" && e.vendor_id && e.rfx_line_id) outliers.add(`${e.vendor_id}|${e.rfx_line_id}`);

  const quotes: CompareQuoteView[] = s.quotes.map((q) => {
    const k = `${q.vendor_id}|${q.rfx_line_id}`;
    return {
      vendor_id: q.vendor_id, rfx_line_id: q.rfx_line_id, is_alternate: q.is_alternate, unit_price_inr_ex_gst: q.unit_price_inr_ex_gst,
      landed_unit_price_inr: q.landed_unit_price_inr, status: q.status, offered_brand: q.offered_brand,
      open: cellOpen.get(k) ?? zero(), outlier: !q.is_alternate && outliers.has(k), held: !q.is_alternate && outliers.has(k),
    };
  });

  const replied = new Set(s.quotes.map((q) => q.vendor_id));
  const vendors: CompareVendorView[] = s.vendors.map((v) => {
    const f = s.facts[v.id];
    const leads = f ? distinctLeadTimes(f) : [];
    const mine = open.filter((e) => e.vendor_id === v.id);
    const o = zero();
    for (const e of mine) o[e.severity]++;
    return {
      id: v.id, short_code: v.short_code, name: v.name, replied: replied.has(v.id),
      gate: s.gates[v.id]?.overall ?? "unknown", gateReasons: s.gates[v.id]?.reasons ?? [],
      leadTime: leads.length ? `${leads.join(" / ")} days` : null, payment: f?.paymentText ?? null, open: o,
      vendorLevel: mine.filter((e) => !e.rfx_line_id).map((e) => ({ type: e.type, label: LABEL[e.type], severity: e.severity, message: e.message })),
    };
  });

  return { lines, quotes, vendors, params: s.params };
}

export interface CellDetail {
  line: { code: string; description: string; uom: string; annual_qty: number; manufacturer: string | null; mpn: string | null; image_path: string | null; image_source: string | null };
  vendor: { short_code: string; name: string };
  quote: {
    unit_price_inr_ex_gst: number | null; landed_unit_price_inr: number | null; line_total_inr: number | null; status: QuoteStatus; is_alternate: boolean;
    lead_time_days: number | null; offered_brand: string | null; confidence: number | null;
    steps: string[]; notes: string[]; landed_steps: string[]; inputs: Record<string, unknown>;
  } | null;
  sources: { raw: string; confidence: number | null; reason: string | null; view: SourceView }[];
  exceptions: (ExceptionRow & { label: string })[];
  audit: { at: string; actor: string; action: string; reason: string | null; after: unknown }[];
}

export async function loadCellDetail(rfxId: string, vendorId: string, lineId: string, isAlt: boolean): Promise<CellDetail | null> {
  const [lineR, vendorR, quoteR, exR] = await Promise.all([
    db().from("rfx_lines").select("uom_requested, annual_qty, items(buyer_item_code, description, manufacturer, mpn, image_path, image_source)").eq("id", lineId).single(),
    db().from("vendors").select("short_code, name").eq("id", vendorId).single(),
    db().from("normalized_quotes").select("*").eq("vendor_id", vendorId).eq("rfx_line_id", lineId).eq("is_alternate", isAlt).maybeSingle(),
    db().from("exceptions").select("id, vendor_id, rfx_line_id, type, severity, message, suggested_action, status, resolution, created_at").eq("rfx_id", rfxId).eq("vendor_id", vendorId).eq("rfx_line_id", lineId),
  ]);
  if (!lineR.data || !vendorR.data) return null;
  const it = lineR.data.items as unknown as { buyer_item_code: string; description: string; manufacturer: string | null; mpn: string | null; image_path: string | null; image_source: string | null };
  const q = quoteR.data;
  const conv = (q?.conversion ?? {}) as { steps?: string[]; notes?: string[]; landed_steps?: string[]; inputs?: Record<string, unknown>; offered_brand?: string | null; confidence?: number | null };

  const ids: string[] = q?.source_item_ids ?? [];
  const srcR = ids.length
    ? await db().from("extracted_items").select("id, raw_description, raw_price, raw_currency, raw_uom, confidence, reason, source, vendor_files(file_name, mime, storage_path)").in("id", ids)
    : { data: [] as never[] };
  type SrcRow = { raw_description: string | null; raw_price: number | null; raw_currency: string | null; raw_uom: string | null; confidence: number | null; reason: string | null; source: SourcePointer; vendor_files: { file_name: string; mime: string | null; storage_path: string } };
  const sources = await Promise.all(
    ((srcR.data ?? []) as unknown as SrcRow[]).map(async (s) => ({
      raw: [s.raw_description, s.raw_price != null ? `${s.raw_currency ?? ""} ${s.raw_price} per ${s.raw_uom ?? "unit"}` : null].filter(Boolean).join(" · "),
      confidence: s.confidence == null ? null : Number(s.confidence),
      reason: s.reason,
      view: await sourceView(s.vendor_files, s.source),
    })),
  );

  const exceptions = ((exR.data ?? []) as ExceptionRow[]).map((e) => ({ ...e, label: LABEL[e.type] ?? e.type, severity: e.severity ?? SEVERITY[e.type] }));
  const exIds = exceptions.map((e) => e.id);
  const auditR = exIds.length
    ? await db().from("audit_log").select("at, actor, action, reason, after").in("entity_id", exIds).order("at", { ascending: false }).limit(20)
    : { data: [] };

  return {
    line: { code: it.buyer_item_code, description: it.description, uom: lineR.data.uom_requested, annual_qty: Number(lineR.data.annual_qty), manufacturer: it.manufacturer, mpn: it.mpn, image_path: it.image_path, image_source: it.image_source },
    vendor: vendorR.data,
    quote: q
      ? {
          unit_price_inr_ex_gst: q.unit_price_inr_ex_gst == null ? null : Number(q.unit_price_inr_ex_gst),
          landed_unit_price_inr: q.landed_unit_price_inr == null ? null : Number(q.landed_unit_price_inr),
          line_total_inr: q.line_total_inr == null ? null : Number(q.line_total_inr),
          status: q.status, is_alternate: q.is_alternate, lead_time_days: q.lead_time_days, offered_brand: conv.offered_brand ?? null,
          confidence: conv.confidence ?? null, steps: conv.steps ?? [], notes: conv.notes ?? [], landed_steps: conv.landed_steps ?? [], inputs: conv.inputs ?? {},
        }
      : null,
    sources,
    exceptions,
    audit: (auditR.data ?? []) as CellDetail["audit"],
  };
}
