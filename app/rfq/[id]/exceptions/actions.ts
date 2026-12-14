"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/server/db";
import { recomputeRfx } from "@/lib/pipeline/recompute";
import { loadCellDetail, type CellDetail } from "@/lib/server/compare";

type Result = { ok: true } | { ok: false; error: string };

async function rfxId(code: string) {
  const r = (await db().from("rfx").select("id").eq("code", code).single()).data;
  if (!r) throw new Error("RFx not found");
  return r.id as string;
}

/** Which normalized row an exception's decision applies to (alternate offers live in their own row). */
async function isAltRow(ex: { vendor_id: string | null; rfx_line_id: string | null; type: string }) {
  if (ex.type.startsWith("alternate_")) return true;
  if (!ex.vendor_id || !ex.rfx_line_id) return false;
  const rows = (await db().from("normalized_quotes").select("is_alternate").eq("vendor_id", ex.vendor_id).eq("rfx_line_id", ex.rfx_line_id)).data ?? [];
  return rows.length > 0 && rows.every((r) => r.is_alternate);
}

async function decide(rfqCode: string, id: string, status: string, resolution: Record<string, unknown>, action: string, reason: string | null): Promise<Result> {
  const before = (await db().from("exceptions").select("id, vendor_id, rfx_line_id, type, status, resolution").eq("id", id).single()).data;
  if (!before) return { ok: false, error: "Exception not found" };
  const res = status === "open" ? null : { ...resolution, is_alternate: await isAltRow(before), reason, at: new Date().toISOString() };
  const up = await db().from("exceptions").update({ status, resolution: res }).eq("id", id);
  if (up.error) return { ok: false, error: up.error.message };
  await db().from("audit_log").insert({ actor: "buyer", action, entity: "exceptions", entity_id: id, before: { status: before.status, resolution: before.resolution }, after: { status, resolution: res }, reason });
  await recomputeRfx(db(), await rfxId(rfqCode));
  revalidatePath(`/rfq/${rfqCode}`, "layout");
  return { ok: true };
}

export async function acceptException(rfqCode: string, id: string, reason?: string) {
  return decide(rfqCode, id, "accepted", {}, "exception_accepted", reason?.trim() || null);
}

export async function editExceptionValue(rfqCode: string, id: string, unitPrice: number, reason: string): Promise<Result> {
  if (!Number.isFinite(unitPrice) || unitPrice <= 0) return { ok: false, error: "Enter a price above zero, in INR ex-GST per RFx unit." };
  if (!reason?.trim()) return { ok: false, error: "Say where the value comes from." };
  return decide(rfqCode, id, "edited", { unit_price_inr: unitPrice }, "exception_value_edited", reason.trim());
}

/** Marks the exception for the vendor clarification draft (drafts are built in Phase 5; sending is stubbed). */
export async function askVendor(rfqCode: string, id: string) {
  return decide(rfqCode, id, "sent_to_vendor", {}, "exception_ask_vendor", null);
}

export async function ignoreException(rfqCode: string, id: string, reason: string): Promise<Result> {
  if (!reason?.trim()) return { ok: false, error: "A reason is required to ignore an exception." };
  return decide(rfqCode, id, "ignored", {}, "exception_ignored", reason.trim());
}

export async function reopenException(rfqCode: string, id: string) {
  return decide(rfqCode, id, "open", {}, "exception_reopened", null);
}

export async function getCellDetail(rfqCode: string, vendorId: string, lineId: string, isAlt: boolean): Promise<CellDetail | null> {
  return loadCellDetail(await rfxId(rfqCode), vendorId, lineId, isAlt);
}

export async function setLandedEstimates(rfqCode: string, dutyPct: number, freightPct: number): Promise<Result> {
  if (![dutyPct, freightPct].every((x) => Number.isFinite(x) && x >= 0 && x <= 100)) return { ok: false, error: "Use percentages between 0 and 100." };
  const r = (await db().from("rfx").select("id, terms").eq("code", rfqCode).single()).data;
  if (!r) return { ok: false, error: "RFx not found" };
  const before = (r.terms as Record<string, unknown>)?.landed_estimates ?? null;
  const after = { duty_pct: dutyPct, freight_pct: freightPct };
  await db().from("rfx").update({ terms: { ...(r.terms as object), landed_estimates: after } }).eq("id", r.id);
  await db().from("audit_log").insert({ actor: "buyer", action: "landed_estimates_changed", entity: "rfx", entity_id: r.id, before, after });
  await recomputeRfx(db(), r.id);
  revalidatePath(`/rfq/${rfqCode}`, "layout");
  return { ok: true };
}
