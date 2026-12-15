import { describe, it, expect } from "vitest";
import { analyzeTerms } from "@/lib/normalize/terms";
import { normalizeVendor, type ItemInput, type LineInput, type NormalizeParams } from "@/lib/normalize/normalize";
import { isReplyFile, supersedeTerms } from "@/lib/pipeline/recompute";

const P: NormalizeParams = { fxUsdInr: 84.5, fxDate: "2026-12-15", dutyPct: 8.25, freightPct: 2 };
const L: LineInput = {
  id: "L17", line_no: 17, code: "NAC-ELE-0301", category: "Electrical and switchgear", manufacturer: "Schneider Electric", mpn: "A9F54332",
  uom_requested: "piece", uom_base: "piece", pack_options: [], gst_rate: 18, annual_qty: 40,
  last_po: { unit_price_inr: 2950, vendor_name: "Someone Else", po_date: "2026-11-06", po_number: "PO-9" },
};
const item = (over: Partial<ItemInput>): ItemInput => ({
  id: "I", vendor_id: "V", scope: "line", group_text: null, raw_price: null, raw_currency: "INR", raw_uom: "piece", raw_pack_size: null,
  raw_gst_text: null, raw_lead_time: null, offered_brand: null, is_alternate: false, confidence: 0.9, reason: null, bundle_components: [],
  printed_price_before_correction: null, condition: null, received_at: "2026-12-01T00:00:00Z", mappings: [{ rfx_line_id: "L17", status: "auto", approved_alternate: false }], ...over,
});
const V = { id: "V", short_code: "V5", name: "Test Vendor" };
const file = (at: string, reply: boolean) => ({ received_at: at, reply_to_draft: reply ? "d1" : null, channel: "email" });

describe("vendor replies: latest version wins per field", () => {
  it("knows a reply: linked to a clarification, or sent through AerSell", () => {
    expect(isReplyFile({ reply_to_draft: "d", channel: "email" })).toBe(true);
    expect(isReplyFile({ reply_to_draft: null, channel: "aersell" })).toBe(true);
    expect(isReplyFile({ reply_to_draft: null, channel: "upload" })).toBe(false);
  });

  it("a reply's lead time replaces earlier ones; without a reply both stay (a conflict)", () => {
    const old = [
      { vendor_id: "V", term_type: "lead_time", value: { text: "15 days" }, condition: null, vendor_files: file("2026-12-05T10:00:00Z", false) },
      { vendor_id: "V", term_type: "lead_time", value: { text: "7 days" }, condition: null, vendor_files: file("2026-12-05T18:00:00Z", false) },
      { vendor_id: "V", term_type: "payment", value: { text: "30 days" }, condition: null, vendor_files: file("2026-12-05T10:00:00Z", false) },
    ];
    expect(supersedeTerms(old)).toHaveLength(3);
    const withReply = [...old, { vendor_id: "V", term_type: "lead_time", value: { text: "15 days from PO" }, condition: null, vendor_files: file("2026-12-16T10:00:00Z", true) }];
    const kept = supersedeTerms(withReply);
    expect(kept.filter((t) => t.term_type === "lead_time").map((t) => t.value.text)).toEqual(["15 days from PO"]);
    expect(kept.some((t) => t.term_type === "payment")).toBe(true); // other fields untouched
    // another vendor's terms are never superseded by this vendor's reply
    expect(supersedeTerms([...withReply, { ...old[1], vendor_id: "W" }]).filter((t) => t.vendor_id === "W")).toHaveLength(1);
  });

  it("'not supplied' in a reply answers the line: missing, no exception, older prices do not come back", () => {
    const group = item({ id: "G", scope: "group", group_text: "rest", condition: "same rate as last PO" });
    expect(normalizeVendor(V, [L], [group], analyzeTerms([]), [], P)[0].flags.map((f) => f.type)).toContain("missing_line");
    const declined = item({ id: "R", condition: "we do not supply this item", received_at: "2026-12-16T00:00:00Z", is_reply: true });
    const q = normalizeVendor(V, [L], [group, declined], analyzeTerms([]), [], P)[0];
    expect(q.status).toBe("missing");
    expect(q.flags).toEqual([]);
    expect(q.conversion.notes.join(" ")).toMatch(/do not supply/);
    // the same words in an original quote (not a reply) still leave the line flagged for the buyer
    const notReply = item({ id: "R", condition: "we do not supply this item" });
    expect(normalizeVendor(V, [L], [notReply], analyzeTerms([]), [], P)[0].flags.map((f) => f.type)).toContain("low_confidence_read");
  });

  it("a stated freight percentage replaces the buyer's estimate and needs no question", () => {
    const t = analyzeTerms([{ vendor_id: "V", term_type: "freight", value: { text: "Freight charged at 1.5% of basic value", amount: 1.5, unit: "%" }, condition: null }]);
    expect(t.freightExcluded).toBe(true);
    expect(t.freightPct).toBe(1.5);
    const priced = item({ raw_price: 1000, condition: "freight extra" });
    const q = normalizeVendor(V, [L], [priced], t, [], P)[0];
    expect(q.flags.map((f) => f.type)).not.toContain("freight_excluded");
    expect(q.landed_unit_price_inr).toBe(1015);
    expect(q.conversion.landed_steps[0]).toMatch(/^Vendor-stated: \+ 1\.5% freight/);
    expect(analyzeTerms([{ vendor_id: "V", term_type: "freight", value: { text: "freight extra at actuals" }, condition: null }]).freightPct).toBeNull();
  });
});

describe("'per unit' on a litre or kg line", () => {
  const oil: LineInput = { ...L, id: "L2", line_no: 2, code: "NAC-LUB-0403", uom_requested: "litre", uom_base: "litre", pack_options: [{ label: "20 L can", unit: "can", qty: 20 }], mappings: undefined } as unknown as LineInput;
  it("is read as the RFx unit, held out as assumed, with a question to confirm", () => {
    const q = normalizeVendor(V, [oil], [item({ raw_price: 1000, raw_currency: "Rs", raw_uom: "unit", mappings: [{ rfx_line_id: "L2", status: "auto", approved_alternate: false }] })], analyzeTerms([]), [], P)[0];
    expect(q.status).toBe("assumed");
    expect(q.unit_price_inr_ex_gst).toBe(1000);
    expect(q.flags.find((f) => f.type === "unit_ambiguous")?.detail).toMatch(/read as per litre/);
  });
  it("is a piece on a piece line, no question", () => {
    const q = normalizeVendor(V, [L], [item({ raw_price: 2900, raw_uom: "each" })], analyzeTerms([]), [], P)[0];
    expect(q.status).toBe("confirmed");
    expect(q.flags).toEqual([]);
  });
});

describe("a reply that gives a price", () => {
  it("clears the older file's 'price not readable' flag", () => {
    const old = item({ id: "A", raw_price: null, reason: "No price written" });
    const reply = item({ id: "B", raw_price: 2900, received_at: "2026-12-16T00:00:00Z", is_reply: true });
    expect(normalizeVendor(V, [L], [old], analyzeTerms([]), [], P)[0].flags.map((f) => f.type)).toContain("low_confidence_read");
    const q = normalizeVendor(V, [L], [old, reply], analyzeTerms([]), [], P)[0];
    expect(q.flags).toEqual([]);
    expect(q.unit_price_inr_ex_gst).toBe(2900);
  });
});
