import { describe, it, expect } from "vitest";
import { l1ByLine, l1Summary, vendorTotal, type CompareQuote, type CompareLine } from "@/lib/compare/l1";

const lines: CompareLine[] = [
  { id: "L1", annual_qty: 10, last_po_price: 100 },
  { id: "L2", annual_qty: 5, last_po_price: 50 },
];
const q = (vendor_id: string, rfx_line_id: string, p: number | null, status: CompareQuote["status"] = "confirmed", is_alternate = false, landed?: number): CompareQuote => ({
  vendor_id, rfx_line_id, is_alternate, unit_price_inr_ex_gst: p, landed_unit_price_inr: landed ?? p, status,
});

describe("L1 and totals", () => {
  const quotes = [
    q("A", "L1", 90), q("B", "L1", 80, "inferred"), q("C", "L1", 70, "confirmed", true, 75),
    q("A", "L2", 55), q("B", "L2", 45, "low_confidence"),
  ];
  it("only trusted values count; alternates only when asked", () => {
    const l1 = l1ByLine(lines, quotes, { basis: "ex_gst", includeAlternates: false });
    expect(l1.map((x) => [x.vendor_id, x.price])).toEqual([["A", 90], ["A", 55]]);
    const withAlt = l1ByLine(lines, quotes, { basis: "ex_gst", includeAlternates: true });
    expect(withAlt[0]).toMatchObject({ vendor_id: "C", price: 70, is_alternate: true });
  });
  it("summary states coverage and savings vs last PO", () => {
    const s = l1Summary(lines, quotes, { basis: "ex_gst", includeAlternates: false });
    expect(s).toMatchObject({ total: 1175, linesCounted: 2, linesTotal: 2, lastPoTotal: 1250, savings: 75, savingsPct: 6 });
  });
  it("vendor total counts only its trusted lines", () => {
    expect(vendorTotal("B", lines, quotes, { basis: "ex_gst", includeAlternates: false })).toEqual({ total: 0, linesCounted: 0, linesTotal: 2 });
    expect(vendorTotal("A", lines, quotes, { basis: "landed", includeAlternates: false })).toEqual({ total: 1175, linesCounted: 2, linesTotal: 2 });
  });
  it("an open outlier is held out of L1", () => {
    const l1 = l1ByLine(lines, [q("A", "L1", 90), { ...q("C", "L1", 9), held: true }], { basis: "ex_gst", includeAlternates: false });
    expect(l1[0]).toMatchObject({ vendor_id: "A", price: 90 });
  });
  it("accepted_by_buyer counts", () => {
    const s = l1Summary(lines, [q("B", "L1", 80, "accepted_by_buyer")], { basis: "ex_gst", includeAlternates: false });
    expect(s.linesCounted).toBe(1);
  });
});
