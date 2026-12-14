/** Rebuild normalized quotes, gate results and exceptions for the demo RFx. No LLM calls. Usage: npm run recompute */
import { scriptDb, must } from "./db";
import { recomputeRfx } from "@/lib/pipeline/recompute";

(async () => {
  const db = scriptDb();
  const rfx = must(await db.from("rfx").select("id, code").eq("code", "RFQ-MRO-26-0142").single(), "rfx")!;
  const t = Date.now();
  const s = await recomputeRfx(db, rfx.id);
  console.log(`${rfx.code}: ${s.quotes} normalized quotes; exceptions ${s.exceptions.total} (inserted ${s.exceptions.inserted}, updated ${s.exceptions.updated}, removed ${s.exceptions.removed}) in ${Date.now() - t} ms`);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
