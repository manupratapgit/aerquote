/**
 * npm run demo:clean : undo buyer activity from Phase 5 flows without re-reading any file.
 * Removes approved awards, the outbox, clarification drafts, simulated vendor replies and RFxs created in RFx Studio;
 * puts "asked" exceptions back to open; sets the demo RFx back to In Progress; recomputes. No LLM calls.
 */
import { scriptDb, must } from "./db";
import { recomputeRfx } from "@/lib/pipeline/recompute";

const DEMO = "RFQ-MRO-26-0142";

(async () => {
  const db = scriptDb();
  const rfx = must(await db.from("rfx").select("id").eq("code", DEMO).single(), "rfx")!;
  const extra = must(await db.from("rfx").select("id, code").neq("code", DEMO), "rfx") ?? [];
  if (extra.length) must(await db.from("rfx").delete().in("id", extra.map((r) => r.id)), "delete studio RFxs");
  must(await db.from("awards").delete().not("id", "is", null), "awards");
  must(await db.from("outbox").delete().not("id", "is", null), "outbox");
  const replies = must(await db.from("vendor_files").select("id, storage_path").not("reply_to_draft", "is", null), "replies") ?? [];
  if (replies.length) {
    await db.storage.from("vendor-files").remove(replies.map((r) => r.storage_path));
    must(await db.from("vendor_files").delete().in("id", replies.map((r) => r.id)), "delete replies");
  }
  must(await db.from("clarification_drafts").delete().not("id", "is", null), "drafts");
  must(await db.from("exceptions").update({ status: "open", resolution: null }).eq("rfx_id", rfx.id).in("status", ["sent_to_vendor", "resolved"]), "reopen asked");
  must(await db.from("rfx").update({ status: "in_progress" }).eq("id", rfx.id), "status");
  const s = await recomputeRfx(db, rfx.id);
  console.log(`Cleaned: ${extra.length} studio RFx (${extra.map((r) => r.code).join(", ") || "none"}), ${replies.length} simulated replies. Exceptions: ${s.exceptions.total}.`);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
