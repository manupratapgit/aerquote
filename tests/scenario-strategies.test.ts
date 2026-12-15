import { describe, expect, it } from "vitest";
import { runScenario, subsets, STRATEGY_LABEL, type ScenarioLine, type ScenarioVendor } from "@/lib/scenarios/engine";
import type { CompareQuote } from "@/lib/compare/l1";

const lines: ScenarioLine[] = [
  { id: "L1", line_no: 1, code: "A", category: "X", annual_qty: 100, last_po_price: 10 },
  { id: "L2", line_no: 2, code: "B", category: "X", annual_qty: 100, last_po_price: 20 },
  { id: "L3", line_no: 3, code: "C", category: "Y", annual_qty: 100, last_po_price: 30 },
];
const vendors: ScenarioVendor[] = [
  { id: "a", short_code: "V1", name: "Alpha", gate: "pass" },
  { id: "b", short_code: "V2", name: "Beta", gate: "pass" },
  { id: "c", short_code: "V3", name: "Gamma", gate: "pass" },
];
const q = (vendor_id: string, rfx_line_id: string, p: number | null, lead: number | null = null): CompareQuote => ({
  vendor_id, rfx_line_id, is_alternate: false, unit_price_inr_ex_gst: p, landed_unit_price_inr: p, status: p == null ? "missing" : "confirmed", lead_time_days: lead,
});
// V1 cheapest and slow; V2 a little dearer and fast; V3 dear and fastest on line 1, no lead time on line 3
const quotes = [
  q("a", "L1", 9, 30), q("a", "L2", 19, 30), q("a", "L3", 28, 30),
  q("b", "L1", 9.5, 7), q("b", "L2", 20, 7), q("b", "L3", null),
  q("c", "L1", 12, 2), q("c", "L2", 25, null), q("c", "L3", 29, null),
];
const run = (p: Parameters<typeof runScenario>[3]) => runScenario(lines, vendors, quotes, p);
const alloc = (r: ReturnType<typeof run>) => r.allocation.map((a) => `${a.line_no}:${a.vendor}`);

describe("every result", () => {
  it("reports average and worst lead time, vendors used and largest share", () => {
    const r = run({ strategy: "l1_per_line", basis: "unit_ex_gst" });
    expect(alloc(r)).toEqual(["1:V1", "2:V1", "3:V1"]);
    expect([r.avg_lead_time_days, r.worst_lead_time_days, r.vendors_used, r.max_share_pct, r.no_lead_time_lines]).toEqual([30, 30, 1, 100, []]);
    expect(r.method[0]).toBe(`Strategy: ${STRATEGY_LABEL.l1_per_line}`);
  });
});

describe("Fastest delivery", () => {
  it("takes the shortest stated lead time per line and lists lines with none stated", () => {
    const r = run({ strategy: "least_lead_time", basis: "unit_ex_gst" });
    expect(alloc(r)).toEqual(["1:V3", "2:V2", "3:V1"]);
    expect(r.avg_lead_time_days).toBe(13);
    expect(r.worst_lead_time_days).toBe(30);
    expect(r.vs_cost_saving).toEqual({ l1_same_lines: 5600, premium: 300 + 100, premium_pct: 7.14 });
  });
  it("a price premium cap keeps faster quotes within reach of the line's lowest price", () => {
    const r = run({ strategy: "least_lead_time", basis: "unit_ex_gst", constraints: { price_premium_cap_pct: 10 } });
    // line 1: V3 at 12 is 33% over 9, so V2 at 9.5 (5.6% over) is the fastest allowed
    expect(alloc(r)).toEqual(["1:V2", "2:V2", "3:V1"]);
    expect(r.vs_cost_saving!.premium).toBe(50 + 100);
  });
  it("ties go to the lower price; a line with no lead time anywhere goes to the lowest price and is listed", () => {
    const qs = [q("a", "L1", 10, 5), q("b", "L1", 9, 5), q("a", "L2", 20), q("b", "L2", 21)];
    const r = runScenario(lines.slice(0, 2), vendors, qs, { strategy: "least_lead_time", basis: "unit_ex_gst" });
    expect(alloc(r)).toEqual(["1:V2", "2:V1"]);
    expect(r.no_lead_time_lines).toEqual([2]);
  });
});

describe("Consolidation", () => {
  it("one vendor: the vendor covering most lines, then the cheapest", () => {
    const r = run({ strategy: "consolidation", basis: "unit_ex_gst", constraints: { max_vendors: 1 } });
    expect(alloc(r)).toEqual(["1:V1", "2:V1", "3:V1"]);
    expect(r.subset).toEqual({ vendors: ["V1"], evaluated: 3, possible: 3, capped: false });
  });
  it("two vendors with a share cap: the cheapest pair that can respect the cap", () => {
    const r = run({ strategy: "consolidation", basis: "unit_ex_gst", constraints: { max_vendors: 2, max_share_per_vendor: 60 } });
    expect(r.vendors_used).toBe(2);
    expect(r.max_share_pct).toBeLessThanOrEqual(60);
    expect(r.feasible).toBe(true);
    expect(r.subset!.possible).toBe(6);
  });
  it("lines the chosen vendors did not quote are uncovered, with the reason", () => {
    const qs = [q("a", "L1", 9), q("a", "L2", 19), q("b", "L3", 30)];
    const r = runScenario(lines, vendors, qs, { strategy: "consolidation", basis: "unit_ex_gst", constraints: { max_vendors: 1 } });
    expect(r.uncovered).toEqual([{ line_no: 3, code: "C", reason: "no countable quote from the chosen vendors" }]);
  });
  it("enumeration stops at the limit and says how many sets exist", () => {
    const many = Array.from({ length: 30 }, (_, i) => i);
    const { sets, possible } = subsets(many, 5, 5000);
    expect(sets).toHaveLength(5000);
    expect(possible).toBe(30 + 435 + 4060 + 27405 + 142506);
  });
});
