import { describe, expect, it } from "vitest";
import type { MasterItem, StudioState } from "@/lib/studio/studio";
import {
  addCustomQuestion, addQuestions, applyQuestionOps, editQuestion, fromLibrary, moveQuestion, questionnaireNote, removeQuestion,
  staleQuestions, suggestQuestions, validateQuestion, type LibraryQuestion,
} from "@/lib/studio/questions";

const master: MasterItem[] = [
  { id: "1", code: "BRG-1", category: "Bearings", description: "Bearing", manufacturer: "SKF", mpn: "6205", uom_base: "piece", pack_options: [], approved_alternates: [], last_qty: null },
  { id: "2", code: "ELE-1", category: "Electrical", description: "MCB", manufacturer: "X", mpn: "Y", uom_base: "piece", pack_options: [], approved_alternates: [], last_qty: null },
];
const lib: LibraryQuestion[] = [
  { key: "gst", text: "Is your GST registration active?", type: "yes_no", is_gate: true, gate_rule: { expect: "yes" }, categories: null, tags: [] },
  { key: "brg", text: "Mill test certificates for bearings?", type: "yes_no", is_gate: false, gate_rule: null, categories: ["Bearings"], tags: [] },
  { key: "ele", text: "BIS certificate for switchgear?", type: "file", is_gate: true, gate_rule: { expect: "yes", requires_evidence: true }, categories: ["Electrical"], tags: [] },
];
const line = (item_code: string) => ({ item_code, uom: "piece", annual_qty: 1, notes: null });
const base: StudioState = { title: "t", categories: [], plant: null, contract_type: null, delivery_plan: null, due_date: null, lines: [line("BRG-1")], questionnaire: [], terms: {}, intake_done: [] };

describe("questionnaire suggestions follow the items", () => {
  it("suggests all-category questions and those for the line categories", () => {
    expect(suggestQuestions(base.lines, master, lib).map((q) => q.key)).toEqual(["gst", "brg"]);
    expect(suggestQuestions([line("BRG-1"), line("ELE-1")], master, lib).map((q) => q.key)).toEqual(["gst", "brg", "ele"]);
  });
  it("leaves out questions already on the RFQ", () => {
    const s = addQuestions(base, [fromLibrary(lib[0])]);
    expect(suggestQuestions(s.lines, master, lib, s.questionnaire).map((q) => q.key)).toEqual(["brg"]);
  });
  it("adds once and numbers in order", () => {
    const s = addQuestions(addQuestions(base, [fromLibrary(lib[0]), fromLibrary(lib[1])]), [fromLibrary(lib[0])]);
    expect(s.questionnaire.map((q) => [q.q_no, q.library_key])).toEqual([[1, "gst"], [2, "brg"]]);
  });
});

describe("buyer edits", () => {
  const two = addQuestions(base, [fromLibrary(lib[0]), fromLibrary(lib[1])]);
  it("validates gate settings", () => {
    expect(validateQuestion({ text: "Any blacklisting?", type: "yes_no", is_gate: true, expect: "no" })).toMatchObject({ ok: true, value: { gate_rule: { expect: "no" } } });
    expect(validateQuestion({ text: "Any blacklisting?", type: "yes_no", is_gate: true })).toMatchObject({ ok: false });
    expect(validateQuestion({ text: "ISO certificate?", type: "file", is_gate: true })).toMatchObject({ ok: true, value: { gate_rule: { expect: "yes", requires_evidence: true } } });
    expect(validateQuestion({ text: "Capacity per month?", type: "number", is_gate: true })).toMatchObject({ ok: false });
    expect(validateQuestion({ text: "  ", type: "text", is_gate: false })).toMatchObject({ ok: false });
  });
  it("adds a custom question at the end", () => {
    const r = addCustomQuestion(two, { text: "Do you hold stock in Pune?", type: "yes_no", is_gate: false });
    expect(r.state.questionnaire.map((q) => q.q_no)).toEqual([1, 2, 3]);
    expect(r.state.questionnaire[2]).toMatchObject({ origin: "buyer", library_key: null, gate_rule: null });
  });
  it("edits text and gate, and the question becomes the buyer's", () => {
    const r = editQuestion(two, 2, { is_gate: true, expect: "yes", text: "Mill test certificates with every lot?" });
    expect(r.state.questionnaire[1]).toMatchObject({ text: "Mill test certificates with every lot?", is_gate: true, gate_rule: { expect: "yes" }, origin: "buyer" });
    expect(editQuestion(two, 9, { text: "x" }).rejected[0]).toMatch(/no question 9/);
  });
  it("removes and renumbers; moves up and down", () => {
    expect(removeQuestion(two, 1).state.questionnaire.map((q) => [q.q_no, q.library_key])).toEqual([[1, "brg"]]);
    expect(moveQuestion(two, 2, "up").questionnaire.map((q) => [q.q_no, q.library_key])).toEqual([[1, "brg"], [2, "gst"]]);
    expect(moveQuestion(two, 1, "up")).toBe(two);
  });
});

describe("lines removed", () => {
  it("notes suggested questions whose category has no lines, and never removes them", () => {
    const s = addQuestions({ ...base, lines: [line("BRG-1"), line("ELE-1")] }, [fromLibrary(lib[1]), fromLibrary(lib[2])]);
    const after = { ...s, lines: [line("BRG-1")] };
    expect(staleQuestions(after, master)).toEqual([{ q_no: 2, note: "No lines in Electrical any more" }]);
    expect(after.questionnaire).toHaveLength(2);
  });
  it("does not flag the buyer's own questions", () => {
    const s = editQuestion(addQuestions({ ...base, lines: [line("ELE-1")] }, [fromLibrary(lib[2])]), 1, { text: "BIS certificate number for switchgear?" }).state;
    expect(staleQuestions({ ...s, lines: [] }, master)).toEqual([]);
  });
});

describe("optional questionnaire", () => {
  it("is a note, not a blocker", () => {
    expect(questionnaireNote(base)).toBe("No questionnaire: every vendor is treated as qualified.");
    expect(questionnaireNote(addQuestions(base, [fromLibrary(lib[0])]))).toBeNull();
  });
});

describe("co-pilot question ops", () => {
  it("adds from the library by key, custom questions, edits and removes", () => {
    const r = applyQuestionOps(base, [
      { op: "add_question", library_key: "gst" },
      { op: "add_question", text: "Do you keep MSDS on file?", type: "yes_no", is_gate: false },
      { op: "add_question", library_key: "nope" },
    ], lib);
    expect(r.state.questionnaire.map((q) => q.q_no)).toEqual([1, 2]);
    expect(r.rejected[0]).toMatch(/not in the question library/);
    const r2 = applyQuestionOps(r.state, [{ op: "remove_question", q_no: 1 }, { op: "remove_question", q_no: 2 }], lib);
    expect(r2.state.questionnaire).toEqual([]);
  });
});

import { evaluateGates } from "@/lib/exceptions/gates";
describe("no gate questions", () => {
  it("every vendor passes, with a reason the buyer can read", () => {
    const r = evaluateGates([], [], { categoriesQuoted: ["Bearings"], offersAlternates: false });
    expect(r.overall).toBe("pass");
    expect(r.reasons[0]).toMatch(/No gate questions/);
  });
});
