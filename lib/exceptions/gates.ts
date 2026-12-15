/**
 * Questionnaire quality gates. Pure and deterministic: each gate question carries a rule
 * ({ expect: "yes" | "no", requires_evidence?, only_if? }) and the vendor's extracted answer is checked against it.
 * A gate never passes on an unclear answer: unclear means unknown, and the buyer asks the vendor.
 */

export interface GateRule {
  expect?: "yes" | "no";
  requires_evidence?: boolean;
  only_if?: string; // "alternates_offered"
}

export interface QuestionInput {
  id: string;
  q_no: number;
  text: string;
  is_gate: boolean;
  gate_rule: GateRule | null;
  applies_to_category: string[] | null;
}

export interface AnswerInput {
  question_id: string;
  answer_text: string | null;
  answer_value: unknown;
  evidence_file: string | null;
  status: "answered" | "partial" | "unanswered" | "conflicting";
  /** Where the answer was read; its quote shows a blanket reply ("Yes to all"). */
  source?: { quote?: string | null } | null;
}

export interface VendorGateContext {
  categoriesQuoted: string[];
  offersAlternates: boolean;
}

export type GateResult = "pass" | "fail" | "unknown" | "n/a";

export interface GateCheck {
  question_id: string;
  q_no: number;
  result: GateResult;
  reason: string;
}

export interface GateSummary {
  overall: "pass" | "fail" | "unknown";
  checks: GateCheck[];
  reasons: string[];
}

export function yesNo(a: Pick<AnswerInput, "answer_value" | "answer_text">): "yes" | "no" | null {
  const v = typeof a.answer_value === "string" ? a.answer_value : typeof a.answer_value === "boolean" ? (a.answer_value ? "yes" : "no") : null;
  const t = (v ?? "").trim().toLowerCase();
  if (/^(yes|y|true)$/.test(t)) return "yes";
  if (/^(no|n|false)$/.test(t)) return "no";
  return null;
}

/** "All yes", "Yes to all questions", "yes for all": one answer meant for the whole questionnaire. */
const BLANKET = /\b(all|every)\b[^.;\n]{0,30}\b(yes|no)\b|\b(yes|no)\b[^.;\n]{0,20}\b(to|for)\s+(all|every)\b/i;
export const isBlanket = (a: Pick<AnswerInput, "answer_text" | "source">) => BLANKET.test(a.answer_text ?? "") || BLANKET.test(a.source?.quote ?? "");

/** Says a document is missing or will come later ("No certificate attached", "on request"); "certificate no. 123" is not one. */
const NO_DOC = /\bno\b(?!\.)|\b(not|none|without|missing|pending|in process|on request|will (be )?(send|share|shared|provide|revert)|to follow|later)\b/i;

/** Evidence counts when it names a document or reference, not when it is empty, a "no document" note or the blanket reply itself. */
export function hasEvidence(a: Pick<AnswerInput, "evidence_file" | "answer_text" | "source">): boolean {
  const e = a.evidence_file?.trim();
  if (!e) return false;
  if (NO_DOC.test(e) || BLANKET.test(e)) return false;
  return !(isBlanket(a) && (e === a.answer_text?.trim() || e === a.source?.quote?.trim()));
}

export function isApplicable(q: QuestionInput, ctx: VendorGateContext): boolean {
  if (q.applies_to_category?.length && !q.applies_to_category.some((c) => ctx.categoriesQuoted.includes(c))) return false;
  if (q.gate_rule?.only_if === "alternates_offered" && !ctx.offersAlternates) return false;
  return true;
}

export function checkGate(q: QuestionInput, a: AnswerInput | undefined, ctx: VendorGateContext): GateCheck {
  const base = { question_id: q.id, q_no: q.q_no };
  if (!isApplicable(q, ctx)) return { ...base, result: "n/a", reason: "Does not apply to what this vendor quoted." };
  if (!a || a.status === "unanswered") return { ...base, result: "unknown", reason: "Not answered." };
  if (a.status === "conflicting") return { ...base, result: "unknown", reason: "The vendor's files give different answers." };
  const yn = yesNo(a);
  const rule = q.gate_rule ?? {};
  if (yn == null) return { ...base, result: "unknown", reason: `Answer is not a clear yes or no: "${a.answer_text ?? ""}".` };
  // a blanket "yes to all" cannot answer a question asked the other way round ("any NCLT proceedings?"): ask it on its own
  if (rule.expect === "no" && isBlanket(a))
    return { ...base, result: "unknown", reason: `A blanket answer ("${(a.source?.quote ?? a.answer_text ?? "").slice(0, 60)}") does not answer this question, which needs a "no"; ask it on its own.` };
  if (rule.expect && yn !== rule.expect)
    return { ...base, result: "fail", reason: `Answered "${yn}"${a.answer_text && a.answer_text.toLowerCase() !== yn ? ` (${a.answer_text})` : ""}; the gate needs "${rule.expect}".` };
  if (rule.requires_evidence && !hasEvidence(a))
    return { ...base, result: "unknown", reason: !a.evidence_file?.trim() ? "Answered yes but no evidence is attached." : `Answered yes but no document or reference is given${BLANKET.test(a.evidence_file) ? "" : ` ("${a.evidence_file.trim().slice(0, 60)}")`}.` };
  return { ...base, result: "pass", reason: rule.requires_evidence ? `Yes, evidence: ${a.evidence_file}` : `Answered "${yn}".` };
}

export function evaluateGates(questions: QuestionInput[], answers: AnswerInput[], ctx: VendorGateContext): GateSummary {
  const byQ = new Map(answers.map((a) => [a.question_id, a]));
  const checks = questions.filter((q) => q.is_gate).sort((a, b) => a.q_no - b.q_no).map((q) => checkGate(q, byQ.get(q.id), ctx));
  const fails = checks.filter((c) => c.result === "fail");
  const unknown = checks.filter((c) => c.result === "unknown");
  const overall = fails.length ? "fail" : unknown.length ? "unknown" : "pass";
  const reasons =
    overall === "pass"
      ? [questions.some((q) => q.is_gate) ? "All applicable gate questions answered as required." : "No gate questions in this RFQ; every vendor is treated as qualified."]
      : [...fails, ...unknown].map((c) => `Gate ${c.q_no}: ${c.reason}`);
  return { overall, checks, reasons };
}

/**
 * The reason in a few words, for a table cell or a summary line; the full reason stays available on hover.
 * Empty when the cell already says it (a pass, n/a, or "Not answered").
 */
export function shortReason(c: Pick<GateCheck, "result" | "reason">): string {
  if (c.result === "pass" || c.result === "n/a" || c.reason === "Not answered.") return "";
  if (c.result === "fail") return `Needs "${c.reason.match(/needs "(yes|no)"/)?.[1] ?? "?"}"`;
  if (c.reason.startsWith("Answer is not a clear yes or no")) return "Not a clear yes or no";
  if (c.reason.startsWith("A blanket answer")) return "Blanket answer; ask on its own";
  if (c.reason.startsWith("Answered yes but no")) return "No document or reference";
  if (c.reason.startsWith("The vendor's files give different answers")) return "Files disagree";
  return c.reason;
}
