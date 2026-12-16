import "server-only";
import { db } from "@/lib/server/db";
import type { SourceRef } from "@/lib/inbox/excerpt";
import { toSourceRef, type StoredSource } from "@/lib/inbox/where";
import type { ExceptionRow } from "@/lib/server/compare";

/** Where an exception was raised from: the file cells, lines or answers it rests on, or a note when there is none. */
export type ExceptionSource = { refs: (SourceRef & { label?: string })[]; note?: string };

/** Vendor-wide exceptions come from a stated term; these name which one. */
const TERM_OF: Record<string, string> = {
  freight_excluded: "freight",
  duty_excluded: "duty",
  validity_short: "validity",
  escalation_clause: "escalation",
  conditional_discount: "discount",
  conflicting_values: "lead_time",
};

type Src = StoredSource & { vendor_file_id?: string | null; file_name?: string | null };
const norm = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const qNos = (msg: string) => [...new Set([...msg.matchAll(/\bQ(\d+)\b/g)].map((m) => Number(m[1])))];

/**
 * Traces each exception back to what it was read from, the same file references the mapping screen shows. Nothing is
 * stored on the exception: a line exception follows its normalized quote to the extracted entries, a vendor-wide one
 * the stated term, a questionnaire one the answers. A missing line has no source, and says which files were checked.
 */
export async function loadExceptionSources(rfxId: string, exceptions: ExceptionRow[]): Promise<Map<string, ExceptionSource>> {
  const lineIds = (await db().from("rfx_lines").select("id").eq("rfx_id", rfxId)).data?.map((l) => l.id) ?? [];
  const [filesR, quotesR, termsR, answersR] = await Promise.all([
    db().from("vendor_files").select("id, vendor_id, file_name").eq("rfx_id", rfxId).order("received_at"),
    lineIds.length ? db().from("normalized_quotes").select("vendor_id, rfx_line_id, is_alternate, source_item_ids").in("rfx_line_id", lineIds) : Promise.resolve({ data: [] }),
    db().from("vendor_terms").select("vendor_id, term_type, value, source").eq("rfx_id", rfxId),
    db().from("questionnaire_answers").select("vendor_id, source, questionnaire_questions!inner(q_no, rfx_id)").eq("questionnaire_questions.rfx_id", rfxId),
  ]);
  const files = filesR.data ?? [];
  const fileName = new Map(files.map((f) => [f.id, f.file_name as string]));
  const quotes = (quotesR.data ?? []) as { vendor_id: string; rfx_line_id: string; is_alternate: boolean; source_item_ids: string[] | null }[];
  const itemIds = [...new Set(quotes.flatMap((q) => q.source_item_ids ?? []))];
  const items = itemIds.length ? (await db().from("extracted_items").select("id, vendor_file_id, source").in("id", itemIds)).data ?? [] : [];
  const itemById = new Map(items.map((i) => [i.id as string, i as { vendor_file_id: string; source: Src }]));
  const terms = (termsR.data ?? []) as { vendor_id: string; term_type: string; value: { text?: string } | null; source: Src | null }[];
  const answers = (answersR.data ?? []).map((a) => ({ vendor_id: a.vendor_id as string, source: a.source as (Src & { at?: string }) | null, q_no: (a.questionnaire_questions as unknown as { q_no: number }).q_no }));

  const ref = (s: Src | null | undefined, fileId?: string | null, label?: string) => {
    const id = fileId ?? s?.vendor_file_id;
    if (!s || !id) return null;
    return { ...toSourceRef(s, id, fileName.get(id) ?? s.file_name ?? "file"), label };
  };
  const dedupe = (refs: (ReturnType<typeof ref>)[]) => {
    // one entry per place in a file; questions read from the same place share it ("Q3, Q5")
    const byPlace = new Map<string, NonNullable<ReturnType<typeof ref>>>();
    for (const r of refs) {
      if (!r) continue;
      const k = `${r.fileId}|${r.where}`;
      const had = byPlace.get(k);
      if (!had) byPlace.set(k, r);
      else if (r.label && !(had.label ?? "").split(", ").includes(r.label)) had.label = had.label ? `${had.label}, ${r.label}` : r.label;
    }
    return [...byPlace.values()];
  };

  const out = new Map<string, ExceptionSource>();
  for (const e of exceptions) {
    if (!e.vendor_id) continue;
    if (e.rfx_line_id) {
      if (e.type === "missing_line") {
        const checked = files.filter((f) => f.vendor_id === e.vendor_id).map((f) => f.file_name);
        out.set(e.id, { refs: [], note: checked.length ? `Not found in ${checked.join(", ")}` : "No file received from this vendor" });
        continue;
      }
      const alt = e.type === "alternate_offered" || e.type === "alternate_not_approved";
      const qs = quotes.filter((q) => q.vendor_id === e.vendor_id && q.rfx_line_id === e.rfx_line_id && (e.type === "conflicting_values" || q.is_alternate === alt));
      const refs = dedupe(qs.flatMap((q) => (q.source_item_ids ?? []).map((id) => { const it = itemById.get(id); return it ? ref(it.source, it.vendor_file_id) : null; })));
      out.set(e.id, refs.length ? { refs } : { refs: [], note: "No file entry linked to this line" });
      continue;
    }
    // vendor-wide: the answers it names, then the stated term
    const nos = qNos(e.message);
    const fromAnswers = dedupe(nos.flatMap((n) => answers.filter((a) => a.vendor_id === e.vendor_id && a.q_no === n).map((a) => (a.source?.kind === "aersell" ? null : ref(a.source, null, `Q${n}`)))));
    const onForm = nos.filter((n) => answers.some((a) => a.vendor_id === e.vendor_id && a.q_no === n && a.source?.kind === "aersell"));
    const noAnswer = nos.filter((n) => !answers.some((a) => a.vendor_id === e.vendor_id && a.q_no === n && a.source));
    // a conflict names its own grounds: lead time terms only when the message is about lead time
    const t = e.type === "conflicting_values" && !/lead time/i.test(e.message) ? undefined : TERM_OF[e.type];
    let mine = t ? terms.filter((x) => x.vendor_id === e.vendor_id && x.term_type === t) : [];
    if (mine.length > 1) {
      const m = norm(e.message);
      const hit = mine.filter((x) => [x.value?.text, x.source?.quote].some((s) => s && m.includes(norm(s))));
      if (hit.length) mine = hit;
    }
    const fromTerms = dedupe(mine.map((x) => ref(x.source)));
    const notes = [onForm.length && `Q${onForm.join(", Q")} answered on the AerSell form`, noAnswer.length && `Q${noAnswer.join(", Q")} not answered in any file`].filter(Boolean);
    const refs = [...fromAnswers, ...fromTerms];
    out.set(e.id, { refs, note: notes.length ? notes.join(". ") : refs.length ? undefined : "Raised from the quote as a whole" });
  }
  return out;
}
