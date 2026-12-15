import { describe, expect, it } from "vitest";
import { checkGate, hasEvidence, type AnswerInput, type QuestionInput } from "@/lib/exceptions/gates";
import { buildSellerView } from "@/lib/sell/view";

const q = (q_no: number, rule: QuestionInput["gate_rule"]): QuestionInput => ({ id: `q${q_no}`, q_no, text: "", is_gate: true, gate_rule: rule, applies_to_category: null });
const a = (p: Partial<AnswerInput>): AnswerInput => ({ question_id: "q", answer_text: "Yes", answer_value: "Yes", evidence_file: null, status: "answered", ...p });
const ctx = { categoriesQuoted: [], offersAlternates: false };

describe("blanket answers", () => {
  it("do not fail a gate that needs a 'no'; it stays unknown with a reason", () => {
    const g = checkGate(q(3, { expect: "no" }), a({ answer_text: "All Yes to questionaire", source: { quote: "All Yes to questionaire" } }), ctx);
    expect(g.result).toBe("unknown");
    expect(g.reason).toMatch(/^A blanket answer/);
  });
  it("also when only the source line is blanket", () => {
    expect(checkGate(q(3, { expect: "no" }), a({ source: { quote: "Yes to all questionnaire: Q1, Q2, Q3" } }), ctx).result).toBe("unknown");
  });
  it("a specific yes still fails a 'no' gate", () => {
    expect(checkGate(q(3, { expect: "no" }), a({ answer_text: "Yes, one NCLT case pending", source: { quote: "Q3: Yes, one NCLT case pending" } }), ctx).result).toBe("fail");
  });
  it("a blanket yes still passes a 'yes' gate without evidence rules", () => {
    expect(checkGate(q(1, { expect: "yes" }), a({ answer_text: "All Yes" }), ctx).result).toBe("pass");
  });
});

describe("evidence", () => {
  it("counts references and file names", () => {
    for (const e of ["ISO9001_Kaveri_2025.pdf", "ISO 9001:2015 certificate no. QMS/PB/2291", "SKF authorized distributor letter dated 02-Apr-2026", "Authorization letters SKF, Schneider, L&T on file"])
      expect(hasEvidence(a({ evidence_file: e }))).toBe(true);
  });
  it("does not count notes that say it is missing, or the blanket reply", () => {
    for (const e of ["No certificate attached in the email.", "Datasheets available on request", "will share later", "All Yes to questionaire"])
      expect(hasEvidence(a({ evidence_file: e }))).toBe(false);
  });
  it("keeps an evidence gate unknown until a document is named", () => {
    const g = checkGate(q(4, { expect: "yes", requires_evidence: true }), a({ evidence_file: "No certificate attached in the email.", status: "partial" }), ctx);
    expect(g.result).toBe("unknown");
    expect(g.reason).toMatch(/no document or reference/);
  });
});

describe("AerSell request for open gate questions", () => {
  it("asks each kind of open question in its own words", () => {
    const view = buildSellerView({
      vendor: { id: "V", short_code: "V1", name: "Vendor" },
      rfx: { code: "RFQ-1", title: "T", buyer_org: "B", due_date: null, status: "sent" },
      lines: [], own: [], awardRows: null,
      coverage: { termTypes: [], lineIds: [], answeredQuestions: [] as number[], latest: null } as never,
      exceptions: [{ id: "e1", vendor_id: "V", rfx_line_id: null, type: "questionnaire_unanswered", status: "open", created_at: "2026-12-15T00:00:00Z", message: "Gate questions not answered: Q7. A blanket answer does not cover Q3. No document or reference given for Q4, Q5.", resolution: null }],
    });
    const text = view.groups.flatMap((g) => g.items.map((i) => i.text)).join(" ");
    expect(text).toMatch(/answer these questions from the RFQ questionnaire: Q7\./);
    expect(text).toMatch(/Please answer Q3 on its own with a yes or no/);
    expect(text).toMatch(/For Q4, Q5, please attach the certificate or letter/);
    expect(text).not.toMatch(/blanket answer does not cover/);
  });
});

describe("vendor-safe questionnaire keys", () => {
  it("keeps only question numbers per reason, in fixed wording", async () => {
    const { questionnaireKeys } = await import("@/lib/sell/view");
    const k = questionnaireKeys("Gate questions not answered: Q7. A blanket answer does not cover Q3 (Prakash said Rs 400). No document or reference given for Q4, Q5.");
    expect(k).toBe("Gate questions not answered: Q7. A blanket answer does not cover Q3. No document or reference given for Q4, Q5.");
    expect(k).not.toContain("Prakash");
  });
});
