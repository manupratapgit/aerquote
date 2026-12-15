/**
 * Reset demo: puts the demo RFx back to the state right after its vendor files were read, without reading any file
 * again (zero tokens). Used by the Settings menu and by `npm run demo:clean`.
 *
 * Undone: RFxs created in Studio, awards, outbox, clarification drafts, simulated replies and uploaded files, every
 * exception decision (accepted, edited, ignored, asked, resolved), buyer-saved scenarios, Analyst chats,
 * landed-cost estimate edits and the RFx status.
 * Vendor profiles go back to the seed.
 * Kept: vendor files and what was read from them, line mappings, item master, PO history, the extraction and answer
 * caches, LLM usage and the audit log (the reset itself is logged).
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { recomputeRfx } from "@/lib/pipeline/recompute";
import { seedProfiles } from "@/lib/sell/profile-seed";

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
    // answers a reply replaced go back to what the original files said; answers only the added files gave are removed
    const fromAdded = (await must(db.from("questionnaire_answers").select("id, vendor_id, question_id, source").in("source->>vendor_file_id", ids), "answers from added files")) ?? [];
    for (const a of fromAdded) {
      let prev = (a.source as { supersedes?: Record<string, unknown> } | null)?.supersedes;
      while (prev && ids.includes(((prev.source as { vendor_file_id?: string } | null)?.vendor_file_id) ?? "")) prev = (prev.source as { supersedes?: Record<string, unknown> }).supersedes;
      if (prev) await must(db.from("questionnaire_answers").update({ answer_text: prev.answer_text, answer_value: prev.answer_value, evidence_file: prev.evidence_file, status: prev.status, source: prev.source }).eq("id", a.id), "restore answer");
      else await must(db.from("questionnaire_answers").delete().eq("id", a.id), "remove answer");
    }
    await must(db.from("vendor_files").delete().in("id", ids), "added files");
  }
  // AerSell form answers and drafts: back to what the vendor's files said, or removed
  const formRows = (await must(db.from("questionnaire_answers").select("id, source").or("source->>kind.eq.aersell,source->>kind.eq.aersell_draft,source->aersell_draft.not.is.null"), "AerSell answers")) ?? [];
  for (const a of formRows) {
    const src = (a.source ?? {}) as { kind?: string; supersedes?: Record<string, unknown>; aersell_draft?: unknown };
    if (src.kind !== "aersell" && src.kind !== "aersell_draft") {
      const { aersell_draft: _d, ...rest } = src;
      void _d;
      await must(db.from("questionnaire_answers").update({ source: rest }).eq("id", a.id), "drop draft");
      continue;
    }
    let prev = src.supersedes;
    while (prev && ["aersell", "aersell_draft"].includes(String((prev.source as { kind?: string } | null)?.kind))) prev = (prev.source as { supersedes?: Record<string, unknown> }).supersedes;
    if (prev) await must(db.from("questionnaire_answers").update({ answer_text: prev.answer_text, answer_value: prev.answer_value, evidence_file: prev.evidence_file, status: prev.status, source: prev.source }).eq("id", a.id), "restore answer");
    else await must(db.from("questionnaire_answers").delete().eq("id", a.id), "remove answer");
  }
  if (extra.length) await must(db.from("rfx").delete().in("id", extra.map((r) => r.id)), "studio RFxs");
  // award and regret letter files (their rows go with the awards)
  const letterPaths = ((await must(db.from("award_letters").select("storage_path"), "award letters")) ?? []).flatMap((l) => [l.storage_path, `${l.storage_path}.json`]);
  if (letterPaths.length) await db.storage.from("award-letters").remove(letterPaths);
  await must(db.from("awards").delete().not("id", "is", null), "awards");
  await must(db.from("outbox").delete().not("id", "is", null), "outbox");
  await must(db.from("clarification_drafts").delete().not("id", "is", null), "clarification drafts");
  const reopened = (await must(db.from("exceptions").update({ status: "open", resolution: null }).eq("rfx_id", rfx.id).neq("status", "open").select("id"), "reopen exceptions")) ?? [];
  await must(db.from("scenarios").delete().eq("rfx_id", rfx.id).eq("created_by", "buyer"), "buyer scenarios");
  await must(db.from("chat_messages").delete().not("id", "is", null), "chats");
  const terms = { ...((rfx.terms as Record<string, unknown>) ?? {}) };
  delete terms.landed_estimates;
  await must(db.from("rfx").update({ status: "in_progress", terms }).eq("id", rfx.id), "rfx status");
  // vendor profiles back to the seed (AerSell answers to company questions update them)
  await seedProfiles(db).catch((e) => console.warn(`Reset demo, vendor profiles: ${e instanceof Error ? e.message : e}`));
  const s = await recomputeRfx(db, rfx.id);
  await db.from("audit_log").insert({ actor: "buyer", action: "demo_reset", entity: "rfx", entity_id: rfx.id, after: { removed_rfx: extra.map((r) => r.code), removed_files: files.length, reopened: reopened.length } });
  return { removedRfx: extra.map((r) => r.code), removedFiles: files.length, reopened: reopened.length, exceptions: s.exceptions.total };
}
