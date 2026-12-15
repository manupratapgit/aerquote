/**
 * AerSell questionnaire form: what one vendor sees and what their answers become. Pure; no database, no LLM.
 * Vendor-safe by construction: a question carries its text, answer type, a unit hint and whether it is required to
 * qualify. Never the expected answer, the gate rule, the gate result or anything about another vendor.
 */
import { formatDayIST } from "@/lib/format";

export type SellQType = "yes_no" | "number" | "text" | "file";

/** What the vendor typed or picked for one question. */
export interface SellAnswer {
  choice: "yes" | "no" | null; // yes_no and file questions
  value: string; // number and text questions
  remark: string;
  cert_no: string; // file questions: a certificate reference instead of an upload
  cert_date: string;
  file_name: string | null; // a file already uploaded for this question
}

export const EMPTY_ANSWER: SellAnswer = { choice: null, value: "", remark: "", cert_no: "", cert_date: "", file_name: null };

export interface SellQuestion {
  id: string;
  q_no: number;
  text: string;
  type: SellQType;
  required: boolean;
  unit: string | null;
  answer: SellAnswer;
  /** set when the answer was read from an email or file: the vendor is asked to confirm it */
  prefill_note: string | null;
}

/** Stored question, as the loader reads it (gate_rule is used only to decide `required`, never passed on). */
export interface StoredQuestion {
  id: string;
  q_no: number;
  text: string;
  type: string;
  is_gate: boolean;
}

export interface StoredAnswer {
  question_id: string;
  answer_text: string | null;
  answer_value: unknown;
  evidence_file: string | null;
  status: string;
  source: Record<string, unknown> | null;
}

const CHANNEL_WORD: Record<string, string> = { email: "email", whatsapp: "WhatsApp message", upload: "file", aersell: "AerSell reply" };

/** "Standard lead time (days)?" gives "days"; "On-time delivery % ..." gives "%". */
export function unitHint(text: string): string | null {
  const paren = text.match(/\(([^)]{1,20})\)\s*\??\s*$/) ?? text.match(/\(([a-z ]{1,20})\)/i);
  if (paren && !/self-declared/i.test(paren[1])) return paren[1].trim();
  if (/%/.test(text)) return "%";
  if (/\(months?\)|months\b/i.test(text)) return "months";
  return null;
}

const yn = (v: unknown, text: string | null): "yes" | "no" | null => {
  if (v === true) return "yes";
  if (v === false) return "no";
  const t = String(v ?? text ?? "").trim().toLowerCase();
  if (/^(yes|y|true)\b/.test(t)) return "yes";
  if (/^(no|n|false)\b/.test(t)) return "no";
  return null;
};

/** The vendor's draft if they saved one, else the stored answer turned back into form fields. */
export function answerFromRow(q: StoredQuestion, row: StoredAnswer | undefined): SellAnswer {
  if (!row) return EMPTY_ANSWER;
  const draft = row.source?.aersell_draft as { answer?: SellAnswer } | undefined;
  if (draft?.answer) return { ...EMPTY_ANSWER, ...draft.answer };
  if (row.status === "unanswered") return EMPTY_ANSWER;
  const a: SellAnswer = { ...EMPTY_ANSWER };
  const form = row.source?.form as SellAnswer | undefined; // an AerSell answer keeps the fields as typed
  if (form) return { ...EMPTY_ANSWER, ...form };
  if (q.type === "yes_no" || q.type === "file") a.choice = yn(row.answer_value, row.answer_text);
  if (q.type === "number") a.value = typeof row.answer_value === "number" ? String(row.answer_value) : (String(row.answer_text ?? "").match(/-?\d+(\.\d+)?/)?.[0] ?? "");
  if (q.type === "text") a.value = row.answer_text ?? "";
  if (q.type === "file" && row.evidence_file) a.cert_no = row.evidence_file;
  if (q.type !== "text" && row.answer_text && a.choice == null && !a.value) a.remark = row.answer_text;
  return a;
}

/** One vendor's questions in order, prefilled. `files` maps this vendor's file ids to when and how they arrived. */
export function sellerQuestions(questions: StoredQuestion[], answers: StoredAnswer[], files: Map<string, { received_at: string; channel: string }>): SellQuestion[] {
  const byQ = new Map(answers.map((a) => [a.question_id, a]));
  return [...questions].sort((a, b) => a.q_no - b.q_no).map((q) => {
    const row = byQ.get(q.id);
    const fromFile = row && row.status !== "unanswered" && row.source?.kind !== "aersell" ? files.get(String(row.source?.vendor_file_id ?? "")) : undefined;
    return {
      id: q.id,
      q_no: q.q_no,
      text: q.text,
      type: (["yes_no", "number", "text", "file"].includes(q.type) ? q.type : "text") as SellQType,
      required: q.is_gate,
      unit: q.type === "number" ? unitHint(q.text) : null,
      answer: answerFromRow(q, row),
      prefill_note: fromFile ? `From your ${CHANNEL_WORD[fromFile.channel] ?? "file"} of ${formatDayIST(fromFile.received_at)}, please confirm` : null,
    };
  });
}

/** Has the vendor given something for this question? */
export function isFilled(q: Pick<SellQuestion, "type">, a: SellAnswer): boolean {
  if (q.type === "yes_no" || q.type === "file") return a.choice != null;
  return a.value.trim() !== "";
}

/**
 * Checks the form for answers that cannot be stored (a number that is not a number). Blanks are allowed on save and
 * on submit: a gate may not apply to what this vendor quoted, and the vendor cannot see that. requiredBlank() names
 * them instead. Errors are keyed by question id.
 */
export function validateAnswers(qs: Pick<SellQuestion, "id" | "q_no" | "type" | "required">[], answers: Record<string, SellAnswer>): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const q of qs) {
    const a = answers[q.id] ?? EMPTY_ANSWER;
    if (q.type === "number" && a.value.trim() && !Number.isFinite(Number(a.value.replace(/,/g, "")))) errors[q.id] = "Enter a number.";
    else if (q.type === "file" && a.cert_date && !/^\d{4}-\d{2}-\d{2}$/.test(a.cert_date)) errors[q.id] = "Give the certificate date as a date.";
  }
  return errors;
}

/** Required questions the vendor left blank, as "Q5, Q6". */
export function requiredBlank(qs: Pick<SellQuestion, "id" | "q_no" | "type" | "required">[], answers: Record<string, SellAnswer>): number[] {
  return qs.filter((q) => q.required && !isFilled(q, answers[q.id] ?? EMPTY_ANSWER)).map((q) => q.q_no);
}

/** The stored answer for one question: answer_value is true/false for yes/no and a number for number questions. */
export function toAnswerRow(q: Pick<SellQuestion, "type" | "unit">, a: SellAnswer): { answer_text: string | null; answer_value: boolean | number | string | null; evidence_file: string | null; status: "answered" | "partial" | "unanswered" } {
  const remark = a.remark.trim();
  const withRemark = (s: string) => (remark ? `${s}. ${remark}` : s);
  if (!isFilled(q, a)) return { answer_text: remark || null, answer_value: null, evidence_file: null, status: "unanswered" };
  if (q.type === "yes_no") return { answer_text: withRemark(a.choice === "yes" ? "Yes" : "No"), answer_value: a.choice === "yes", evidence_file: null, status: "answered" };
  if (q.type === "number") {
    const n = Number(a.value.replace(/,/g, ""));
    return { answer_text: withRemark(`${n}${q.unit ? (q.unit === "%" ? "%" : ` ${q.unit}`) : ""}`), answer_value: n, evidence_file: null, status: "answered" };
  }
  if (q.type === "text") return { answer_text: withRemark(a.value.trim()), answer_value: a.value.trim(), evidence_file: null, status: "answered" };
  // file question: a yes needs a document or a certificate reference; without one the answer is partial
  const cert = a.cert_no.trim() ? `Certificate number ${a.cert_no.trim()}${a.cert_date ? `, dated ${formatDayIST(a.cert_date)}` : ""}` : null;
  const evidence = a.file_name ? `${a.file_name} (uploaded on AerSell)${cert ? `; ${cert}` : ""}` : cert;
  return {
    answer_text: withRemark(a.choice === "yes" ? "Yes" : "No"),
    answer_value: a.choice === "yes",
    evidence_file: a.choice === "yes" ? evidence : null,
    status: a.choice === "yes" && !evidence ? "partial" : "answered",
  };
}

/**
 * Answers are open until the quote due date. After it, they stay open only while the buyer has a questionnaire
 * question out to this vendor (that is how a late answer is asked for), and never once the RFQ is awarded.
 */
export function formState(o: { today: string; due_date: string | null; status: string; askedQuestionnaire: boolean }): { editable: boolean; note: string } {
  if (o.status === "awarded") return { editable: false, note: "This RFQ has been awarded; answers are closed." };
  if (o.due_date && o.today <= o.due_date) return { editable: true, note: `You can change your answers until ${formatDayIST(o.due_date)}.` };
  if (o.askedQuestionnaire) return { editable: true, note: "The buyer has asked you to complete these answers." };
  return { editable: false, note: o.due_date ? `Answers closed on ${formatDayIST(o.due_date)}.` : "Answers are closed." };
}

/** Submitted on AerSell, saved as a draft, or neither. */
export function formProgress(answers: StoredAnswer[]): { submitted_at: string | null; draft_at: string | null } {
  const sub = answers.filter((a) => a.source?.kind === "aersell").map((a) => String(a.source!.at)).sort().at(-1) ?? null;
  const draft = answers.map((a) => (a.source?.aersell_draft as { at?: string } | undefined)?.at).filter((x): x is string => !!x).sort().at(-1) ?? null;
  return { submitted_at: sub, draft_at: draft };
}
