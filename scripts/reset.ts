/**
 * npm run db:reset : wipes everything the pipeline derived and puts every vendor file back to queued,
 * so the demo can be replayed. Keeps the RFx, items, vendors, PO history, extraction_cache and llm_usage,
 * which means a replay costs zero tokens when the files have not changed.
 */
import { scriptDb, must, DERIVED_TABLES } from "./db";

async function main() {
  const db = scriptDb();
  for (const t of DERIVED_TABLES) must(await db.from(t).delete().not("id", "is", null), `clear ${t}`);
  // awards were cleared above, so no RFQ is awarded any more
  must(await db.from("rfx").update({ status: "in_progress" }).eq("status", "awarded"), "un-award rfx");
  // questionnaire documents uploaded on AerSell are for the buyer to look at, not quotes to read
  must(await db.from("vendor_files").update({ status: "queued" }).not("id", "is", null).not("storage_path", "like", "%/aersell_evidence_%"), "requeue vendor_files");
  const cache = await db.from("extraction_cache").select("sha256", { count: "exact", head: true });
  console.log(`Reset done. Derived tables cleared, vendor files queued. Extraction cache kept (${cache.count ?? 0} entries).`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
