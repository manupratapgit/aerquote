/**
 * "Simulate vendor reply": the buyer pastes the vendor's answer. It is stored as the vendor's next file version
 * (channel email, linked to the clarification) and runs through the same ingestion as every other file.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { storeAndIngest } from "@/lib/ingest/store";

export async function ingestReply(db: SupabaseClient, rfxId: string, vendorId: string, text: string, draftId: string | null) {
  const vendor = (await db.from("vendors").select("short_code").eq("id", vendorId).single()).data;
  const r = await storeAndIngest(db, { rfxId, vendorId, bytes: Buffer.from(text.trim() + "\n", "utf8"), fileName: `${vendor?.short_code ?? "vendor"}_reply.txt`, mime: "text/plain", channel: "email", draftId, actor: "vendor" });
  if (!r.ok) return { ok: false as const, error: r.error };
  const res = r.result;
  if (res.status !== "extracted") return { ok: false as const, error: `Saved as version ${r.version}, but it was not read: ${res.error ?? res.status}. It is in the Quote Inbox for review.` };
  return { ok: true as const, note: `Read as version ${r.version}${res.from_cache ? " (cached)" : ""}: ${res.items} items, ${res.terms} terms, ${res.answers} answers. Exceptions recomputed.` };
}
