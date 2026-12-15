/**
 * "Simulate vendor reply": the buyer pastes the vendor's answer. It is stored as the vendor's next file version
 * (channel email, linked to the clarification) and runs through the same ingestion as every other file.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { sha256 } from "@/lib/llm/cache";
import { ingestFile } from "@/lib/ingest/ingest";

export async function ingestReply(db: SupabaseClient, rfxId: string, vendorId: string, text: string, draftId: string | null) {
  const [rfx, vendor, files] = await Promise.all([
    db.from("rfx").select("code").eq("id", rfxId).single(),
    db.from("vendors").select("short_code").eq("id", vendorId).single(),
    db.from("vendor_files").select("version").eq("rfx_id", rfxId).eq("vendor_id", vendorId),
  ]);
  if (rfx.error || vendor.error) return { ok: false as const, error: "RFx or vendor not found" };
  const version = Math.max(1, ...(files.data ?? []).map((f) => f.version)) + 1;
  const file_name = `${vendor.data.short_code}_reply_v${version}.txt`;
  const bytes = Buffer.from(text.trim() + "\n", "utf8");
  const storage_path = `${rfx.data.code}/${vendor.data.short_code}/${file_name}`;
  const up = await db.storage.from("vendor-files").upload(storage_path, bytes, { contentType: "text/plain", upsert: true });
  if (up.error) return { ok: false as const, error: `Upload failed: ${up.error.message}` };
  const ins = await db
    .from("vendor_files")
    .insert({ vendor_id: vendorId, rfx_id: rfxId, storage_path, file_name, mime: "text/plain", sha256: sha256(bytes), version, channel: "email", reply_to_draft: draftId, status: "queued" })
    .select("id")
    .single();
  if (ins.error) return { ok: false as const, error: ins.error.message };
  await db.from("audit_log").insert({ actor: "vendor", action: "vendor_reply_received", entity: "vendor_files", entity_id: ins.data.id, after: { version, draft: draftId } });
  const res = await ingestFile(db, ins.data.id);
  if (res.status !== "extracted") return { ok: false as const, error: `Saved as version ${version}, but it was not read: ${res.error ?? res.status}. It is in the Quote Inbox for review.` };
  return { ok: true as const, note: `Read as version ${version}${res.from_cache ? " (cached)" : ""}: ${res.items} items, ${res.terms} terms, ${res.answers} answers. Exceptions recomputed.` };
}
