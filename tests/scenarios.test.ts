import { describe, it, expect } from "vitest";
import { runScenario, allocationChanges, type ScenarioLine, type ScenarioVendor } from "@/lib/scenarios/engine";
import type { CompareQuote } from "@/lib/compare/l1";

const lines: ScenarioLine[] = [
  { id: "L1", line_no: 1, code: "A", category: "X", annual_qty: 100, last_po_price: 10 },
  { id: "L2", line_no: 2, code: "B", category: "X", annual_qty: 100, last_po_price: 20 },
  { id: "L3", line_no: 3, code: "C", category: "Y", annual_qty: 100, last_po_price: 30 },
];
const vendors: ScenarioVendor[] = [
  { id: "a", short_code: "V1", name: "Alpha", gate: "pass" },
  { id: "b", short_code: "V2", name: "Beta", gate: "pass" },
  { id: "c", short_code: "V3", name: "Gamma", gate: "fail" },
];
const q = (vendor_id: string, rfx_line_id: string, p: number | null, extra: Partial<CompareQuote> = {}): CompareQuote => ({
  vendor_id, rfx_line_id, is_alternate: false, unit_price_inr_ex_gst: p, landed_unit_price_inr: p == null ? null : p * 1.1, status: p == null ? "missing" : "confirmed", ...extra,
});
const quotes = [
  q("a", "L1", 9), q("a", "L2", 19), q("a", "L3", 28),
  q("b", "L1", 9.5), q("b", "L2", 18), q("b", "L3", null),
  q("c", "L1", 5), q("c", "L2", 15), q("c", "L3", 25, { status: "inferred" }),
];

describe("scenarios", () => {
  it("L1 per line across all vendors, trust rule applied", () => {
    const r = runScenario(lines, vendors, quotes, { strategy: "l1_per_line", basis: "unit_ex_gst" });
    expect(r.allocation.map((a) => `${a.line_no}:${a.vendor}`)).toEqual(["1:V3", "2:V3", "3:V1"]);
    expect(r.total).toBe(500 + 1500 + 2800);
    expect(r.savings).toBe(6000 - 4800);
  });
  it("quality gate filter excludes failed vendors and says why", () => {
    const r = runScenario(lines, vendors, quotes, { strategy: "l1_per_line", basis: "unit_ex_gst", eligible: { quality_gate_pass: true } });
    expect(r.allocation.map((a) => a.vendor)).toEqual(["V1", "V2", "V1"]);
    expect(r.excluded_vendors).toEqual([{ vendor: "V3", reason: "quality gates fail" }]);
    expect(r.single_source_lines.map((s) => s.line_no)).toEqual([3]);
  });
  it("uncovered lines are listed with the reason", () => {
    const r = runScenario(lines, vendors, quotes, { strategy: "l1_per_line", basis: "unit_ex_gst", eligible: { exclude_vendor_ids: ["a"] } });
    expect(r.uncovered).toEqual([{ line_no: 3, code: "C", reason: "eligible quotes exist but none can count yet: V3 inferred" }]);
    expect(r.lines_covered).toBe(2);
  });
  it("split respects the share cap at least extra cost", () => {
    const r = runScenario(lines, vendors, quotes, { strategy: "split", basis: "unit_ex_gst", eligible: { quality_gate_pass: true }, constraints: { max_share_per_vendor: 55 } });
    for (const v of r.by_vendor) expect(v.share_pct).toBeLessThanOrEqual(55);
    expect(r.feasible).toBe(true);
    expect(r.allocation.map((a) => a.vendor)).toEqual(["V2", "V2", "V1"]); // line 1 moves: +INR 50, the cheapest fix
    expect(r.constraint_moves).toEqual(["Line 1: V1 to V2 (keeps V1 at or under 55%), cost +INR 50"]);
  });
  it("infeasible cap is reported, not hidden", () => {
    const r = runScenario(lines, vendors, quotes, { strategy: "split", basis: "unit_ex_gst", eligible: { quality_gate_pass: true }, constraints: { max_share_per_vendor: 20 } });
    expect(r.feasible).toBe(false);
  });
  it("single vendor options are ranked by coverage then total", () => {
    const r = runScenario(lines, vendors, quotes, { strategy: "single_vendor", basis: "landed" });
    expect(r.options!.map((o) => `${o.vendor}:${o.lines_covered}`)).toEqual(["V1:3", "V3:2", "V2:2"]);
    expect(r.options![0].total).toBe(r2((900 + 1900 + 2800) * 1.1));
  });
  it("is deterministic and reports allocation changes", () => {
    const a = runScenario(lines, vendors, quotes, { strategy: "l1_per_line", basis: "unit_ex_gst" });
    const b = runScenario(lines, vendors, quotes, { strategy: "l1_per_line", basis: "unit_ex_gst", eligible: { quality_gate_pass: true } });
    expect(JSON.stringify(a)).toBe(JSON.stringify(runScenario(lines, vendors, quotes, { strategy: "l1_per_line", basis: "unit_ex_gst" })));
    expect(allocationChanges(a, b)).toEqual([{ line_no: 1, code: "A", from: "V3", to: "V1" }, { line_no: 2, code: "B", from: "V3", to: "V2" }]);
  });
});

function r2(n: number) {
  return Math.round(n * 100) / 100;
}

import { fyQuarter, spendByQuarter, spendByGroup, type PoRow } from "@/lib/scenarios/spend";

describe("spend trend", () => {
  const pos: PoRow[] = [
    { item_code: "A", category: "X", vendor_name: "K", unit_price_inr: 10, qty: 100, po_date: "2026-08-11" },
    { item_code: "A", category: "X", vendor_name: "K", unit_price_inr: 11, qty: 100, po_date: "2026-11-06" },
    { item_code: "B", category: "Y", vendor_name: "S", unit_price_inr: 5, qty: 100, po_date: "2026-11-06" },
  ];
  it("labels Indian FY quarters", () => {
    expect([fyQuarter("2026-02-12"), fyQuarter("2026-05-14"), fyQuarter("2026-11-06")]).toEqual(["FY26 Q4", "FY27 Q1", "FY27 Q3"]);
  });
  it("savings vs previous quarter use this quarter's quantities", () => {
    const q = spendByQuarter(pos);
    expect(q.map((r) => [r.quarter, r.spend, r.savings_vs_prev_quarter, r.price_change_pct])).toEqual([["FY27 Q2", 1000, null, null], ["FY27 Q3", 1600, -100, 10]]);
    expect(q[1]).toMatchObject({ top_vendor: "K", top_vendor_share_pct: 68.75 });
  });
  it("groups by category or vendor", () => {
    expect(spendByGroup(pos, "category").map((g) => [g.group, g.spend, g.latest_quarter_spend])).toEqual([["X", 2100, 1100], ["Y", 500, 500]]);
  });
});
