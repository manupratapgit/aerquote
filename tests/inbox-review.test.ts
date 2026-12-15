import { describe, expect, it } from "vitest";
import { compareFields, exactMatchIds, groupItems, matchReason, quoteDiffers, suggestLines, type RItem, type RLine, type RMapping, type RQuote } from "@/lib/inbox/review";
import { cellRef, colName, findHit } from "@/lib/inbox/excerpt";

const line = (id: string, n: number, o: Partial<RLine> = {}): RLine => ({
  id, line_no: n, code: `NAC-${n}`, label: `Line ${n}`, description: `item ${n}`, manufacturer: "SKF", mpn: `62${n}0-2RS`, uom_requested: "piece", uom_base: "piece", pack_options: [], ...o,
});
const lines = [
  line("l1", 1, { description: "Deep groove ball bearing 6205", mpn: "6205-2RSH/C3" }),
  line("l2", 2, { description: "Deep groove ball bearing 6206", mpn: "6206-2Z/C3" }),
  line("l3", 3, { description: "Hydraulic oil ISO VG 68", manufacturer: "Shell", mpn: "Tellus S2 MX 68", uom_requested: "litre", uom_base: "litre" }),
  line("l4", 4, { description: "Spherical roller bearing 22210", mpn: "22210 E" }),
];
const map = (id: string, rfx_line_id: string, o: Partial<RMapping> = {}): RMapping => ({ id, rfx_line_id, method: "mpn", score: 1, status: "auto", approved_alternate: false, reason: null, ...o });
const item = (id: string, o: Partial<RItem> = {}): RItem => ({
  id, vendor_file_id: "f1", scope: "line", raw_description: "SKF 6205-2RSH/C3 bearing", raw_item_code: null, raw_mpn: "6205-2RSH/C3", offered_brand: "SKF",
  is_alternate: false, bundle_components: [], raw_price: 245, raw_currency: "Rs", raw_uom: "pc", raw_pack_size: null, raw_gst_text: "18%", confidence: 0.95,
  source: { quote: "SKF 6205-2RSH/C3 bearing 245 pc" }, mappings: [map(`m_${id}`, "l1")], ...o,
});
const quotes: RQuote[] = [{ rfx_line_id: "l3", is_alternate: false, unit_price_inr_ex_gst: 215.55, status: "priced", source_item_ids: ["oil"], flags: [] }];

describe("match reason in words", () => {
  it("names the method; percentages only for description matches", () => {
    expect(matchReason({ method: "buyer_code", score: 1 })).toBe("Exact code");
    expect(matchReason({ method: "mpn", score: 1 })).toBe("Part number");
    expect(matchReason({ method: "fuzzy", score: 0.78 })).toBe("Description (78% similar)");
    expect(matchReason({ method: "fuzzy", score: 1 })).toBe("Description (same wording)");
    expect(matchReason({ method: "llm", score: 0.6 })).toBe("AI suggestion");
    expect(matchReason(null)).toBe("No match");
    expect(matchReason({ method: "buyer_code", score: 1 })).not.toMatch(/%/);
  });
});

describe("groups", () => {
  const items = [
    item("exact"),
    item("open", { mappings: [map("m_open", "l2", { status: "needs_review", method: "fuzzy", score: 0.7 })] }),
    item("blurry", { confidence: 0.6 }),
    item("alt", { is_alternate: true, offered_brand: "NBC", raw_mpn: "6205-2RS" }),
    item("make", { offered_brand: "FAG" }),
    item("oil", { raw_description: "Shell Tellus S2 MX 68", raw_mpn: "Tellus S2 MX 68", offered_brand: "Shell", raw_uom: "20 L can", mappings: [map("m_oil", "l3")] }),
    item("loose", { mappings: [] }),
    item("gone", { mappings: [map("m_gone", "l2", { status: "rejected" })] }),
    item("done", { confidence: 0.5, mappings: [map("m_done", "l1", { status: "confirmed" })] }),
  ];
  const g = groupItems(items, lines, quotes);
  it("puts open, hard-to-read, alternate, other-make and other-unit rows in review, with the reasons", () => {
    expect(Object.fromEntries(g.review.map((r) => [r.item.id, r.reasons]))).toEqual({
      open: ["Needs your decision"],
      blurry: ["Hard to read"],
      alt: ["Alternate offered", "Make differs"],
      make: ["Make differs"],
      oil: ["Unit differs"],
    });
  });
  it("a confirmed row has been reviewed, whatever its reading", () => {
    expect(g.matched.map((i) => i.id)).toEqual(["exact", "done"]);
    expect(g.notOnRfx.map((i) => i.id)).toEqual(["loose", "gone"]);
  });
  it("Confirm all exact matches never touches a row that needs review", () => {
    const ids = exactMatchIds(g);
    expect(ids).toEqual(["m_exact"]);
    // every review row here has an automatic exact part-number match, and none of them is picked
    for (const r of g.review) for (const m of r.item.mappings) expect(ids).not.toContain(m.id);
  });
  it("skips description and AI matches, and ones already confirmed", () => {
    const g2 = groupItems([item("fz", { mappings: [map("m_fz", "l1", { method: "fuzzy", score: 0.9 })] }), item("ai", { mappings: [map("m_ai", "l1", { method: "llm", score: 0.9 })] }), item("cf", { mappings: [map("m_cf", "l1", { status: "confirmed" })] }), item("code", { mappings: [map("m_code", "l1", { method: "buyer_code" })] })], lines, []);
    expect(exactMatchIds(g2)).toEqual(["m_code"]);
  });
});

describe("field compare", () => {
  it("ticks what matches and says what follows from a difference", () => {
    const oil = item("oil", { raw_description: "Shell Tellus S2 MX 68", raw_mpn: "Tellus S2 MX 68", offered_brand: "Shell", raw_uom: "20 L can", mappings: [map("m_oil", "l3")] });
    const f = compareFields(oil, lines[2], oil.mappings[0], quotes);
    expect(f.map((x) => [x.field, x.state])).toEqual([["Part no.", "same"], ["Make", "same"], ["Unit", "differs"]]);
    expect(f[2].note).toBe("will convert to INR 215.55 per litre");
  });
  it("a different make is not an approved alternate unless the line approves it", () => {
    const fag = item("x", { offered_brand: "FAG" });
    expect(compareFields(fag, lines[0], fag.mappings[0], []).find((x) => x.field === "Make")).toMatchObject({ state: "differs", note: "not an approved alternate" });
    expect(compareFields(fag, lines[0], { approved_alternate: true }, []).find((x) => x.field === "Make")).toMatchObject({ state: "approved", note: "approved alternate" });
  });
  it("L&T is the same make as L&T (Lauritz Knudsen)", () => {
    const lt = item("lt", { offered_brand: "L&T" });
    expect(compareFields(lt, { ...lines[0], manufacturer: "L&T (Lauritz Knudsen)" }, null, []).find((x) => x.field === "Make")!.state).toBe("same");
  });
  it("Nos and piece are the same unit", () => {
    expect(compareFields(item("n", { raw_uom: "Nos" }), lines[0], null, []).find((x) => x.field === "Unit")!.state).toBe("same");
  });
});

describe("less repetition", () => {
  it("shows the vendor's words only when they say more than the parsed fields", () => {
    expect(quoteDiffers(item("a"))).toBe(false);
    expect(quoteDiffers(item("b", { source: { quote: "SKF 6205-2RSH/C3 bearing 245 pc, rate valid till stock lasts" } }))).toBe(true);
    expect(quoteDiffers(item("c", { raw_lead_time: "10 days", source: { quote: "SKF 6205-2RSH/C3 245.00 18% 10 days" } }))).toBe(false);
  });
});

describe("pick another line", () => {
  it("lists the entry's other suggestions first, then the closest lines, three at most", () => {
    const i = item("s", { raw_description: "Spherical roller bearing 22210 E", raw_mpn: "22210 E", mappings: [map("a", "l1", { score: 0.7, status: "needs_review" }), map("b", "l2", { score: 0.6, status: "needs_review" })] });
    const s = suggestLines(i, lines).map((l) => l.id);
    expect(s[0]).toBe("l2"); // its own other suggestion (l1 is the current one)
    expect(s[1]).toBe("l4"); // then the closest by description and part number
    expect(s.length).toBeLessThanOrEqual(3);
    expect(s).not.toContain("l1");
  });
});

describe("helpers", () => {
  it("finds the line holding the quote, else the stored position", () => {
    const t = ["Dear Sir", "SKF bearings 8% below list, rest same rate as last PO", "Regards"];
    expect(findHit(t, "rest same rate as last PO", 0)).toBe(1);
    expect(findHit(t, "nothing like this", 2)).toBe(2);
  });
  it("reads cell references", () => {
    expect(cellRef("F11")).toEqual({ r: 10, c: 5 });
    expect(cellRef("AA3")).toEqual({ r: 2, c: 26 });
    expect(colName(26)).toBe("AA");
  });
});
