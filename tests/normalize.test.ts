import { describe, it, expect } from "vitest";
import { parseUnit, resolveUnit, parseRfxUom } from "@/lib/normalize/units";
import { analyzeTerms, parseInrAmount, lineSaysFreightExtra } from "@/lib/normalize/terms";
import { normalizeVendor, groupBasis, type ItemInput, type LineInput, type NormalizeParams } from "@/lib/normalize/normalize";

const P: NormalizeParams = { fxUsdInr: 84.5, fxDate: "2026-12-15", dutyPct: 8.25, freightPct: 2 };
const NO_TERMS = analyzeTerms([]);

function line(over: Partial<LineInput> = {}): LineInput {
  return {
    id: "L1", line_no: 1, code: "NAC-FST-0201", category: "Fasteners", manufacturer: "Unbrako", mpn: "119351",
    uom_requested: "piece", uom_base: "piece", pack_options: [{ label: "box of 200", unit: "box", qty: 200 }], gst_rate: 18,
    annual_qty: 1000, last_po: { unit_price_inr: 4.6, vendor_name: "Kaveri Industrial Supplies", po_date: "2026-11-06", po_number: "PO-1" },
    ...over,
  };
}
function item(over: Partial<ItemInput> = {}): ItemInput {
  return {
    id: "I1", vendor_id: "V", scope: "line", group_text: null, raw_price: 905, raw_currency: "Rs", raw_uom: "box of 200", raw_pack_size: "200",
    raw_gst_text: "18", raw_lead_time: null, offered_brand: null, is_alternate: false, confidence: 0.95, reason: null, bundle_components: [],
    printed_price_before_correction: null, condition: null, received_at: "2026-12-01T00:00:00Z",
    mappings: [{ rfx_line_id: "L1", status: "auto", approved_alternate: false }], ...over,
  };
}
const V = { id: "V", short_code: "V9", name: "Test Vendor" };
const one = (it: ItemInput[], l = line(), terms = NO_TERMS) => normalizeVendor(V, [l], it, terms, [], P);

describe("units", () => {
  it("reads containers, sizes and plain units", () => {
    expect(parseUnit("box of 200", "200")).toMatchObject({ base: "piece", qty: 200, container: "box" });
    expect(parseUnit("18 kg pail", "18 kg")).toMatchObject({ base: "kg", qty: 18 });
    expect(parseUnit("20L pail", "20L")).toMatchObject({ base: "litre", qty: 20 });
    expect(parseUnit("210 L barrel", null)).toMatchObject({ base: "litre", qty: 210 });
    expect(parseUnit("no.", null)).toMatchObject({ base: "piece", qty: 1 });
    expect(parseUnit("ltr", null)).toMatchObject({ base: "litre", qty: 1 });
    expect(parseUnit("pair", null)).toMatchObject({ base: "piece", qty: 2 });
  });
  it("fills pack size from item master, then standard size as an assumption", () => {
    const opts = [{ label: "box of 100", unit: "box", qty: 100 }];
    expect(resolveUnit(parseUnit("box", null), opts)).toMatchObject({ qty: 100, qtySource: "item_master" });
    expect(resolveUnit(parseUnit("pail", null), [])).toMatchObject({ qty: 18, qtySource: "standard_default" });
    expect(resolveUnit(parseUnit("carton", null), [])).toMatchObject({ qty: null, qtySource: "none" });
    expect(parseRfxUom("pail (18 kg)", "kg", [])).toMatchObject({ base: "kg", qty: 18 });
  });
});

describe("normalizeVendor", () => {
  it("converts box of 200 to per piece with a readable step", () => {
    const [q] = one([item()]);
    expect(q.unit_price_inr_ex_gst).toBe(4.53);
    expect(q.status).toBe("converted");
    expect(q.conversion.steps[0]).toBe("INR 905 per box of 200 / 200 = INR 4.53 per piece");
    expect(q.line_total_inr).toBe(4530); // total uses the rounded unit price, as a PO would
  });
  it("same unit stays confirmed", () => {
    const [q] = one([item({ raw_price: 4.64, raw_uom: "no.", raw_pack_size: null })]);
    expect(q).toMatchObject({ unit_price_inr_ex_gst: 4.64, status: "confirmed", flags: [] });
  });
  it("kg price to an 18 kg pail RFx unit", () => {
    const l = line({ uom_requested: "pail (18 kg)", uom_base: "kg", pack_options: [{ label: "18 kg pail", unit: "pail", qty: 18 }] });
    const [q] = one([item({ raw_price: 371, raw_uom: "kg", raw_pack_size: null })], l);
    expect(q.unit_price_inr_ex_gst).toBe(6678);
    expect(q.status).toBe("converted");
  });
  it("USD to INR, flagged currency_converted", () => {
    const [q] = one([item({ raw_price: 2.62, raw_currency: "USD", raw_uom: "pc", raw_pack_size: null })]);
    expect(q.unit_price_inr_ex_gst).toBe(221.39);
    expect(q.status).toBe("converted");
    expect(q.flags.map((f) => f.type)).toEqual(["currency_converted"]);
    expect(q.conversion.steps[0]).toContain("84.5 INR/USD (rate as of 2026-12-15)");
  });
  it("USD per 20 L pail to INR per litre", () => {
    const l = line({ uom_requested: "litre", uom_base: "litre", pack_options: [] });
    const [q] = one([item({ raw_price: 38.94, raw_currency: "USD", raw_uom: "20L pail", raw_pack_size: "20L" })], l);
    expect(q.unit_price_inr_ex_gst).toBe(164.52);
  });
  it("unreadable price is low_confidence, never guessed", () => {
    const [q] = one([item({ raw_price: null, confidence: 0.3, reason: "glare" })]);
    expect(q.unit_price_inr_ex_gst).toBeNull();
    expect(q.status).toBe("low_confidence");
    expect(q.flags.map((f) => f.type)).toContain("low_confidence_read");
  });
  it("standard container size is an assumption", () => {
    const l = line({ uom_requested: "pail (18 kg)", uom_base: "kg", pack_options: [] });
    const [q] = one([item({ raw_price: 6500, raw_uom: "pail", raw_pack_size: null })], l);
    expect(q.status).toBe("assumed");
    expect(q.flags.map((f) => f.type)).toContain("pack_size_assumed");
  });
  it("kg against litre is ambiguous", () => {
    const l = line({ uom_requested: "litre", uom_base: "litre", pack_options: [] });
    const [q] = one([item({ raw_price: 300, raw_uom: "kg", raw_pack_size: null })], l);
    expect(q.status).toBe("low_confidence");
    expect(q.flags[0].type).toBe("unit_ambiguous");
  });
  it("bundled row is not split", () => {
    const l2 = line({ id: "L2", code: "NAC-FST-0205" });
    const it = item({ bundle_components: ["a", "b"], raw_uom: "set", mappings: [{ rfx_line_id: "L1", status: "confirmed", approved_alternate: false }, { rfx_line_id: "L2", status: "confirmed", approved_alternate: false }] });
    const qs = normalizeVendor(V, [line(), l2], [it], NO_TERMS, [], P);
    expect(qs.map((q) => [q.status, q.unit_price_inr_ex_gst])).toEqual([["low_confidence", null], ["low_confidence", null]]);
    expect(qs[0].flags[0].type).toBe("unit_ambiguous");
  });
  it("GST rate different from item master is flagged, price unchanged", () => {
    const [q] = one([item({ raw_price: 292, raw_uom: "no.", raw_pack_size: null, raw_gst_text: "12%" })]);
    expect(q.unit_price_inr_ex_gst).toBe(292);
    expect(q.flags.map((f) => f.type)).toEqual(["gst_mismatch"]);
  });
  it("different prices in two files are conflicting", () => {
    const a = item({ id: "A", raw_price: 4.6, raw_uom: "pc", raw_pack_size: null });
    const b = item({ id: "B", raw_price: 4.9, raw_uom: "pc", raw_pack_size: null, received_at: "2026-12-02T00:00:00Z" });
    const [q] = one([a, b]);
    expect(q.status).toBe("conflicting");
    expect(q.unit_price_inr_ex_gst).toBe(4.9);
  });
  it("a clarification reply supersedes the earlier price instead of conflicting", () => {
    const a = item({ id: "A", raw_price: 0.46, raw_uom: "pc", raw_pack_size: null });
    const b = item({ id: "B", raw_price: 4.6, raw_uom: "pc", raw_pack_size: null, received_at: "2026-12-02T00:00:00Z", is_reply: true });
    const [q] = one([a, b]);
    expect(q.status).not.toBe("conflicting");
    expect(q.unit_price_inr_ex_gst).toBe(4.6);
    expect(q.flags.map((f) => f.type)).not.toContain("conflicting_values");
    expect(q.conversion.notes.join(" ")).toMatch(/clarification reply; earlier value INR 0.46 replaced/);
  });
  it("alternate not in the approved list", () => {
    const [q] = one([item({ is_alternate: true, offered_brand: "NBC", raw_price: 186, raw_uom: "each", raw_pack_size: null })]);
    expect(q.is_alternate).toBe(true);
    expect(q.flags.map((f) => f.type).sort()).toEqual(["alternate_not_approved", "alternate_offered"]);
  });
  it("no item at all is a missing line", () => {
    const [q] = one([]);
    expect(q).toMatchObject({ status: "missing", unit_price_inr_ex_gst: null });
    expect(q.flags[0].type).toBe("missing_line");
  });
  it("'same as last PO' resolves only where this vendor was the last PO vendor", () => {
    const g = item({ scope: "group", group_text: "rest", raw_price: null, condition: "same rate as last PO; freight extra" });
    const mine = line({ last_po: { unit_price_inr: 305, vendor_name: "Test Vendor", po_date: "2026-11-06", po_number: "PO-9" } });
    const [a] = one([g], mine);
    expect(a).toMatchObject({ status: "inferred", unit_price_inr_ex_gst: 305 });
    expect(a.flags.map((f) => f.type).sort()).toEqual(["freight_excluded", "inferred_from_baseline"]);
    const [b] = one([g]);
    expect(b.status).toBe("missing");
    expect(b.flags.map((f) => f.type)).toEqual(["missing_line"]);
  });
  it("'8% below list' with no list price is list_price_unknown", () => {
    const g = item({ scope: "group", group_text: "SKF bearings", raw_price: null, condition: "8% below list; freight extra" });
    const [q] = one([g]);
    expect(q.status).toBe("missing");
    expect(q.flags.map((f) => f.type)).toEqual(["list_price_unknown"]);
  });
  it("buyer accept and edit lift a value into totals", () => {
    const g = item({ raw_price: null, confidence: 0.3 });
    const [q] = normalizeVendor(V, [line()], [g], NO_TERMS, [{ vendor_id: "V", rfx_line_id: "L1", is_alternate: false, action: "edit", unit_price_inr: 4.4, exception_type: "low_confidence_read" }], P);
    expect(q).toMatchObject({ status: "accepted_by_buyer", unit_price_inr_ex_gst: 4.4, line_total_inr: 4400 });
  });
  it("landed adds estimated duty and freight only where excluded", () => {
    const t = analyzeTerms([{ vendor_id: "V", term_type: "duty", value: { text: "Customs duty not included" }, condition: null }, { vendor_id: "V", term_type: "freight", value: { text: "CIF Nhava Sheva" }, condition: null }]);
    const [q] = one([item({ raw_price: 100, raw_uom: "pc", raw_pack_size: null })], line(), t);
    expect(q.landed_unit_price_inr).toBe(110.42); // 100 x 1.0825 x 1.02
    const [r] = one([item({ raw_price: 100, raw_uom: "pc", raw_pack_size: null })]);
    expect(r.landed_unit_price_inr).toBe(100);
  });
  it("same input gives the same output", () => {
    expect(JSON.stringify(one([item()]))).toBe(JSON.stringify(one([item()])));
  });
});

describe("terms", () => {
  it("reads freight, duty, validity, discount thresholds", () => {
    const f = analyzeTerms([
      { vendor_id: "V", term_type: "freight", value: { text: "Freight included, door delivery Chakan" }, condition: null },
      { vendor_id: "V", term_type: "validity", value: { text: "30 days", amount: 30, unit: "days" }, condition: null },
      { vendor_id: "V", term_type: "discount", value: { text: "Additional 2.5% discount on total order value above INR 10,00,000.", amount: 2.5 }, condition: "total order value above INR 10,00,000" },
    ]);
    expect(f.freightExcluded).toBe(false);
    expect(f.validityDays).toBe(30);
    expect(f.discounts[0]).toMatchObject({ pct: 2.5, minOrderValueInr: 1000000, offListPrice: false });
    expect(analyzeTerms([{ vendor_id: "V", term_type: "freight", value: { text: "Prices ex-works Bengaluru; freight extra at actuals" }, condition: null }]).freightExcluded).toBe(true);
    expect(parseInrAmount("above 10 lakh")).toBe(1000000);
    expect(lineSaysFreightExtra("freight extra")).toBe(true);
    expect(groupBasis({ group_text: "rest", condition: "same rate as last PO" })).toBe("last_po");
    expect(groupBasis({ group_text: "SKF bearings", condition: "8% below list" })).toBe("list_price");
    expect(groupBasis({ group_text: "our NBC alternatives", condition: null })).toBe("none");
  });
});
