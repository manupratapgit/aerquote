/** npm run dataset: writes every demo file into data/demo/ and the category icons into public/catalog/generic/ */
import fs from "node:fs";
import path from "node:path";
import { writeRfxTemplate, writeV1 } from "./gen-xlsx";
import { writeV2 } from "./gen-pdf";
import { writeV3 } from "./gen-docx";
import { writeV4Image } from "./gen-image";
import { writeEmails, writeIcons } from "./gen-text";
import { buildAnswerKey } from "./answer-key";
import { buildBaseline } from "./baseline";

async function main() {
  const out = path.resolve("data/demo");
  fs.mkdirSync(out, { recursive: true });
  await writeRfxTemplate(out);
  await writeV1(out);
  await writeV2(out);
  await writeV3(out);
  await writeV4Image(out);
  writeEmails(out);
  writeIcons(path.resolve("public/catalog/generic"));
  fs.writeFileSync(path.join(out, "baseline_pos.json"), JSON.stringify(buildBaseline(), null, 2));
  fs.writeFileSync(path.join(out, "answer_key.json"), JSON.stringify(buildAnswerKey(), null, 2));
  for (const f of fs.readdirSync(out).sort()) {
    console.log(`${f.padEnd(42)} ${(fs.statSync(path.join(out, f)).size / 1024).toFixed(1)} KB`);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
