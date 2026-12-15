import { describe, expect, it } from "vitest";
import { applyOps, applyScope, blockers, linesFromTable, missingFields, proposeLines, type LibraryQuestion, type MasterItem, type StudioState } from "@/lib/studio/studio";

const items: MasterItem[] = [
  { id: "1", code: "NAC-BRG-0101", category: "Bearings", description: "Ball bearing 6205", manufacturer: "SKF", mpn: "6205-2RSH/C3", uom_base: "piece", pack_options: [{ qty: 10, unit: "pack", label: "pack of 10" }], approved_alternates: [], last_qty: 6000 },
  { id: "2", code: "NAC-LUB-0401", category: "Lubricants", description: "Hydraulic oil 68", manufacturer: "Castrol", mpn: null, uom_base: "litre", pack_options: [{ qty: 210, unit: "barrel", label: "barrel of 210 L" }], approved_alternates: [], last_qty: null },
];
const empty: StudioState = { title: "t", categories: [], plant: null, contract_type: null, delivery_plan: null, due_date: null, lines: [], questionnaire: [], terms: {}, intake_done: [] };

describe("RFx Studio rules", () => {
  it("proposes lines from the item master with last year's quantity", () => {
    const lines = proposeLines(items, ["Bearings", "Lubricants"]);
    expect(lines.map((l) => [l.item_code, l.annual_qty])).toEqual([["NAC-BRG-0101", 6000], ["NAC-LUB-0401", null]]);
    expect(missingFields({ ...empty, lines })).toEqual([{ line_no: 2, item_code: "NAC-LUB-0401", fields: ["annual quantity"] }]);
  });

  it("never adds an item the master does not have", () => {
    const r = applyOps(empty, [{ op: "add", item_code: "SKF-9999", annual_qty: 10, uom: null, notes: null }], items);
    expect(r.state.lines).toHaveLength(0);
    expect(r.rejected[0]).toMatch(/not in the item master/);
  });

  it("adds, updates and removes with unit checks", () => {
    let r = applyOps(empty, [{ op: "add", item_code: "nac-lub-0401", annual_qty: 4200, uom: "barrel of 210 L", notes: null }], items);
    expect(r.state.lines[0]).toMatchObject({ item_code: "NAC-LUB-0401", annual_qty: 4200, uom: "barrel of 210 L" });
    r = applyOps(r.state, [{ op: "update", line_no: 1, annual_qty: null, uom: "drum", notes: null }], items);
    expect(r.rejected[0]).toMatch(/not a unit/);
    expect(r.state.lines[0].uom).toBe("barrel of 210 L");
    r = applyOps(r.state, [{ op: "add", item_code: "NAC-BRG-0101", annual_qty: null, uom: null, notes: null }, { op: "remove", line_no: 1 }], items);
    expect(r.state.lines.map((l) => l.item_code)).toEqual(["NAC-BRG-0101"]);
    expect(r.state.lines[0].annual_qty).toBe(6000);
  });

  it("sets scope only from the form's own option lists, and marks those intake questions answered", () => {
    const library: LibraryQuestion[] = [
      { key: "gst", text: "GST?", type: "yes_no", is_gate: true, gate_rule: { expect: "yes" }, categories: null, tags: [] },
      { key: "dealer", text: "Authorised dealer?", type: "file", is_gate: true, gate_rule: { expect: "yes", requires_evidence: true }, categories: ["Bearings"], tags: [] },
    ];
    const ctx = { categories: ["Bearings", "Lubricants"], library, master: items, today: "2026-12-15" };
    const r = applyScope(empty, { title: "  Test RFQ ", categories: ["lubricants", "Paint"], plant: "hosur", contract_type: "Rental", delivery_plan: null, due_date: "2026-12-01", add_questionnaire: true }, ctx);
    expect(r.state).toMatchObject({ title: "Test RFQ", categories: ["Lubricants"], plant: "Hosur", contract_type: null });
    expect(r.state.questionnaire.map((q) => q.text)).toEqual(["GST?"]); // no bearing lines yet, so the dealer question is not suggested
    expect(r.state.intake_done.sort()).toEqual(["category", "plant", "questionnaire"]);
    expect(r.rejected.join(" ")).toMatch(/Paint is not a category/);
    expect(r.rejected.join(" ")).toMatch(/"Rental" is not a contract type option/);
    expect(r.rejected.join(" ")).toMatch(/must be after today/);
  });

  it("says what still stops sending, and nothing once it is ready", () => {
    const T = "2026-12-15";
    const scope = { categories: ["Lubricants"], plant: "Hosur", contract_type: "Spot buy", delivery_plan: "Single delivery", due_date: "2026-12-29" };
    expect(blockers({ ...empty, ...scope }, T)).toEqual(["Add at least one line."]);
    const lines = proposeLines(items, ["Lubricants"]);
    expect(blockers({ ...empty, ...scope, lines }, T)).toEqual(["Fill in line 1 annual quantity."]);
    const ready = { ...empty, ...scope, lines: [{ ...lines[0], annual_qty: 90 }], questionnaire: [{ q_no: 1, text: "GST?", type: "yes_no" as const, is_gate: true, gate_rule: null, applies_to_category: null }] };
    expect(blockers(ready, T)).toEqual([]);
    expect(blockers({ ...ready, title: " " }, T)).toEqual(["Give the RFQ a title."]);
  });

  describe("each scope field is required to send", () => {
    const T = "2026-12-15";
    const ready = {
      ...empty, categories: ["Lubricants"], plant: "Hosur", contract_type: "Spot buy", delivery_plan: "Single delivery", due_date: "2026-12-29",
      lines: [{ ...proposeLines(items, ["Lubricants"])[0], annual_qty: 90 }],
      questionnaire: [{ q_no: 1, text: "GST?", type: "yes_no" as const, is_gate: true, gate_rule: null, applies_to_category: null }],
    };
    it.each([
      ["categories", { categories: [] }, "Pick at least one category."],
      ["plant", { plant: null }, "Choose the delivery plant."],
      ["contract type", { contract_type: null }, "Choose the contract type."],
      ["delivery plan", { delivery_plan: null }, "Choose the delivery plan."],
      ["due date", { due_date: null }, "Set the quote due date."],
      ["due date today", { due_date: "2026-12-15" }, "The quote due date must be after today."],
      ["due date in the past", { due_date: "2026-12-01" }, "The quote due date must be after today."],
      ["due date over 60 days", { due_date: "2027-02-14" }, "The quote due date must be within 60 days."],
    ])("missing %s", (_, change, msg) => {
      expect(blockers({ ...ready, ...change } as StudioState, T)).toEqual([msg]);
    });
    it("accepts tomorrow and exactly 60 days out", () => {
      expect(blockers({ ...ready, due_date: "2026-12-16" }, T)).toEqual([]);
      expect(blockers({ ...ready, due_date: "2027-02-13" }, T)).toEqual([]);
    });
  });
});

describe("spot buy wording", () => {
  it("does not call a spot-buy quantity yearly", () => {
    const item = { code: "NAC-X-1", description: "Thing", category: "C", uom_base: "piece", pack_options: [], last_qty: null } as unknown as MasterItem;
    const base = { lines: [], contract_type: "Spot buy" } as unknown as StudioState;
    expect(applyOps(base, [{ op: "add", item_code: "NAC-X-1", annual_qty: 10, uom: null, notes: null }], [item]).applied[0]).not.toMatch(/a year/);
    expect(applyOps({ ...base, contract_type: "Annual rate contract" }, [{ op: "add", item_code: "NAC-X-1", annual_qty: 10, uom: null, notes: null }], [item]).applied[0]).toMatch(/a year/);
  });
});

describe("line list from a table", () => {
  it("reads code, quantity and unit columns under common names", () => {
    const r = linesFromTable([{ item_code: "NAC-BRG-0101", quantity: "1,200", uom: "Piece" }, { item_code: "NAC-X", quantity: "abc" }, { quantity: "5" }]);
    if (!r.ok) throw new Error(r.error);
    expect(r.ops[0]).toMatchObject({ op: "add", item_code: "NAC-BRG-0101", annual_qty: 1200, uom: "piece" });
    expect(r.ops[1]).toMatchObject({ item_code: "NAC-X", annual_qty: null });
    expect(r.skipped).toHaveLength(2);
  });
  it("needs an item code column", () => {
    expect(linesFromTable([{ name: "bolt", qty: "4" }]).ok).toBe(false);
  });
});

describe("optional questionnaire", () => {
  it("does not block sending without questions", () => {
    const ready: StudioState = { ...empty, categories: ["Lubricants"], plant: "Hosur", contract_type: "Spot buy", delivery_plan: "Single delivery", due_date: "2026-12-29", lines: [{ item_code: "NAC-LUB-0401", uom: "litre", annual_qty: 90, notes: null }] };
    expect(blockers(ready, "2026-12-15")).toEqual([]);
  });
});
