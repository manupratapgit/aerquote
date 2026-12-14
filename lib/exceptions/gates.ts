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
  if (rule.expect && yn !== rule.expect)
    return { ...base, result: "fail", reason: `Answered "${yn}"${a.answer_text && a.answer_text.toLowerCase() !== yn ? ` (${a.answer_text})` : ""}; the gate needs "${rule.expect}".` };
  if (rule.requires_evidence && !a.evidence_file?.trim()) return { ...base, result: "unknown", reason: "Answered yes but no evidence is attached." };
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
      ? ["All applicable gate questions answered as required."]
      : [...fails, ...unknown].map((c) => `Gate ${c.q_no}: ${c.reason}`);
  return { overall, checks, reasons };
}
