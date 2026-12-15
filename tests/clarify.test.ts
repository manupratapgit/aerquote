import { describe, expect, it } from "vitest";
import { buildQuestions, findLeaks, renderTemplate, type ClarifyException, type ClarifyLine } from "@/lib/clarify/build";

const me = { id: "v3", name: "Deccan Engineering Supplies", short_code: "V3", contact_email: null };
const others = [
  { name: "Kaveri Industrial Traders", short_code: "V1" },
  { name: "Shree Ganesh Traders", short_code: "V5" },
];
const lines: ClarifyLine[] = [
  { id: "l1", line_no: 1, code: "MRO-001", description: "Nitrile gloves", manufacturer: "Ansell", mpn: "92-600", uom_requested: "box of 100" },
  { id: "l2", line_no: 2, code: "MRO-002", description: "MCB 16A", manufacturer: "ABB", mpn: "2CDS253001R0164", uom_requested: "each" },
];
const ex = (o: Partial<ClarifyException>): ClarifyException => ({ id: Math.random().toString(), vendor_id: "v3", rfx_line_id: null, type: "missing_line", severity: "amber", status: "open", message: "", ...o });

// Buyer-internal messages that carry other vendors' names and prices: none of this may reach the email.
const exceptions = [
  ex({ rfx_line_id: "l1", type: "price_outlier", severity: "red", message: "MRO-001: INR 228.70 is 9% of the reference INR 2,412.50 (median of 4 vendor quotes)." }),
  ex({ rfx_line_id: "l2", type: "missing_line", message: "Vendor said same rate as last PO, but the last PO for this item was with Kaveri Industrial Traders at INR 1,190.00." }),
  ex({ type: "questionnaire_unanswered", message: "Gate questions not answered: Q3, Q5." }),
  ex({ vendor_id: "v1", rfx_line_id: "l1", type: "price_outlier", message: "Shree Ganesh 2,412.50" }),
];

describe("clarification confidentiality", () => {
  const { questions, exception_ids } = buildQuestions(me, exceptions, lines, [{ rfx_line_id: "l1", raw_price: 228.7, raw_currency: "INR", raw_uom: "box", offered_brand: null }]);
  const email = renderTemplate({ rfx_code: "RFQ-MRO-26-0142", rfx_title: "MRO", vendor_name: me.name, buyer_name: "Ananya", buyer_role: "Category Buyer", reply_by: "22 Dec 2026", questions, exception_ids });
  const ctx = { others, own_short_code: "V3", forbidden_prices: [2412.5, 1190], own_prices: [228.7] };
  const text = `${email.subject}\n${email.body}`;

  it("uses only this vendor's open exceptions", () => {
    expect(exception_ids).toHaveLength(3);
    expect(questions.map((q) => q.type)).toEqual(["missing_line", "price_outlier", "questionnaire_unanswered"]);
  });

  it("never includes other vendors' names, codes or prices", () => {
    expect(findLeaks(text, ctx)).toEqual([]);
    expect(text).not.toMatch(/Kaveri|Ganesh|2,412|1,190|median/i);
    expect(text).toContain("INR 228.7"); // the vendor's own price is allowed
    expect(text).toContain("Q3, Q5");
  });

  it("the guard catches leaks a model might add", () => {
    const bad = `${text}\nShree Ganesh quoted INR 2,412.50, and V1 is lower. Other vendors priced at 1190.`;
    const kinds = findLeaks(bad, ctx).map((l) => l.kind).sort();
    expect(kinds).toEqual(expect.arrayContaining(["vendor_name", "vendor_code", "price", "phrase"]));
  });
});
