/**
 * npm run ingest [-- V5 V2 ... | --live]
 * Ingests the demo RFx's vendor files (all, or the named vendors) through the same pipeline the Quote Inbox uses.
 * cache_first by default: a file already read costs zero tokens. --live forces a fresh Claude call.
 */
import { seedProfiles } from "../lib/sell/profile-seed";
import { scriptDb } from "./db";
import { ingestFile } from "@/lib/ingest/ingest";
import { estimateUsd } from "@/lib/llm/pricing";
import { modelFor } from "@/lib/llm/client";

async function main() {
  const args = process.argv.slice(2);
  const live = args.includes("--live");
  const only = args.filter((a) => /^V\d$/.test(a));
  const db = scriptDb();
  const rfx = (await db.from("rfx").select("id").eq("code", "RFQ-MRO-26-0142").single()).data!;
  const files = (await db.from("vendor_files").select("id, file_name, vendors(short_code)").eq("rfx_id", rfx.id).order("received_at")).data ?? [];
  const todo = files.filter((f) => !only.length || only.includes((f.vendors as unknown as { short_code: string }).short_code));

  let totalUsd = 0;
  for (const f of todo) {
    const t0 = Date.now();
    const r = await ingestFile(db, f.id, { live });
    const usd = r.tokens ? estimateUsd([{ model: modelFor("extract"), input_tokens: r.tokens.input, output_tokens: r.tokens.output, cache_read_tokens: r.tokens.cacheRead, cache_write_tokens: r.tokens.cacheWrite }]) : 0;
    totalUsd += usd;
    const m = r.mapping;
    console.log(
      `${r.status.padEnd(12)} ${f.file_name.padEnd(28)} ${r.from_cache ? "CACHED" : "live  "} items=${r.items} terms=${r.terms} answers=${r.answers}` +
        (m ? ` | map auto=${m.auto} review=${m.needs_review} unmapped=${m.unmapped} llm=${m.llm}${m.llm_error ? ` (${m.llm_error})` : ""}` : "") +
        (r.tokens ? ` | in=${r.tokens.input} out=${r.tokens.output} cacheR=${r.tokens.cacheRead} cacheW=${r.tokens.cacheWrite} ~$${usd.toFixed(3)}` : "") +
        ` | ${((Date.now() - t0) / 1000).toFixed(1)}s` +
        (r.error ? `\n             ${r.error}` : ""),
    );
  }
  console.log(`Extraction spend this run ~$${totalUsd.toFixed(3)} (mapping calls are logged in npm run usage).`);
  // the demo vendor profiles are read from V1's and V2's files on the demo RFQ
  console.log(`Vendor profiles: ${await seedProfiles(db)} answers from V1 and V2 files.`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
