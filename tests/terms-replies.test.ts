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
