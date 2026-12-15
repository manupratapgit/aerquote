import { describe, expect, it } from "vitest";
import { exclusion, recencyWeight, suggestVendors, thinCategories, topSuggested, vendorStats, type DirVendor, type PoRow, type RfqRecord } from "@/lib/studio/suggest";

const T = "2026-12-15";
const v = (id: string, categories: string[], extra: Partial<DirVendor> = {}): DirVendor => ({
  id, short_code: id.toUpperCase(), name: id, city: null, state: null, categories, gstin: null, gstin_status: "active", rating: 4, active: true, blacklisted: false, status_note: null, ...extra,
});
const vendors = [
  v("v1", ["Bearings", "Lubricants"]),
  v("v2", ["Bearings"]),
  v("v3", ["Lubricants"]),
  v("v9", ["Bearings", "Lubricants"], { active: false, status_note: "Inactive: GST suspended" }),
  v("v10", ["Bearings", "Lubricants"], { blacklisted: true, status_note: "Blacklisted: audit" }),
  v("v6", ["Paint"]),
];
const lines = [{ item_code: "B1", category: "Bearings" }, { item_code: "B2", category: "Bearings" }, { item_code: "L1", category: "Lubricants" }];
const pos: PoRow[] = [
  { vendor_id: "v1", item_code: "B1", category: "Bearings", value: 100_000, po_date: "2026-11-06" },
  { vendor_id: "v1", item_code: "L1", category: "Lubricants", value: 50_000, po_date: "2026-11-06" },
  { vendor_id: "v2", item_code: "B2", category: "Bearings", value: 100_000, po_date: "2026-02-12" }, // old quarter
  { vendor_id: "v2", item_code: "B2", category: "Bearings", value: 999_999, po_date: "2025-06-01" }, // older than a year
  { vendor_id: "v6", item_code: "P1", category: "Paint", value: 500_000, po_date: "2026-11-06" }, // not this RFQ's categories
];
const rfqs: RfqRecord[] = [
  { rfx_id: "r1", issued_on: "2026-06-01", vendor_id: "v1", replied: true, gate_failed: false },
  { rfx_id: "r2", issued_on: "2026-09-01", vendor_id: "v1", replied: true, gate_failed: false },
  { rfx_id: "r1", issued_on: "2026-06-01", vendor_id: "v3", replied: true, gate_failed: true },
  { rfx_id: "r2", issued_on: "2026-09-01", vendor_id: "v3", replied: true, gate_failed: true },
  { rfx_id: "r2", issued_on: "2026-09-01", vendor_id: "v2", replied: false, gate_failed: false },
];

describe("suggested vendors", () => {
  const s = suggestVendors(lines, vendors, { pos, rfqs }, T);
  const by = new Map(s.map((x) => [x.vendor_id, x]));
  it("scores coverage 40, history 30, behaviour 20, incumbent 10", () => {
    // v1: both categories, most weighted spend, replied and passed twice, last supplier on 2 of 3 lines
    expect(by.get("v1")!.parts).toEqual({ coverage: 40, history: 30, behaviour: 20, incumbent: 6.67 });
    expect(by.get("v1")!.score).toBe(96.67);
    // v2: one of two categories; its in-window PO is 10 months old (weight 0.25): 25,000 against v1's 150,000
    expect(by.get("v2")!.parts).toEqual({ coverage: 20, history: 5, behaviour: 0, incumbent: 3.33 });
  });
  it("ranks eligible vendors first, with 1 to 3 reason chips", () => {
    expect(s.map((x) => x.vendor_id)).toEqual(["v1", "v2", "v6", "v9", "v10", "v3"]);
    expect(by.get("v1")!.reasons).toEqual(["Covers all 2 categories", "INR 1.5 L bought in 12 months", "Replied to 2 of 2 RFQs, gates passed"]);
    for (const x of s) expect(x.reasons.length).toBeLessThanOrEqual(3);
  });
  it("excludes inactive, blacklisted and vendors that failed the gates on their last two RFQs, with the reason", () => {
    expect(by.get("v9")!.excluded).toBe("Inactive: GST suspended");
    expect(by.get("v10")!.excluded).toBe("Blacklisted: audit");
    expect(by.get("v3")!.excluded).toBe("Failed the quality gates on its last two RFQs");
    expect(exclusion(vendors[0], rfqs)).toBeNull();
  });
  it("pre-selects the top eligible vendors that cover a category", () => {
    expect(topSuggested(s)).toEqual(["v1", "v2"]);
  });
  it("purchases outside the RFQ's categories do not count", () => {
    expect(by.get("v6")!.parts.history).toBe(0);
  });
});

describe("helpers", () => {
  it("weights recent quarters more and ignores POs older than a year", () => {
    expect([recencyWeight("2026-11-06", T), recencyWeight("2026-08-11", T), recencyWeight("2026-05-14", T), recencyWeight("2026-02-12", T), recencyWeight("2025-11-01", T)]).toEqual([1, 0.75, 0.5, 0.25, 0]);
  });
  it("warns when a category has fewer than two selected vendors", () => {
    expect(thinCategories(["Bearings", "Lubricants", "Bearings"], [vendors[0], vendors[1]])).toEqual(["Only 1 vendor covers Lubricants"]);
    expect(thinCategories(["Paint"], [vendors[0]])).toEqual(["No selected vendor covers Paint"]);
  });
  it("directory columns", () => {
    expect(vendorStats("v2", pos, rfqs, T)).toEqual({ last_order: "2026-02-12", spend_12m: 100000, rfqs_invited: 1, rfqs_replied: 0 });
  });
});
