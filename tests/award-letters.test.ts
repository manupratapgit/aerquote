import { describe, expect, it } from "vitest";
import { buildLetters, letterBody, letterTerms, type LetterInput } from "@/lib/award/letters";
import type { AwardRow } from "@/lib/award/award";

const row = (line_no: number, vendor: string, unit_price: number, annual_qty: number): AwardRow => ({
  line_no, code: `C-${line_no}`, category: "Bearings", vendor, unit_price, annual_qty, annual_value: unit_price * annual_qty, is_alternate: false, last_po_price: null, saving_vs_last_po: null,
});

const input: LetterInput = {
  award_code: "AWD-26-1001",
  date: "2026-12-15",
  rfx: { code: "RFQ-1", title: "MRO contract", buyer_org: "Narmada", plant: "Hosur", terms: { contract_type: "Annual rate contract", payment_days: 60, validity_days: 90 } },
  basis: "unit_ex_gst",
  rows: [row(2, "V1", 10.105, 3), row(1, "V1", 100, 10), row(3, "V2", 555.55, 7)],
  vendors: [{ short_code: "V1", name: "Kaveri" }, { short_code: "V2", name: "Prakash" }, { short_code: "V3", name: "Deccan" }, { short_code: "V4", name: "Lionsgate" }],
  quoted: ["V1", "V2", "V3"],
  lineInfo: new Map([[1, { description: "Bearing", make: "SKF 6205", unit: "piece" }]]),
  spot: false,
  signatory: { name: "Ananya Rao", title: "Category Buyer" },
};

describe("award letters", () => {
  const out = buildLetters(input);
  it("one award letter per awarded vendor, with only that vendor's lines in order and a rounded total", () => {
    expect(out.award.map((l) => l.vendor.short_code)).toEqual(["V1", "V2"]);
    const v1 = out.award[0];
    expect(v1.lines.map((l) => [l.line_no, l.line_value])).toEqual([[1, 1000], [2, 30.32]]);
    expect(v1.total).toBe(1030.32);
    expect(v1.lines[0]).toMatchObject({ description: "Bearing", make: "SKF 6205", unit: "piece" });
    expect(JSON.stringify(v1)).not.toMatch(/Prakash|555\.55|V2|Deccan/);
  });
  it("regret letters go to vendors who quoted and won nothing, never to those who did not quote", () => {
    expect(out.regret.map((l) => l.vendor.short_code)).toEqual(["V3"]);
    const json = JSON.stringify(out.regret[0]) + letterBody(out.regret[0]);
    expect(json).not.toMatch(/Kaveri|Prakash|1030|555|rank|L1|price/i);
  });
  it("states the RFQ's terms and says when one was not recorded", () => {
    const t = Object.fromEntries(letterTerms(input.rfx.terms).map((x) => [x.label, x.value]));
    expect(t["Payment terms"]).toBe("60 days from receipt of invoice");
    expect(t["Delivery plan"]).toBe("As per the RFQ");
  });
  it("labels landed prices and spot quantities", () => {
    const l = buildLetters({ ...input, basis: "landed", spot: true }).award[0];
    expect([l.price_label, l.qty_label]).toEqual(["Landed unit price (INR, ex-GST)", "Total qty"]);
  });
  it("the award email says POs follow and asks for acknowledgement", () => {
    expect(letterBody(out.award[0])).toMatch(/Purchase orders will be released against this award/);
  });
});
