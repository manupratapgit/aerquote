"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/server/db";
import { recomputeRfx } from "@/lib/pipeline/recompute";

/** Mapping changes move prices between lines: rebuild normalized quotes and exceptions, then refresh every tab. */
async function refresh(rfqCode: string) {
  const rfx = (await db().from("rfx").select("id").eq("code", rfqCode).single()).data;
  if (rfx) await recomputeRfx(db(), rfx.id);
  revalidatePath(`/rfq/${rfqCode}`, "layout");
}

async function saveAlias(extractedItemId: string, rfxLineId: string) {
  const it = (await db().from("extracted_items").select("vendor_id, scope, bundle_components, raw_item_code, raw_description").eq("id", extractedItemId).single()).data;
  // group statements and bundles are not reusable names for one item
  if (!it || it.scope === "group" || (it.bundle_components ?? []).length > 1) return;
  const line = (await db().from("rfx_lines").select("item_id").eq("id", rfxLineId).single()).data;
  if (!line) return;
  const existing = (await db().from("item_aliases").select("alias_code, alias_text").eq("vendor_id", it.vendor_id).eq("item_id", line.item_id)).data ?? [];
  if (existing.some((a) => (it.raw_item_code && a.alias_code === it.raw_item_code) || a.alias_text === it.raw_description)) return;
  await db().from("item_aliases").insert({ item_id: line.item_id, vendor_id: it.vendor_id, alias_code: it.raw_item_code, alias_text: it.raw_description, created_by: "buyer" });
}

async function audit(action: string, entityId: string, before: unknown, after: unknown, reason?: string) {
  await db().from("audit_log").insert({ actor: "buyer", action, entity: "line_mappings", entity_id: entityId, before, after, reason });
}

export async function confirmMapping(rfqCode: string, vendor: string, mappingId: string) {
  const before = (await db().from("line_mappings").select("*").eq("id", mappingId).single()).data;
  if (!before) return;
  await db().from("line_mappings").update({ status: "confirmed" }).eq("id", mappingId);
  await saveAlias(before.extracted_item_id, before.rfx_line_id);
  await audit("mapping_confirmed", mappingId, { status: before.status }, { status: "confirmed" });
  await refresh(rfqCode);
}

export async function rejectMapping(rfqCode: string, vendor: string, mappingId: string) {
  const before = (await db().from("line_mappings").select("*").eq("id", mappingId).single()).data;
  if (!before) return;
  await db().from("line_mappings").update({ status: "rejected" }).eq("id", mappingId);
  await audit("mapping_rejected", mappingId, { status: before.status }, { status: "rejected" });
  await refresh(rfqCode);
}

/** Buyer picks the line by hand: replaces open suggestions for the item with one confirmed mapping. */
export async function assignLine(rfqCode: string, vendor: string, extractedItemId: string, rfxLineId: string) {
  if (!rfxLineId) return;
  const open = (await db().from("line_mappings").select("id, rfx_line_id, status").eq("extracted_item_id", extractedItemId).in("status", ["auto", "needs_review"])).data ?? [];
  if (open.length) await db().from("line_mappings").update({ status: "rejected" }).in("id", open.map((o) => o.id));
  const ins = await db()
    .from("line_mappings")
    .insert({ extracted_item_id: extractedItemId, rfx_line_id: rfxLineId, method: "buyer", score: 1, status: "confirmed", approved_alternate: false })
    .select("id")
    .single();
  await saveAlias(extractedItemId, rfxLineId);
  if (ins.data) await audit("mapping_assigned", ins.data.id, { open: open.map((o) => o.rfx_line_id) }, { rfx_line_id: rfxLineId });
  await refresh(rfqCode);
}

/** Confirm every open suggestion for one entry (a group statement can cover many lines). */
export async function confirmAllForItem(rfqCode: string, vendor: string, extractedItemId: string) {
  const open = (await db().from("line_mappings").select("id, rfx_line_id").eq("extracted_item_id", extractedItemId).eq("status", "needs_review")).data ?? [];
  if (!open.length) return;
  await db().from("line_mappings").update({ status: "confirmed" }).in("id", open.map((o) => o.id));
  await db().from("audit_log").insert({ actor: "buyer", action: "mapping_confirmed_all", entity: "extracted_items", entity_id: extractedItemId, before: { status: "needs_review" }, after: { status: "confirmed", lines: open.length } });
  await refresh(rfqCode);
}
