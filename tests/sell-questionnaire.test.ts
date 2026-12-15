import { describe, expect, it } from "vitest";
import { EMPTY_ANSWER, formProgress, requiredBlank, formState, sellerQuestions, toAnswerRow, unitHint, validateAnswers, type StoredAnswer, type StoredQuestion } from "@/lib/sell/questionnaire";
import { checkGate } from "@/lib/exceptions/gates";

const qs: StoredQuestion[] = [
  { id: "q2", q_no: 2, text: "Standard lead time (days)?", type: "number", is_gate: false },
  { id: "q1", q_no: 1, text: "Is your GST registration active?", type: "yes_no", is_gate: true },
  { id: "q3", q_no: 3, text: "Are you ISO 9001 certified? Attach the certificate.", type: "file", is_gate: true },
];
const files = new Map([["f1", { received_at: "2026-12-14T10:00:00Z", channel: "email" }]]);

describe("AerSell questionnaire view", () => {
  it("lists questions in order with unit hints and required tags, and nothing about scoring", () => {
    const v = sellerQuestions(qs, [], files);
    expect(v.map((q) => [q.q_no, q.required, q.unit])).toEqual([[1, true, null], [2, false, "days"], [3, true, null]]);
    const json = JSON.stringify(v);
    expect(json).not.toMatch(/expect|gate_rule|gate_result|pass|fail/);
  });
  it("prefills from an email answer and asks the vendor to confirm it", () => {
    const a: StoredAnswer[] = [{ question_id: "q1", answer_text: "Yes, filed till Nov", answer_value: "yes", evidence_file: null, status: "answered", source: { vendor_file_id: "f1" } }];
    const q1 = sellerQuestions(qs, a, files)[0];
    expect(q1.answer.choice).toBe("yes");
    expect(q1.prefill_note).toBe("From your email of 14 Dec 2026, please confirm");
  });
  it("shows a saved draft over the stored answer, and no prefill note for AerSell answers", () => {
    const a: StoredAnswer[] = [
      { question_id: "q2", answer_text: "21 days", answer_value: 21, evidence_file: null, status: "answered", source: { kind: "aersell", at: "2026-12-14T00:00:00Z", form: { ...EMPTY_ANSWER, value: "21" }, aersell_draft: { at: "2026-12-15T00:00:00Z", answer: { ...EMPTY_ANSWER, value: "14" } } } },
    ];
    const q2 = sellerQuestions(qs, a, files)[1];
    expect(q2.answer.value).toBe("14");
    expect(q2.prefill_note).toBeNull();
    expect(formProgress(a)).toEqual({ submitted_at: "2026-12-14T00:00:00Z", draft_at: "2026-12-15T00:00:00Z" });
  });
  it("reads unit hints", () => {
    expect(unitHint("Monthly supply capacity for fasteners (pieces)?")).toBe("pieces");
    expect(unitHint("On-time delivery % in the last 12 months (self-declared)?")).toBe("%");
    expect(unitHint("Do you accept 60-day payment terms?")).toBeNull();
  });
});

describe("validation", () => {
  const view = sellerQuestions(qs, [], files);
  it("accepts blanks, rejects a number that is not a number, and names blank required questions", () => {
    expect(validateAnswers(view, {})).toEqual({});
    expect(validateAnswers(view, { q2: { ...EMPTY_ANSWER, value: "two weeks" } })).toEqual({ q2: "Enter a number." });
    expect(requiredBlank(view, { q1: { ...EMPTY_ANSWER, choice: "yes" } })).toEqual([3]);
  });
});

describe("stored answers", () => {
  it("yes/no gives a boolean, number a number", () => {
    expect(toAnswerRow({ type: "yes_no", unit: null }, { ...EMPTY_ANSWER, choice: "no", remark: "Applied in Oct" })).toEqual({ answer_text: "No. Applied in Oct", answer_value: false, evidence_file: null, status: "answered" });
    expect(toAnswerRow({ type: "number", unit: "days" }, { ...EMPTY_ANSWER, value: "1,200" })).toMatchObject({ answer_value: 1200, answer_text: "1200 days" });
  });
  it("a document yes without evidence is partial; with a certificate reference it passes the gate", () => {
    expect(toAnswerRow({ type: "file", unit: null }, { ...EMPTY_ANSWER, choice: "yes" }).status).toBe("partial");
    const row = toAnswerRow({ type: "file", unit: null }, { ...EMPTY_ANSWER, choice: "yes", cert_no: "QMS-44821", cert_date: "2026-03-02" });
    expect(row.evidence_file).toBe("Certificate number QMS-44821, dated 2 Mar 2026");
    const g = checkGate({ id: "q3", q_no: 3, text: "ISO?", is_gate: true, gate_rule: { expect: "yes", requires_evidence: true }, applies_to_category: null }, { question_id: "q3", ...row, source: null }, { categoriesQuoted: [], offersAlternates: false });
    expect(g.result).toBe("pass");
  });
  it("an uploaded file is the evidence", () => {
    expect(toAnswerRow({ type: "file", unit: null }, { ...EMPTY_ANSWER, choice: "yes", file_name: "iso.pdf" }).evidence_file).toBe("iso.pdf (uploaded on AerSell)");
  });
});

describe("when answers are open", () => {
  it("until the due date, then only while the buyer asks, never after award", () => {
    expect(formState({ today: "2026-12-10", due_date: "2026-12-12", status: "sent", askedQuestionnaire: false }).editable).toBe(true);
    expect(formState({ today: "2026-12-15", due_date: "2026-12-12", status: "sent", askedQuestionnaire: false })).toEqual({ editable: false, note: "Answers closed on 12 Dec 2026." });
    expect(formState({ today: "2026-12-15", due_date: "2026-12-12", status: "sent", askedQuestionnaire: true }).editable).toBe(true);
    expect(formState({ today: "2026-12-10", due_date: "2026-12-12", status: "awarded", askedQuestionnaire: true }).editable).toBe(false);
  });
});
