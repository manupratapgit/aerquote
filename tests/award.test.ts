import { describe, expect, it } from "vitest";
import { buildAward } from "@/lib/award/award";
import { runScenario, type ScenarioLine, type ScenarioVendor } from "@/lib/scenarios/engine";
import type { CompareQuote } from "@/lib/compare/l1";

const lines: ScenarioLine[] = [
  { id: "a", line_no: 1, code: "A", category: "x", annual_qty: 100, last_po_price: 10 },
  { id: "b", line_no: 2, code: "B", category: "x", annual_qty: 50, last_po_price: 20 },
  { id: "c", line_no: 3, code: "C", category: "x", annual_qty: 10, last_po_price: null },
];
const vendors: ScenarioVendor[] = [
  { id: "v1", short_code: "V1", name: "One", gate: "pass" },
  { id: "v2", short_code: "V2", name: "Two", gate: "pass" },
  { id: "v3", short_code: "V3", name: "Three", gate: "fail" },
];
const q = (vendor_id: string, rfx_line_id: string, p: number, extra: Partial<CompareQuote> = {}): CompareQuote => ({ vendor_id, rfx_line_id, is_alternate: false, unit_price_inr_ex_gst: p, landed_unit_price_inr: p, status: "confirmed", ...extra });
const quotes = [q("v1", "a", 9), q("v2", "a", 9.5), q("v1", "b", 21), q("v2", "b", 19, { status: "converted" }), q("v1", "c", 5), q("v3", "a", 8)];
const params = { strategy: "l1_per_line" as const, basis: "unit_ex_gst" as const, eligible: { quality_gate_pass: true } };
const base = { lines, vendors, quotes, usdQuotes: new Set(["v2|b"]), exceptions: [] };

describe("award", () => {
  const sc = runScenario(lines, vendors, quotes, params);

  it("equals its scenario when there are no overrides", () => {
    const a = buildAward({ ...base, scenario: sc, overrides: [] });
    expect(a.total).toBe(sc.total);
    expect(a.savings).toBe(sc.savings);
    expect(a.by_vendor).toEqual(sc.by_vendor);
  });

  it("applies an override with a reason and recomputes totals and savings", () => {
    const a = buildAward({ ...base, scenario: sc, overrides: [{ line_no: 1, to: "V2", reason: "Incumbent warehouse at Chakan" }] });
    const row = a.rows.find((r) => r.line_no === 1)!;
    expect(row.vendor).toBe("V2");
    expect(row.overridden).toEqual({ from: "V1", reason: "Incumbent warehouse at Chakan" });
    expect(a.total).toBe(r(950 + 950 + 50));
    expect(a.savings).toBe(r(1000 + 1000 - 950 - 950));
  });

  it("refuses an override without a reason or without a countable price", () => {
    expect(() => buildAward({ ...base, scenario: sc, overrides: [{ line_no: 1, to: "V2", reason: " " }] })).toThrow(/reason/);
    expect(() => buildAward({ ...base, scenario: sc, overrides: [{ line_no: 3, to: "V2", reason: "x" }] })).toThrow(/no price/);
  });

  it("flags FX exposure, single source and awards outside the scenario", () => {
    const a = buildAward({ ...base, scenario: sc, overrides: [{ line_no: 1, to: "V3", reason: "Engineering preference" }] });
    const risk = (k: string) => a.risks.find((x) => x.key === k)!;
    expect(risk("fx_exposure").level).toBe("amber"); // line 2 from V2 in USD
    expect(risk("single_source").detail).toContain("line 3 V1");
    expect(risk("outside_scenario").level).toBe("red");
  });
});

function r(n: number) {
  return Math.round(n * 100) / 100;
}
