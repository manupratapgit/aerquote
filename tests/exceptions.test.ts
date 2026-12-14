import { describe, it, expect } from "vitest";
import { evaluateGates, type QuestionInput, type AnswerInput } from "@/lib/exceptions/gates";
import { buildExceptions, outlierReference, SEVERITY, EXCEPTION_TYPES } from "@/lib/exceptions/rules";
import { analyzeTerms } from "@/lib/normalize/terms";
import type { LineInput, NormalizedQuote } from "@/lib/normalize/normalize";

const Q: QuestionInput[] = [
  { id: "q1", q_no: 1, text: "GST", is_gate: true, gate_rule: { expect: "yes" }, applies_to_category: null },
  { id: "q3", q_no: 3, text: "NCLT", is_gate: true, gate_rule: { expect: "no" }, applies_to_category: null },
  { id: "q4", q_no: 4, text: "ISO", is_gate: true, gate_rule: { expect: "yes", requires_evidence: true }, applies_to_category: null },
  { id: "q5", q_no: 5, text: "Auth", is_gate: true, gate_rule: { expect: "yes", requires_evidence: true }, applies_to_category: ["Electrical and switchgear"] },
  { id: "q6", q_no: 6, text: "Spec", is_gate: true, gate_rule: { expect: "yes", requires_evidence: true, only_if: "alternates_offered" }, applies_to_category: null },
  { id: "q8", q_no: 8, text: "Lead", is_gate: false, gate_rule: null, applies_to_category: null },
];
const a = (question_id: string, v: string | null, ev: string | null = null, status: AnswerInput["status"] = "answered"): AnswerInput => ({ question_id, answer_text: v, answer_value: v, evidence_file: ev, status });

describe("gates", () => {
  it("passes when every applicable gate is answered as required", () => {
    const g = evaluateGates(Q, [a("q1", "Yes"), a("q3", "No"), a("q4", "Yes", "iso.pdf")], { categoriesQuoted: ["Fasteners"], offersAlternates: false });
    expect(g.overall).toBe("pass");
    expect(g.checks.find((c) => c.q_no === 5)?.result).toBe("n/a");
    expect(g.checks.find((c) => c.q_no === 6)?.result).toBe("n/a");
  });
  it("fails on a wrong answer, unknown on a missing one", () => {
    const fail = evaluateGates(Q, [a("q1", "yes"), a("q3", "no"), a("q4", "no", null, "partial")], { categoriesQuoted: [], offersAlternates: false });
    expect(fail.overall).toBe("fail");
    const unk = evaluateGates(Q, [a("q1", "Yes")], { categoriesQuoted: [], offersAlternates: false });
    expect(unk.overall).toBe("unknown");
  });
  it("yes without required evidence is not a pass", () => {
    const g = evaluateGates(Q, [a("q1", "Yes"), a("q3", "No"), a("q4", "Yes")], { categoriesQuoted: [], offersAlternates: false });
    expect(g.overall).toBe("unknown");
  });
  it("spec-sheet gate applies only when alternates are offered", () => {
    const g = evaluateGates(Q, [a("q1", "Yes"), a("q3", "No"), a("q4", "Yes", "iso.pdf"), a("q6", null, null, "partial")], { categoriesQuoted: [], offersAlternates: true });
    expect(g.checks.find((c) => c.q_no === 6)?.result).toBe("unknown");
  });
});

const L = (id: string, last = 100): LineInput => ({
  id, line_no: 1, code: `C-${id}`, category: "Fasteners", manufacturer: null, mpn: null, uom_requested: "piece", uom_base: "piece",
  pack_options: [], gst_rate: 18, annual_qty: 10, last_po: { unit_price_inr: last, vendor_name: "X", po_date: "2026-11-06", po_number: null },
});
const q = (vendor_id: string, rfx_line_id: string, price: number | null, extra: Partial<NormalizedQuote> = {}): NormalizedQuote => ({
  rfx_line_id, vendor_id, is_alternate: false, unit_price_inr_ex_gst: price, landed_unit_price_inr: price, line_total_inr: price == null ? null : price * 10,
  status: price == null ? "missing" : "confirmed", lead_time_days: null, source_item_ids: [], offered_brand: null, confidence: 0.95,
  conversion: { formula: "", inputs: {}, steps: [], notes: [], landed_steps: [] }, flags: [], ...extra,
});

describe("exceptions", () => {
  it("every type has a severity", () => {
    for (const t of EXCEPTION_TYPES) expect(SEVERITY[t]).toBeDefined();
  });
  it("outlier uses the median of 3+ quotes, else the last PO", () => {
    const line = L("L1");
    expect(outlierReference(line, [q("A", "L1", 2300), q("B", "L1", 2280), q("C", "L1", 228.7)])?.value).toBe(2280);
    expect(outlierReference(line, [q("A", "L1", 2300), q("B", "L1", 2280)])?.basis).toContain("last PO");
    const ex = buildExceptions({
      lines: [line], vendors: [], quotes: [q("A", "L1", 2300), q("B", "L1", 2280), q("C", "L1", 228.7)], facts: {}, gates: {}, conflictingAnswers: {},
    });
    expect(ex.map((e) => `${e.vendor_id}:${e.type}:${e.severity}`)).toEqual(["C:price_outlier:red"]);
    expect(ex[0].message).toContain("decimal slip");
  });
  it("vendor-level terms become exceptions", () => {
    const facts = analyzeTerms([
      { vendor_id: "A", term_type: "validity", value: { text: "30 days", amount: 30, unit: "days" }, condition: null },
      { vendor_id: "A", term_type: "escalation", value: { text: "steel index" }, condition: null },
      { vendor_id: "A", term_type: "discount", value: { text: "2.5% above INR 10,00,000", amount: 2.5 }, condition: null },
      { vendor_id: "A", term_type: "lead_time", value: { text: "15 days", amount: 15, unit: "days" }, condition: null },
      { vendor_id: "A", term_type: "lead_time", value: { text: "7 days", amount: 7, unit: "days" }, condition: null },
    ]);
    const ex = buildExceptions({ lines: [L("L1")], vendors: [{ id: "A", short_code: "V9", name: "A" }], quotes: [q("A", "L1", 100)], facts: { A: facts }, gates: {}, conflictingAnswers: {} });
    expect(ex.map((e) => e.type).sort()).toEqual(["conditional_discount", "conflicting_values", "escalation_clause", "validity_short"]);
  });
});
