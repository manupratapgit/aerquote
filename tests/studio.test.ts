import { describe, expect, it } from "vitest";
import { applyOps, missingFields, proposeLines, type MasterItem, type StudioState } from "@/lib/studio/studio";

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
});
