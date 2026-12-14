import { describe, it, expect } from "vitest";
import { matchItem, normMpn, type CatalogLine, type MatchInput } from "@/lib/mapping/match";
import { CATALOG } from "../scripts/dataset/catalog";

const LINES: CatalogLine[] = CATALOG.map((c, i) => ({
  rfx_line_id: `L${i + 1}`,
  line_no: i + 1,
  item_id: c.code,
  buyer_item_code: c.code,
  manufacturer: c.manufacturer,
  mpn: c.mpn,
  description: c.description,
  category: c.category,
  approved_alternates: c.approved_alternates,
}));
const lineOf = (code: string) => LINES.find((l) => l.buyer_item_code === code)!.rfx_line_id;

const item = (p: Partial<MatchInput>): MatchInput => ({
  scope: "line",
  raw_item_code: null,
  raw_mpn: null,
  raw_description: "",
  offered_brand: null,
  is_alternate: false,
  against_reference: null,
  bundle_components: [],
  ...p,
});

describe("normMpn", () => {
  it("strips spaces, slashes, dashes and case", () => {
    expect(normMpn("6205-2RSH/C3")).toBe("62052RSHC3");
    expect(normMpn(" a9f 54332 ")).toBe("A9F54332");
  });
});

describe("matchItem", () => {
  it("matches the buyer code first", () => {
    const m = matchItem(item({ raw_item_code: "nac-brg-0102", raw_description: "anything" }), LINES, []);
    expect(m).toMatchObject({ rfx_line_id: lineOf("NAC-BRG-0102"), method: "buyer_code", score: 1 });
  });

  it("finds an MPN inside a vendor description", () => {
    const m = matchItem(item({ raw_description: "SKF 6205-2RSH/C3 Deep groove ball bearing" }), LINES, []);
    expect(m).toMatchObject({ rfx_line_id: lineOf("NAC-BRG-0101"), method: "mpn" });
  });

  it("matches the MPN written with different punctuation", () => {
    const m = matchItem(item({ raw_mpn: "6206 2Z C3", raw_description: "bearing" }), LINES, []);
    expect(m?.rfx_line_id).toBe(lineOf("NAC-BRG-0102"));
  });

  it("maps an alternate through the reference it replaces, not as approved", () => {
    const m = matchItem(
      item({ is_alternate: true, offered_brand: "NBC", raw_description: "NBC deep groove ball bearing 25 mm bore", against_reference: "SKF 6205-2RSH/C3" }),
      LINES,
      [],
    );
    expect(m).toMatchObject({ rfx_line_id: lineOf("NAC-BRG-0101"), approved_alternate: false });
  });

  it("recognises an approved alternate offered by MPN", () => {
    const m = matchItem(item({ is_alternate: true, raw_mpn: "6205-2RSR-C3", offered_brand: "FAG", raw_description: "FAG bearing", against_reference: "SKF 6205-2RSH/C3" }), LINES, []);
    expect(m).toMatchObject({ rfx_line_id: lineOf("NAC-BRG-0101"), approved_alternate: true });
  });

  it("does not call the genuine part an alternate when an alternate's MPN normalizes the same", () => {
    const m = matchItem(item({ raw_mpn: "6206-2Z/C3", offered_brand: "SKF", raw_description: "SKF 6206-2Z/C3 Deep groove ball bearing" }), LINES, []);
    expect(m).toMatchObject({ rfx_line_id: lineOf("NAC-BRG-0102"), approved_alternate: false });
  });

  it("uses a buyer-saved alias for a vendor's own code", () => {
    const m = matchItem(item({ raw_item_code: "KIS-55120", raw_description: "something odd" }), LINES, [{ item_id: "NAC-FST-0204", alias_code: "KIS-55120", alias_text: null }]);
    expect(m).toMatchObject({ rfx_line_id: lineOf("NAC-FST-0204"), method: "alias" });
  });

  it("fuzzy-matches a generic fastener by its spec words", () => {
    const m = matchItem(item({ raw_description: "Hex head bolt M12x50, property class 8.8, part thread, zinc plated, DIN 931" }), LINES, []);
    expect(m?.rfx_line_id).toBe(lineOf("NAC-FST-0203"));
    expect(m!.score).toBeGreaterThanOrEqual(0.85);
  });

  it("leaves group statements and bundles to the LLM", () => {
    expect(matchItem(item({ scope: "group", raw_description: "all fasteners" }), LINES, [])).toBeNull();
    expect(matchItem(item({ raw_description: "M12 nut + washer", bundle_components: ["M12 nut", "M12 washer"] }), LINES, [])).toBeNull();
  });

  it("never auto-maps a different make on words alone", () => {
    expect(matchItem(item({ is_alternate: true, offered_brand: "NBC", raw_description: "Deep groove ball bearing 25x52x15" }), LINES, [])).toBeNull();
  });

  it("scores an ambiguous fuzzy match below the review threshold", () => {
    const m = matchItem(item({ raw_description: "deep groove ball bearing" }), LINES, []);
    expect(m === null || m.score < 0.85).toBe(true);
  });
});
