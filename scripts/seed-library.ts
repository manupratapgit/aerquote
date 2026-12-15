/** npm run db:seed-library : loads the questionnaire library (upsert by key; buyer-added rows are kept). */
import { scriptDb, must } from "./db";
import { LIBRARY } from "./dataset/library";

export async function seedLibrary() {
  const db = scriptDb();
  must(await db.from("question_library").upsert(LIBRARY.map((q, i) => ({ ...q, sort: i + 1, active: true })), { onConflict: "key" }), "question_library");
  return LIBRARY.length;
}

if (process.argv[1]?.endsWith("seed-library.ts")) {
  seedLibrary().then((n) => console.log(`Question library: ${n} questions loaded.`)).catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
}
