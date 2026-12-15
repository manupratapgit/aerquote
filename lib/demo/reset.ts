/**
 * Reset demo: puts the demo RFx back to the state right after its vendor files were read, without reading any file
 * again (zero tokens). Used by the Settings menu and by `npm run demo:clean`.
 *
 * Undone: RFxs created in Studio, awards, outbox, clarification drafts, simulated replies and uploaded files, every
 * exception decision (accepted, edited, ignored, asked, resolved), buyer-saved scenarios, Analyst chats,
 * landed-cost estimate edits and the RFx status.
 * Kept: vendor files and what was read from them, line mappings, item master, PO history, the extraction and answer
 * caches, LLM usage and the audit log (the reset itself is logged).
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { recomputeRfx } from "@/lib/pipeline/recompute";

export const DEMO_RFX = "RFQ-MRO-26-0142";

async function must<T>(p: PromiseLike<{ data: T; error: { message: string } | null }>, what: string): Promise<T> {
  const r = await p;
  if (r.error) throw new Error(`${what}: ${r.error.message}`);
  return r.data;
}

export async function resetDemo(db: SupabaseClient) {
  const rfx = await must(db.from("rfx").select("id, terms").eq("code", DEMO_RFX).single(), "rfx");
  if (!rfx) throw new Error(`${DEMO_RFX} not found; run npm run db:seed`);
  const extra = (await must(db.from("rfx").select("id, code").neq("code", DEMO_RFX), "rfx")) ?? [];
  // files that are not original vendor replies: buyer uploads and simulated replies, in any RFx
  const added = (await must(db.from("vendor_files").select("id, storage_path").or("channel.eq.upload,channel.eq.aersell,reply_to_draft.not.is.null"), "added files")) ?? [];
  const extraFiles = extra.length ? (await must(db.from("vendor_files").select("id, storage_path").in("rfx_id", extra.map((r) => r.id)), "studio files")) ?? [] : [];
  const files = [...added, ...extraFiles];
  if (files.length) {
    await db.storage.from("vendor-files").remove(files.map((f) => f.storage_path));
    const ids = files.map((f) => f.id);
    await must(db.from("questionnaire_answers").delete().in("source->>vendor_file_id", ids), "answers from added files");
    await must(db.from("vendor_files").delete().in("id", ids), "added files");
  }
  if (extra.length) await must(db.from("rfx").delete().in("id", extra.map((r) => r.id)), "studio RFxs");
  await must(db.from("awards").delete().not("id", "is", null), "awards");
  await must(db.from("outbox").delete().not("id", "is", null), "outbox");
  await must(db.from("clarification_drafts").delete().not("id", "is", null), "clarification drafts");
  const reopened = (await must(db.from("exceptions").update({ status: "open", resolution: null }).eq("rfx_id", rfx.id).neq("status", "open").select("id"), "reopen exceptions")) ?? [];
  await must(db.from("scenarios").delete().eq("rfx_id", rfx.id).eq("created_by", "buyer"), "buyer scenarios");
  await must(db.from("chat_messages").delete().not("id", "is", null), "chats");
  const terms = { ...((rfx.terms as Record<string, unknown>) ?? {}) };
  delete terms.landed_estimates;
  await must(db.from("rfx").update({ status: "in_progress", terms }).eq("id", rfx.id), "rfx status");
  const s = await recomputeRfx(db, rfx.id);
  await db.from("audit_log").insert({ actor: "buyer", action: "demo_reset", entity: "rfx", entity_id: rfx.id, after: { removed_rfx: extra.map((r) => r.code), removed_files: files.length, reopened: reopened.length } });
  return { removedRfx: extra.map((r) => r.code), removedFiles: files.length, reopened: reopened.length, exceptions: s.exceptions.total };
}
