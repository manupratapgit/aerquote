"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/server/db";
import { recomputeRfx } from "@/lib/pipeline/recompute";
import { storeAndIngest } from "@/lib/ingest/store";
import { friendlyError } from "@/lib/llm/errors";
import { exactMatchIds, groupItems } from "@/lib/inbox/review";
import { loadVendorReview } from "@/lib/server/inbox";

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

export async function confirmMapping(rfqCode: string, vendor: string, mappingId: string, remember = true) {
  const before = (await db().from("line_mappings").select("*").eq("id", mappingId).single()).data;
  if (!before) return;
  await db().from("line_mappings").update({ status: "confirmed" }).eq("id", mappingId);
  if (remember) await saveAlias(before.extracted_item_id, before.rfx_line_id);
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
export async function assignLine(rfqCode: string, vendor: string, extractedItemId: string, rfxLineId: string, remember = true) {
  if (!rfxLineId) return;
  const open = (await db().from("line_mappings").select("id, rfx_line_id, status").eq("extracted_item_id", extractedItemId).in("status", ["auto", "needs_review"])).data ?? [];
  if (open.length) await db().from("line_mappings").update({ status: "rejected" }).in("id", open.map((o) => o.id));
  const ins = await db()
    .from("line_mappings")
    .insert({ extracted_item_id: extractedItemId, rfx_line_id: rfxLineId, method: "buyer", score: 1, status: "confirmed", approved_alternate: false })
    .select("id")
    .single();
  if (remember) await saveAlias(extractedItemId, rfxLineId);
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

/**
 * Buyer uploads a vendor file (channel "upload"). It becomes that vendor's next version and goes through the same
 * pipeline: free pre-checks first, then cache or one Claude call. Bad files stay listed with the reason.
 */
export async function uploadVendorFile(rfqCode: string, form: FormData): Promise<{ ok: boolean; status?: string; message: string }> {
  const vendorId = String(form.get("vendor_id") ?? "");
  const file = form.get("file");
  if (!vendorId) return { ok: false, message: "Pick the vendor this file is from." };
  if (!(file instanceof File) || !file.name) return { ok: false, message: "Choose a file." };
  const rfx = (await db().from("rfx").select("id").eq("code", rfqCode).single()).data;
  if (!rfx) return { ok: false, message: "RFx not found." };
  let r;
  try {
    r = await storeAndIngest(db(), { rfxId: rfx.id, vendorId, bytes: Buffer.from(await file.arrayBuffer()), fileName: file.name, mime: file.type || null, channel: "upload", actor: "buyer" });
  } catch (e) {
    revalidatePath(`/rfq/${rfqCode}`, "layout");
    return { ok: false, status: "failed", message: `Saved, but reading failed: ${friendlyError(e).message}` };
  }
  revalidatePath(`/rfq/${rfqCode}`, "layout");
  if (!r.ok) return { ok: false, message: r.error };
  const res = r.result;
  if (res.status === "extracted") return { ok: true, status: res.status, message: `Read ${file.name}${res.from_cache ? " (cached)" : ""}: ${res.items} entries, ${res.terms} terms, ${res.answers} answers.` };
  return { ok: false, status: res.status, message: res.error ?? "The file needs review." };
}

/** Remove an uploaded or unreadable file and everything read from it. Seeded vendor replies cannot be removed here. */
export async function removeVendorFile(rfqCode: string, fileId: string): Promise<{ ok: boolean; message: string }> {
  const f = (await db().from("vendor_files").select("id, rfx_id, storage_path, file_name, channel, status, reply_to_draft").eq("id", fileId).single()).data;
  if (!f) return { ok: false, message: "File not found." };
  if (f.channel !== "upload" && f.channel !== "aersell" && !f.reply_to_draft) return { ok: false, message: "Original vendor replies can't be removed; use Reset demo instead." };
  await db().storage.from("vendor-files").remove([f.storage_path]);
  await db().from("questionnaire_answers").delete().eq("source->>vendor_file_id", f.id);
  await db().from("vendor_files").delete().eq("id", f.id);
  await db().from("audit_log").insert({ actor: "buyer", action: "file_removed", entity: "vendor_files", entity_id: f.id, before: { file: f.file_name, status: f.status } });
  await recomputeRfx(db(), f.rfx_id);
  revalidatePath(`/rfq/${rfqCode}`, "layout");
  return { ok: true, message: `Removed ${f.file_name}.` };
}

const rfxId = async (rfqCode: string) => (await db().from("rfx").select("id").eq("code", rfqCode).single()).data;

/**
 * Confirm all exact matches: automatic buyer-code, alias and full part-number matches in the Matched group. The
 * set is worked out here from the database, never taken from the page, so a row that needs review is never touched.
 * One audit entry per confirmed row.
 */
export async function confirmExactMatches(rfqCode: string, vendor: string): Promise<{ confirmed: number }> {
  const r = await rfxId(rfqCode);
  if (!r) return { confirmed: 0 };
  const data = await loadVendorReview(r.id, vendor);
  if (!data) return { confirmed: 0 };
  const ids = exactMatchIds(groupItems(data.items, data.lines, data.quotes));
  if (!ids.length) return { confirmed: 0 };
  const upd = await db().from("line_mappings").update({ status: "confirmed" }).in("id", ids).eq("status", "auto");
  if (upd.error) throw new Error(upd.error.message);
  await db().from("audit_log").insert(ids.map((id) => ({ actor: "buyer", action: "mapping_confirmed", entity: "line_mappings", entity_id: id, before: { status: "auto" }, after: { status: "confirmed" }, reason: "Confirm all exact matches" })));
  await refresh(rfqCode);
  return { confirmed: ids.length };
}

