/**
 * Vendor profiles for the demo, built from what V1's and V2's own RFQ-0142 files say (the quote spreadsheet and the
 * PDF quotation). Nothing is typed in here: each company answer is the one read from the vendor's original file,
 * valid for one year from the day that file arrived. V3 to V5 get no profile.
 * One demo setting: V2's ISO 9001 profile answer is marked expired (PROFILE_DEMO_EXPIRED), so AerSell shows an
 * expired answer being asked again.
 * Used by `npm run db:seed` (after the files are read), `npm run ingest` and Reset demo.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { answerFromRow, EMPTY_ANSWER, type StoredAnswer, type StoredQuestion } from "./questionnaire";
import type { ProfileRow, ProfileValue } from "./profile";

/** The RFQ whose vendor files the profiles are read from (the demo RFQ; not imported from lib/demo to avoid a cycle). */
const DEMO_RFX = "RFQ-MRO-26-0142";
export const PROFILE_VENDORS = ["V1", "V2"];
/** The one demo setting: this answer is shown as expired on this date. */
export const PROFILE_DEMO_EXPIRED = { vendor: "V2", key: "iso_9001", valid_until: "2026-11-30" };

const addYear = (day: string) => `${Number(day.slice(0, 4)) + 1}${day.slice(4)}`;
const GENERIC = new Set(["electric", "electricals", "india", "ltd", "limited", "and"]);

/** Makes of the RFQ's items that the answer names ("Authorization letters SKF, Schneider, L&T on file"). */
export function brandsNamed(text: string, makes: string[]): string[] {
  const t = ` ${text.toLowerCase()} `;
  return makes
    .filter((m) => {
      const words = m.replace(/\(.*?\)/g, " ").split(/\s+/).filter((w) => w.length >= 2 && !GENERIC.has(w.toLowerCase()));
      return words.some((w) => new RegExp(`(^|[^a-z0-9&])${w.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^a-z0-9&])`).test(t));
    })
    .sort();
}

/** The answer as the vendor's file gave it: an AerSell answer that replaced it is walked back to the file's. */
export function fileAnswer(row: StoredAnswer, isOriginal: (fileId: string) => boolean): StoredAnswer | null {
  let cur: StoredAnswer | null = row;
  for (let i = 0; cur && i < 10; i++) {
    const src = cur.source ?? {};
    if (src.kind !== "aersell" && src.kind !== "aersell_draft" && isOriginal(String(src.vendor_file_id ?? ""))) return cur.status === "answered" || cur.status === "partial" ? cur : null;
    const prev = src.supersedes as StoredAnswer | undefined;
    cur = prev ? { ...prev, question_id: row.question_id } : null;
  }
  return null;
}

export interface FileProfileInput {
  vendor_id: string;
  vendor_code: string;
  library_id: string;
  key: string;
  question: StoredQuestion;
  answer: StoredAnswer;
  received_at: string; // when the vendor's file arrived
  makes: string[]; // makes of the RFQ's items in the question's categories
}

/** One profile row per company answer read from a vendor file. Pure. */
export function profileFromFile(i: FileProfileInput): ProfileRow {
  const { aersell_draft: _d, ...source } = i.answer.source ?? {};
  void _d;
  const form = answerFromRow(i.question, { ...i.answer, source });
  const value: ProfileValue = { ...form };
  if (i.key === "authorized_dealer") value.brands = brandsNamed(`${i.answer.answer_text ?? ""} ${i.answer.evidence_file ?? ""}`, i.makes);
  const demo = PROFILE_DEMO_EXPIRED.vendor === i.vendor_code && PROFILE_DEMO_EXPIRED.key === i.key;
  return {
    vendor_id: i.vendor_id,
    library_question_id: i.library_id,
    answer_value: value,
    answer_text: i.answer.answer_text,
    evidence_path: null,
    valid_until: demo ? PROFILE_DEMO_EXPIRED.valid_until : addYear(i.received_at.slice(0, 10)),
    source: `${String(source.file_name ?? "vendor file")} (${DEMO_RFX})`,
  };
}

/** Rebuilds V1's and V2's profiles from their RFQ-0142 files. Returns how many answers were written. */
export async function seedProfiles(db: SupabaseClient): Promise<number> {
  const fail = (what: string, e: { message: string } | null) => {
    if (e) throw new Error(`vendor profiles, ${what}: ${e.message}`);
  };
  const rfx = await db.from("rfx").select("id").eq("code", DEMO_RFX).maybeSingle();
  fail("rfx", rfx.error);
  const del = await db.from("vendor_profile_answers").delete().not("id", "is", null);
  fail("clear", del.error);
  if (!rfx.data) return 0;
  const [vR, lR, qR, fR, liR] = await Promise.all([
    db.from("vendors").select("id, short_code").in("short_code", PROFILE_VENDORS),
    db.from("question_library").select("id, key, text, scope").eq("scope", "company"),
    db.from("questionnaire_questions").select("id, q_no, text, type, is_gate, applies_to_category").eq("rfx_id", rfx.data.id),
    db.from("vendor_files").select("id, received_at, channel, reply_to_draft").eq("rfx_id", rfx.data.id),
    db.from("rfx_lines").select("items(category, manufacturer)").eq("rfx_id", rfx.data.id),
  ]);
  for (const [w, r] of [["vendors", vR], ["library", lR], ["questions", qR], ["files", fR], ["lines", liR]] as const) fail(w, r.error);
  const vendors = vR.data ?? [];
  const questions = (qR.data ?? []) as (StoredQuestion & { applies_to_category: string[] | null })[];
  // the vendor's original files only: not a buyer upload, an AerSell file or a simulated reply
  const original = new Map((fR.data ?? []).filter((f) => (f.channel === "email" || f.channel === "whatsapp") && !f.reply_to_draft).map((f) => [f.id as string, f.received_at as string]));
  const lines = ((liR.data ?? []) as unknown as { items: { category: string; manufacturer: string | null } }[]).map((l) => l.items);
  const ansR = await db.from("questionnaire_answers").select("vendor_id, question_id, answer_text, answer_value, evidence_file, status, source").in("vendor_id", vendors.map((v) => v.id)).in("question_id", questions.map((q) => q.id));
  fail("answers", ansR.error);
  const rows: ProfileRow[] = [];
  for (const lib of lR.data ?? []) {
    const q = questions.find((x) => x.text.trim() === String(lib.text).trim());
    if (!q) continue;
    const makes = [...new Set(lines.filter((l) => !q.applies_to_category?.length || q.applies_to_category.includes(l.category)).map((l) => l.manufacturer).filter((m): m is string => !!m))];
    for (const v of vendors) {
      const row = ((ansR.data ?? []) as (StoredAnswer & { vendor_id: string })[]).find((a) => a.vendor_id === v.id && a.question_id === q.id);
      const a = row ? fileAnswer(row, (id) => original.has(id)) : null;
      if (!a) continue;
      rows.push(profileFromFile({ vendor_id: v.id, vendor_code: v.short_code, library_id: lib.id, key: lib.key, question: q, answer: a, received_at: original.get(String(a.source?.vendor_file_id))!, makes }));
    }
  }
  if (rows.length) {
    const ins = await db.from("vendor_profile_answers").insert(rows);
    fail("insert", ins.error);
  }
  return rows.length;
}
