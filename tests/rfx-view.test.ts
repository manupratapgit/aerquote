import { describe, expect, it } from "vitest";
import { liveColumns, qtyLabel, replyStatus } from "@/lib/rfx/view";
import type { CompareQuote } from "@/lib/compare/l1";

const q = (vendor_id: string, rfx_line_id: string, price: number | null, p: Partial<CompareQuote> = {}): CompareQuote => ({
  vendor_id, rfx_line_id, is_alternate: false, unit_price_inr_ex_gst: price, landed_unit_price_inr: price, status: "confirmed", ...p,
});

describe("RFx tab live columns", () => {
  it("counts vendors with a countable price and names L1", () => {
    const r = liveColumns(["L1", "L2"], [q("A", "L1", 10), q("B", "L1", 9), q("C", "L1", 8, { status: "assumed" }), q("A", "L2", null, { status: "missing" })]);
    expect(r[0]).toMatchObject({ quotes_received: 2, l1_vendor_id: "B", l1_price: 9 });
    expect(r[1]).toMatchObject({ quotes_received: 0, l1_vendor_id: null });
  });
  it("holds out open outliers and alternates, as Compare does by default", () => {
    const r = liveColumns(["L1"], [q("A", "L1", 5, { held: true }), q("B", "L1", 6, { is_alternate: true }), q("C", "L1", 7)]);
    expect(r[0]).toMatchObject({ quotes_received: 1, l1_vendor_id: "C" });
  });
  it("counts a vendor once even with a genuine and an accepted row", () => {
    expect(liveColumns(["L1"], [q("A", "L1", 5), q("A", "L1", 6, { status: "accepted_by_buyer" })])[0].quotes_received).toBe(1);
  });
});

describe("RFx tab labels", () => {
  it("calls spot-buy quantities totals", () => {
    expect(qtyLabel("Spot buy")).toBe("Total qty");
    expect(qtyLabel("Annual rate contract")).toBe("Annual qty");
    expect(qtyLabel(null)).toBe("Annual qty");
  });
  it("reads reply status from the vendor's files", () => {
    expect(replyStatus([])).toEqual({ kind: "none" });
    expect(replyStatus(["2026-12-03T10:00:00Z", "2026-12-01T09:00:00Z"])).toEqual({ kind: "replied", at: "2026-12-01T09:00:00Z", files: 2 });
  });
});
