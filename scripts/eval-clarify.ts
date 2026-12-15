/**
 * Confidentiality check on the real demo data: builds each vendor's clarification email and runs the leak check
 * against every other vendor's names, codes and prices. Uses cached or live LLM_LIGHT drafts; with --template, no LLM.
 * Writes docs/CLARIFY_REPORT.md. Usage: npm run eval:clarify [-- --template] [-- --save]
 */
import fs from "node:fs";
import { scriptDb, must } from "./db";
import { loadClarifyInputs, writeEmail, missingLines, generateDraft } from "@/lib/clarify/draft";
import { findLeaks, renderTemplate } from "@/lib/clarify/build";

(async () => {
  const db = scriptDb();
  const template = process.argv.includes("--template");
  const save = process.argv.includes("--save");
  const rfx = must(await db.from("rfx").select("id, code").eq("code", "RFQ-MRO-26-0142").single(), "rfx")!;
  const vendors = must(await db.from("vendors").select("id, short_code, name").order("short_code"), "vendors")!;
  const rows: string[] = [];
  let fails = 0;
  for (const v of vendors) {
    const { payload, leak } = await loadClarifyInputs(db, rfx.id, v.id);
    if (!payload.questions.length) {
      rows.push(`| ${v.short_code} | 0 | n/a | n/a | pass | nothing open |`);
      continue;
    }
    const tpl = renderTemplate(payload);
    const tplLeaks = findLeaks(`${tpl.subject}\n${tpl.body}`, leak);
    const out = await writeEmail(db, payload, leak, { useLlm: !template });
    const leaks = findLeaks(`${out.subject}\n${out.body}`, leak);
    const missing = missingLines(out.body, payload);
    const pass = leaks.length === 0 && tplLeaks.length === 0 && missing.length === 0;
    if (!pass) fails++;
    const lines = payload.questions.reduce((s, q) => s + q.lines.length, 0);
    rows.push(`| ${v.short_code} | ${payload.questions.length} (${lines} lines) | ${out.generated_by}${out.guard.from_cache ? " (cached)" : ""} | ${leaks.length + tplLeaks.length} | ${pass ? "pass" : "FAIL"} | ${out.guard.fallback_reason ?? ""}${leaks.length ? ` leaks: ${leaks.map((l) => l.text).join(", ")}` : ""} |`);
    console.log(`${v.short_code}: ${payload.questions.length} questions, ${lines} lines, ${out.generated_by}, leaks ${leaks.length}/${tplLeaks.length}, missing ${missing.length}${out.guard.fallback_reason ? ` (${out.guard.fallback_reason.slice(0, 90)})` : ""}`);
    if (save) await generateDraft(db, rfx.id, v.id, { useLlm: !template });
  }
  const md = [
    "# Clarification confidentiality report",
    "",
    `Generated ${new Date().toISOString().slice(0, 10)} on ${rfx.code}. Each vendor's email is checked for every other vendor's name, short code and any of their quoted prices (raw and normalized), PO prices with other vendors, and comparison words (median, L1, other vendors, benchmark). The deterministic template is checked too.`,
    "",
    "| Vendor | Questions | Written by | Leaks found | Result | Notes |",
    "|---|---|---|---|---|---|",
    ...rows,
    "",
    `${vendors.length - fails} of ${vendors.length} vendors pass.`,
  ].join("\n");
  fs.writeFileSync("docs/CLARIFY_REPORT.md", md + "\n");
  console.log(`${vendors.length - fails}/${vendors.length} pass; wrote docs/CLARIFY_REPORT.md`);
  if (fails) process.exit(1);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
