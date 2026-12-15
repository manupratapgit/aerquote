/**
 * One way in for a vendor file, whoever brings it (buyer upload, simulated reply, AerSell): store it as the
 * vendor's next version, log it, and run it through ingestion (free pre-checks, then cache or one Claude call).
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { sha256 } from "@/lib/llm/cache";
import { ingestFile, type IngestResult } from "./ingest";

export interface StoreArgs {
  rfxId: string;
  vendorId: string;
  bytes: Buffer;
  fileName: string;
  mime: string | null;
  channel: "email" | "whatsapp" | "upload" | "aersell";
  draftId?: string | null;
  actor: "buyer" | "vendor";
}

export async function storeAndIngest(db: SupabaseClient, a: StoreArgs): Promise<{ ok: true; version: number; fileId: string; result: IngestResult } | { ok: false; error: string }> {
  const [rfx, vendor, files] = await Promise.all([
    db.from("rfx").select("code").eq("id", a.rfxId).single(),
    db.from("vendors").select("short_code").eq("id", a.vendorId).single(),
    db.from("vendor_files").select("version").eq("rfx_id", a.rfxId).eq("vendor_id", a.vendorId),
  ]);
  if (rfx.error || vendor.error) return { ok: false, error: "RFx or vendor not found" };
  const version = (files.data ?? []).length ? Math.max(...(files.data ?? []).map((f) => f.version)) + 1 : 1;
  const safe = a.fileName.replace(/[^\w.\- ]+/g, "_").slice(-120) || "reply.txt";
  const storage_path = `${rfx.data.code}/${vendor.data.short_code}/${a.channel}_v${version}_${safe}`;
  const up = await db.storage.from("vendor-files").upload(storage_path, a.bytes, { contentType: a.mime || "application/octet-stream", upsert: true });
  if (up.error) return { ok: false, error: `Upload failed: ${up.error.message}` };
  const ins = await db
    .from("vendor_files")
    .insert({ vendor_id: a.vendorId, rfx_id: a.rfxId, storage_path, file_name: safe, mime: a.mime, sha256: sha256(a.bytes), version, channel: a.channel, reply_to_draft: a.draftId ?? null, status: "queued" })
    .select("id")
    .single();
  if (ins.error) return { ok: false, error: ins.error.message };
  await db.from("audit_log").insert({ actor: a.actor, action: a.channel === "aersell" ? "vendor_reply_aersell" : a.draftId ? "vendor_reply_received" : "file_uploaded", entity: "vendor_files", entity_id: ins.data.id, after: { file: safe, version, bytes: a.bytes.length, draft: a.draftId ?? null } });
  const result = await ingestFile(db, ins.data.id);
  return { ok: true, version, fileId: ins.data.id, result };
}
