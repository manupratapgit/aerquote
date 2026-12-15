import { describe, expect, it } from "vitest";
import { analyzeTerms, conflictingLeadTimes, type TermInput } from "@/lib/normalize/terms";

const t = (term_type: string, text: string, extra: Partial<NonNullable<TermInput["value"]>> = {}, condition: string | null = null): TermInput => ({ vendor_id: "v4", term_type, value: { text, ...extra }, condition });

describe("vendor terms read from replies", () => {
  it("firm prices and a reference exchange rate are not escalation clauses", () => {
    expect(analyzeTerms([t("escalation", "Prices are firm for the contract period. No price escalation clause.")]).escalation).toEqual([]);
    expect(analyzeTerms([t("escalation", "Reference FX rate 1 USD = 84.50 INR as on 15 Dec 2026")]).escalation).toEqual([]);
    expect(analyzeTerms([t("escalation", "Prices subject to revision with steel prices")]).escalation).toHaveLength(1);
  });
  it("lead times for different lines do not conflict; two for the same scope do", () => {
    const f = analyzeTerms([t("lead_time", "21 days for lines 1 and 2", { amount: 21, unit: "days", applies_to: "Lines 1 and 2" }), t("lead_time", "30 days for line 4", { amount: 30, unit: "days", applies_to: "Line 4" })]);
    expect(conflictingLeadTimes(f)).toEqual([]);
    expect(conflictingLeadTimes(analyzeTerms([t("lead_time", "7 days", { amount: 7, unit: "days" }), t("lead_time", "15 days", { amount: 15, unit: "days" })]))).toEqual([7, 15]);
  });
  it("a minimum order in another currency is still a stated threshold", () => {
    const [d] = analyzeTerms([t("discount", "2% on bearings", { amount: 2 }, "single PO above USD 15,000")]).discounts;
    expect(d.thresholdStated).toBe(true);
    expect(d.minOrderValueInr).toBeNull();
  });
  it("a withdrawn discount is not a discount; 'no discount on lines 2 and 4' does not cancel line 1's", () => {
    expect(analyzeTerms([t("discount", "The 2% volume discount is withdrawn. Our prices are net.", { amount: 2 })]).discounts).toEqual([]);
    expect(analyzeTerms([t("discount", "2% on line 1 above USD 15,000 per PO. Lines 2 and 4 carry no discount.", { amount: 2 })]).discounts).toHaveLength(1);
  });
  it("prices inclusive of customs duty are not duty-excluded", () => {
    expect(analyzeTerms([t("duty", "Prices are DDP Chakan, inclusive of customs duty. IGST extra.")]).dutyExcluded).toBe(false);
    expect(analyzeTerms([t("duty", "Customs duty to the buyer's account.")]).dutyExcluded).toBe(true);
  });
});

import { leadTimeForLine, parseDuration } from "@/lib/normalize/terms";

describe("lead times per line", () => {
  it("reads days, weeks and months", () => {
    expect([parseDuration("21 days"), parseDuration("2 weeks from PO"), parseDuration("1 week"), parseDuration("1 month"), parseDuration("ex-stock"), parseDuration("subject to approval")]).toEqual([21, 14, 7, 30, 0, null]);
    expect(analyzeTerms([t("lead_time", "Lead time: 2 weeks from PO", { amount: 2, unit: "weeks" })]).leadTimes[0].days).toBe(14);
  });
  it("gives each line the lead time whose scope names it", () => {
    const f = analyzeTerms([
      t("lead_time", "bearings and contactors 3 weeks", { amount: 3, unit: "weeks", applies_to: "bearings and contactors" }),
      t("lead_time", "bolts, oil and respirators 1 week", { amount: 1, unit: "weeks", applies_to: "bolts, oil and respirators" }),
    ]);
    const at = (line_no: number, category: string) => leadTimeForLine(f.leadTimes, { line_no, category });
    expect([at(1, "Bearings and power transmission"), at(2, "Electrical and switchgear"), at(3, "Fasteners"), at(4, "Lubricants"), at(5, "Safety and PPE")]).toEqual([21, 21, 7, 7, 7]);
  });
  it("line numbers win; 'except' is not a match; an unscoped lead time is the fallback", () => {
    const f = analyzeTerms([
      t("lead_time", "2 weeks", { amount: 2, unit: "weeks", applies_to: "all items except N95 respirators" }),
      t("lead_time", "30 days for line 4", { amount: 30, unit: "days", applies_to: "line 4" }),
    ]);
    expect(leadTimeForLine(f.leadTimes, { line_no: 4, category: "Lubricants" })).toBe(30);
    expect(leadTimeForLine(f.leadTimes, { line_no: 5, category: "Safety and PPE" })).toBe(14);
    const g = analyzeTerms([...[t("lead_time", "2 weeks", { amount: 2, unit: "weeks", applies_to: "all items except N95 respirators" })], t("lead_time", "N95 respirators ex-stock", { applies_to: "N95 respirators" })]);
    expect(leadTimeForLine(g.leadTimes, { line_no: 5, category: "Safety and PPE" })).toBe(0);
  });
});
