/** npm run fixtures: saves the latest extraction per demo file to data/fixtures/ so tests never call the API. */
import fs from "node:fs";
import { scriptDb } from "./db";

(async () => {
  const db = scriptDb();
  fs.mkdirSync("data/fixtures", { recursive: true });
  const files = (await db.from("vendor_files").select("id, file_name")).data ?? [];
  for (const f of files) {
    const run = (await db.from("extraction_runs").select("raw_json, model, prompt_version").eq("vendor_file_id", f.id).eq("status", "extracted").order("created_at", { ascending: false }).limit(1)).data?.[0];
    if (!run?.raw_json) continue;
    const name = f.file_name.replace(/\.[^.]+$/, "");
    fs.writeFileSync(`data/fixtures/${name}.extract.json`, JSON.stringify(run.raw_json, null, 2) + "\n");
    console.log(`saved data/fixtures/${name}.extract.json (${run.model}, ${run.prompt_version})`);
  }
})();
