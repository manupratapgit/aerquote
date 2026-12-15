import { describe, it, expect } from "vitest";
import { buildSellerView, type SellerException } from "@/lib/sell/view";
import { findLeaks } from "@/lib/clarify/build";

/**
 * AerSell must never show other vendors' names, prices or ranks. The inputs below are deliberately poisoned: buyer-
 * internal exception messages name other vendors and their prices, the award holds every vendor's row, and other
 * vendors' exceptions are passed in. None of it may reach the view.
 */
const ME = { id: "v3", name: "Deccan Tools & Safety", short_code: "V3" };
const OTHERS = [
  { name: "Kaveri Industrial Supplies", short_code: "V1" },
  { name: "Prakash Bearings & Transmission", short_code: "V2" },
  { name: "Lionsgate Trading FZE", short_code: "V4" },
];
const RFX = { code: "RFQ-MRO-26-0142", title: "MRO annual rate contract CY2027", buyer_org: "Narmada Auto Components Pvt Ltd", due_date: "2026-12-08", status: "in_progress" };
const LINES = [
  { id: "l19", line_no: 19, code: "NAC-ELE-0303", description: "TeSys D contactor", manufacturer: "Schneider Electric", mpn: "LC1D18M7", uom_requested: "piece" },
  { id: "l9", line_no: 9, code: "NAC-FST-0201", description: "Socket head cap screw", manufacturer: "Unbrako", mpn: "119351", uom_requested: "piece" },
  { id: "l1", line_no: 1, code: "NAC-BRG-0101", description: "Deep groove ball bearing", manufacturer: "SKF", mpn: "6205-2RSH/C3", uom_requested: "piece" },
];
const ex = (o: Partial<SellerException>): SellerException => ({ id: Math.random().toString(36), vendor_id: "v3", rfx_line_id: null, type: "missing_line", status: "open", created_at: "2026-12-10T00:00:00Z", resolution: null, message: "", ...o });
const EXCEPTIONS: SellerException[] = [
  ex({ id: "e1", rfx_line_id: "l19", type: "price_outlier", message: "NAC-ELE-0303: INR 228.7 is 11% of the reference INR 2,127.3 (median of 4 vendor quotes: Kaveri Industrial Supplies 2,279, Prakash 2,334). L1 is V1." }),
  ex({ id: "e2", rfx_line_id: "l9", type: "missing_line", message: "V3 did not quote NAC-FST-0201. Last PO was with Kaveri Industrial Supplies at INR 4.60; V2 quoted INR 4.45, rank 1." }),
  ex({ id: "e3", type: "conflicting_values", message: "Files disagree: lead time stated as 7 and 15 days in different places." }),
  ex({ id: "e4", rfx_line_id: "l1", type: "alternate_not_approved", status: "resolved", resolution: { by: "vendor_reply", version: 2, reason: "Resolved by vendor reply v2" }, message: "NBC is not approved; Prakash Bearings quotes SKF at INR 242." }),
  ex({ id: "e5", type: "validity_short", status: "accepted", message: "buyer accepted" }), // buyer decision: not shown
  ex({ id: "x1", vendor_id: "v1", rfx_line_id: "l9", type: "price_outlier", message: "Kaveri Industrial Supplies INR 4.60" }), // another vendor
  ex({ id: "x2", vendor_id: "v2", type: "freight_excluded", message: "Prakash Bearings & Transmission freight" }),
];
const OWN = [
  { rfx_line_id: "l19", raw_price: 228.7, raw_currency: "INR", raw_uom: "piece", offered_brand: null },
  { rfx_line_id: "l1", raw_price: 205, raw_currency: "INR", raw_uom: "piece", offered_brand: "NBC" },
];
const AWARD = [
  { vendor: "V1", lines: 20, value: 21000000 },
  { vendor: "V2", lines: 7, value: 9100000 },
  { vendor: "V3", lines: 3, value: 650000 },
];
const COVERAGE = { termTypes: [] as string[], lineIds: [] as string[], answeredQuestions: [] as number[], at: null as string | null };

const view = (o: Partial<Parameters<typeof buildSellerView>[0]> = {}) =>
  buildSellerView({ vendor: ME, rfx: RFX, lines: LINES, exceptions: EXCEPTIONS, own: OWN, coverage: COVERAGE, awardRows: null, ...o });

describe("AerSell seller view", () => {
  it("never shows other vendors' names, short codes, prices or ranks", () => {
    for (const v of [view(), view({ awardRows: AWARD, rfx: { ...RFX, status: "awarded" } })]) {
      const text = JSON.stringify(v);
      for (const o of OTHERS) {
        expect(text).not.toContain(o.name);
        expect(text).not.toMatch(new RegExp(`\\b${o.short_code}\\b`));
      }
      expect(text).not.toContain("Kaveri");
      expect(text).not.toContain("Prakash");
      for (const price of ["2,279", "2,334", "2,127", "4.45", "4.60", "242", "21000000", "9100000"]) expect(text).not.toContain(price);
      expect(text).not.toMatch(/\b(rank|L1|median|cheapest|lowest|other vendors?|competitor)\b/i);
      const leaks = findLeaks(v.groups.flatMap((g) => [g.topic, g.ask, ...g.items.map((i) => i.text)]).join("\n"), {
        others: OTHERS, own_short_code: "V3", forbidden_prices: [2279, 2334, 2127.3, 4.45, 4.6, 242], own_prices: [228.7, 205],
        rfx_numbers: [26, 142, 2027, 19, 9, 1, 6205, 2, 3, 18, 7, 119351],
      });
      expect(leaks).toEqual([]);
    }
  });

  it("shows only this vendor's own questions, in plain language, with its own quoted value", () => {
    const v = view();
    const items = v.groups.flatMap((g) => g.items);
    expect(items.map((i) => i.id).sort()).toEqual(["e1", "e2", "e3", "e4"]); // not e5 (buyer decision), not x1/x2
    expect(items.find((i) => i.id === "e1")!.text).toBe("Line 19 (Schneider Electric LC1D18M7): please confirm your price per piece; you quoted INR 228.7 per piece");
    expect(items.find((i) => i.id === "e2")!.text).toBe("Line 9 (Unbrako 119351): please quote this line, or confirm you will not quote it");
    expect(items.find((i) => i.id === "e4")!.text).toContain("you offered NBC");
  });

  it("a questionnaire question counts as answered only when every question it names was answered", () => {
    const q = [ex({ id: "q", type: "questionnaire_unanswered", message: "Q1, Q4" })];
    const state = (answered: number[]) => view({ exceptions: q, coverage: { ...COVERAGE, answeredQuestions: answered, at: "2026-12-16T00:00:00Z" } }).groups[0].items[0].state;
    expect(state([8, 12])).toBe("open"); // other questions answered: still open
    expect(state([1])).toBe("open");
    expect(state([1, 4, 8])).toBe("answered");
  });

  it("asks about a minimum order only when the discount states one", () => {
    const d = (message: string) => view({ exceptions: [ex({ id: "d", type: "conditional_discount", message })] }).groups[0].items[0].text;
    expect(d("threshold")).toContain("per purchase order or to the annual contract value");
    expect(d("")).toBe("Your quote offers a discount on each order. Please confirm whether your unit prices already include it, or send your net prices after the discount.");
  });

  it("marks questions resolved by the vendor's reply, and answered ones the buyer is still reviewing", () => {
    const v = view({ coverage: { termTypes: ["lead_time"], lineIds: ["l19"], answeredQuestions: [] as number[], at: "2026-12-16T00:00:00Z" } });
    const state = Object.fromEntries(v.groups.flatMap((g) => g.items).map((i) => [i.id, i.state]));
    expect(state).toEqual({ e1: "answered", e2: "open", e3: "answered", e4: "resolved" });
    expect(v.counts).toEqual({ open: 1, answered: 2, resolved: 1 });
  });

  it("after award shows only this vendor's own outcome", () => {
    const won = view({ awardRows: AWARD.filter((r) => r.vendor === "V3"), rfx: { ...RFX, status: "awarded" } });
    expect(won.award).toEqual({ kind: "awarded", lines: 3, value: 650000 });
    expect(won.closed).toBe(true);
    expect(view({ awardRows: [] }).award).toEqual({ kind: "not_awarded" });
    // even if the whole award table were passed in, only this vendor's row is used
    expect(view({ awardRows: AWARD }).award).toEqual({ kind: "awarded", lines: 3, value: 650000 });
  });
});

import { sellerQuestions } from "@/lib/sell/questionnaire";
describe("AerSell questionnaire fields are vendor-safe", () => {
  it("carries only text, type, unit, required, this vendor's own answer and where it came from", () => {
    const q = { id: "q", q_no: 3, text: "Any NCLT proceedings?", type: "yes_no", is_gate: true, gate_rule: { expect: "no" }, gate_result: "fail" } as never;
    const a = { question_id: "q", answer_text: "No", answer_value: false, evidence_file: null, status: "answered", gate_result: "pass", source: { vendor_file_id: "f", conflicts_with: { file_name: "V2_quote.pdf" } } } as never;
    const [out] = sellerQuestions([q], [a], new Map([["f", { received_at: "2026-12-05T00:00:00Z", channel: "email" }]]));
    expect(Object.keys(out).sort()).toEqual(["answer", "confirmable", "id", "origin", "prefill_note", "profile", "q_no", "required", "scope", "text", "type", "unit"]);
    expect(Object.keys(out.answer).sort()).toEqual(["cert_date", "cert_no", "choice", "file_name", "remark", "value"]);
    expect(JSON.stringify(out)).not.toMatch(/expect|gate|pass|fail|V2_|conflict/i);
  });
});

import { buildLetters } from "@/lib/award/letters";
describe("AerSell letter fields are vendor-safe", () => {
  it("each vendor's letter data names only that vendor and its own prices; a regret letter has none", () => {
    const row = (line_no: number, vendor: string, unit_price: number) => ({ line_no, code: `C${line_no}`, category: "B", vendor, unit_price, annual_qty: 10, annual_value: unit_price * 10, is_alternate: false, last_po_price: null, saving_vs_last_po: null });
    const { award, regret } = buildLetters({
      award_code: "A", date: "2026-12-15", rfx: { code: "R", title: "T", buyer_org: "B", plant: "P", terms: {} }, basis: "unit_ex_gst",
      rows: [row(1, "V1", 101.25), row(2, "V2", 202.5)], vendors: [{ short_code: "V1", name: "Kaveri" }, { short_code: "V2", name: "Prakash" }, { short_code: "V3", name: "Deccan" }],
      quoted: ["V1", "V2", "V3"], lineInfo: new Map(), spot: false, signatory: { name: "S", title: "T" },
    });
    expect(JSON.stringify(award[0])).not.toMatch(/Prakash|Deccan|202\.5|2025/);
    expect(JSON.stringify(award[1])).not.toMatch(/Kaveri|Deccan|101\.25|1012/);
    expect(JSON.stringify(regret[0])).not.toMatch(/Kaveri|Prakash|101\.25|202\.5|unit_price|total|lines/);
  });
});
