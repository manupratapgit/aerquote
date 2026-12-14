/**
 * npm run eval:extract : accuracy report of extraction + mapping against what each vendor file actually says.
 * Reads Supabase (whatever the pipeline stored) and the dataset ground truth. Evaluation only; costs no tokens.
 *
 * For every vendor x RFx line:
 *  - correct            the right price (as written) reached the right line, or correctly no price
 *  - correct, flagged   right value, but held for review (low confidence or mapping needs review)
 *  - wrong but flagged  wrong or missing value, and the screen says so (low confidence / needs review)
 *  - missed             vendor priced the line but nothing reached it (will show as MISSING, not a wrong number)
 *  - WRONG UNFLAGGED    a wrong number presented as trustworthy. Target: zero.
 * Writes docs/EXTRACTION_REPORT.md.
 */
import fs from "node:fs";
import { scriptDb } from "./db";
import { CATALOG } from "./dataset/catalog";
import { quoteFor } from "./dataset/quotes";

type Bucket = "correct" | "correct_flagged" | "wrong_flagged" | "missed" | "wrong_unflagged";
const close = (a: number, b: number) => Math.abs(a - b) <= Math.max(0.005, Math.abs(b) * 0.005);

async function main() {
  const db = scriptDb();
  const vendors = (await db.from("vendors").select("id, short_code, name").order("short_code")).data!;
  const lines = (await db.from("rfx_lines").select("id, line_no, items(buyer_item_code)")).data!;
  const lineIdByCode = new Map(lines.map((l) => [(l.items as unknown as { buyer_item_code: string }).buyer_item_code, l.id]));

  const out: string[] = ["# Extraction accuracy report", "", `Generated ${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC by \`npm run eval:extract\` from what the pipeline stored. No tokens spent.`, ""];
  const totals: Record<Bucket, number> = { correct: 0, correct_flagged: 0, wrong_flagged: 0, missed: 0, wrong_unflagged: 0 };
  const problems: string[] = [];

  for (const v of vendors) {
    const truth = quoteFor(v.short_code as "V1");
    type Row = { raw_price: number | null; raw_uom: string | null; confidence: number; is_alternate: boolean; scope: string; raw_description: string; line_mappings: { rfx_line_id: string; status: string }[] };
    const items = ((await db.from("extracted_items").select("raw_price, raw_uom, confidence, is_alternate, scope, raw_description, line_mappings(rfx_line_id, status)").eq("vendor_id", v.id)).data ?? []) as Row[];
    const counts: Record<Bucket, number> = { correct: 0, correct_flagged: 0, wrong_flagged: 0, missed: 0, wrong_unflagged: 0 };

    for (const c of CATALOG) {
      const t = truth.rows.find((r) => r.code === c.code)!;
      const lineId = lineIdByCode.get(c.code)!;
      const hits = items.flatMap((i) => i.line_mappings.filter((m) => m.rfx_line_id === lineId && m.status !== "rejected").map((m) => ({ i, m })));
      const flagged = (h: (typeof hits)[number]) => h.m.status === "needs_review" || h.i.confidence < 0.8;
      let b: Bucket;
      let note = "";

      if (t.price == null) {
        // nothing written: any trusted price here is invented
        const phantom = hits.find((h) => h.i.raw_price != null);
        b = !phantom ? "correct" : flagged(phantom) ? "wrong_flagged" : "wrong_unflagged";
        if (phantom) note = `no price written, got ${phantom.i.raw_price}`;
      } else if (!hits.length) {
        b = "missed";
        note = `written ${t.price} ${t.per_label}, nothing mapped`;
      } else {
        const right = hits.find((h) => h.i.raw_price != null && close(h.i.raw_price, t.price!) && h.i.is_alternate === t.is_alternate);
        const unreadableOk = t.glare && hits.some((h) => h.i.raw_price == null && flagged(h));
        if (right) b = flagged(right) ? "correct_flagged" : "correct";
        else if (unreadableOk) b = "correct_flagged";
        else {
          const h = hits[0];
          b = hits.every(flagged) ? "wrong_flagged" : "wrong_unflagged";
          note = `written ${t.price} ${t.per_label}${t.is_alternate ? " (alternate)" : ""}, got ${h.i.raw_price} ${h.i.raw_uom ?? ""}${h.i.is_alternate ? " (alternate)" : ""} conf ${h.i.confidence} ${h.m.status}`;
        }
        if (t.glare && b !== "wrong_unflagged") note = "glare: " + (right ? `read ${right.i.raw_price}` : "returned unreadable");
      }
      counts[b]++;
      totals[b]++;
      if (b !== "correct" || t.glare || t.bundle_id || t.printed_price_before_correction) problems.push(`| ${v.short_code} | ${c.code} | ${b.replace("_", " ")} | ${note || (t.bundle_id ? "bundled set row, held for review" : t.printed_price_before_correction ? `handwritten correction: final ${t.price}` : "")} |`);
    }
    out.push(`- **${v.short_code} ${v.name}**: ${counts.correct} correct, ${counts.correct_flagged} correct but flagged, ${counts.wrong_flagged} wrong but flagged, ${counts.missed} missed, **${counts.wrong_unflagged} wrong and unflagged**`);
  }

  out.push("", `**Total over 150 vendor-line cells:** ${totals.correct} correct, ${totals.correct_flagged} correct but flagged, ${totals.wrong_flagged} wrong but flagged, ${totals.missed} missed, **${totals.wrong_unflagged} wrong and unflagged** (target 0).`, "");
  out.push("## Cells worth a look", "", "| Vendor | Line | Result | Detail |", "|---|---|---|---|", ...problems, "");

  // planted terms and answers
  const checks: [string, string, (t: { term_type: string; value: { text: string; amount: number | null } ; condition: string | null }[]) => boolean][] = [
    ["V2", "2.5% discount above INR 10,00,000 (page-3 footnote)", (ts) => ts.some((t) => t.term_type === "discount" && t.value.amount === 2.5)],
    ["V2", "30-day validity", (ts) => ts.some((t) => t.term_type === "validity" && /30/.test(t.value.text))],
    ["V2", "steel escalation clause", (ts) => ts.some((t) => t.term_type === "escalation")],
    ["V3", "lead time 15 days (document)", (ts) => ts.some((t) => t.term_type === "lead_time" && /15/.test(t.value.text))],
    ["V3", "lead time 7 days (cover email)", (ts) => ts.some((t) => t.term_type === "lead_time" && /\b7\b/.test(t.value.text))],
    ["V3", "ex-works, freight extra", (ts) => ts.some((t) => t.term_type === "freight")],
    ["V4", "customs duty not included", (ts) => ts.some((t) => t.term_type === "duty")],
    ["V4", "CIF Nhava Sheva", (ts) => ts.some((t) => /CIF/i.test(t.value.text))],
    ["V4", "30% advance payment", (ts) => ts.some((t) => t.term_type === "payment" && /30/.test(t.value.text))],
    ["V5", "freight extra", (ts) => ts.some((t) => t.term_type === "freight")],
  ];
  out.push("## Planted terms", "", "| Vendor | Term | Found |", "|---|---|---|");
  for (const [code, label, fn] of checks) {
    const vid = vendors.find((v) => v.short_code === code)!.id;
    const ts = (await db.from("vendor_terms").select("term_type, value, condition").eq("vendor_id", vid)).data ?? [];
    out.push(`| ${code} | ${label} | ${fn(ts as never) ? "yes" : "**NO**"} |`);
  }

  out.push("", "## Questionnaire answers", "", "| Vendor | Answered | Unanswered | Conflicting |", "|---|---|---|---|");
  for (const v of vendors) {
    const a = (await db.from("questionnaire_answers").select("status").eq("vendor_id", v.id)).data ?? [];
    const n = (s: string) => a.filter((x) => x.status === s).length;
    out.push(`| ${v.short_code} | ${n("answered") + n("partial")} | ${12 - n("answered") - n("partial") - n("conflicting")} | ${n("conflicting")} |`);
  }

  fs.writeFileSync("docs/EXTRACTION_REPORT.md", out.join("\n") + "\n");
  console.log(out.slice(0, 5 + vendors.length + 2).join("\n"));
  console.log(problems.join("\n"));
  console.log(out.slice(out.indexOf("## Planted terms")).join("\n"));
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
