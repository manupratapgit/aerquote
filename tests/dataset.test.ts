/** Sanity checks on the generated dataset: it must carry the edge cases the spec plants. */
import { describe, it, expect } from "vitest";
import { CATALOG } from "../scripts/dataset/catalog";
import { quoteFor } from "../scripts/dataset/quotes";

describe("dataset", () => {
  it("has 30 lines in the 4 categories with the verified seed SKUs", () => {
    expect(CATALOG).toHaveLength(30);
    const mpns = CATALOG.map((c) => c.mpn);
    for (const m of ["6205-2RSH/C3", "6206-2Z/C3", "119351", "A9F54332"]) expect(mpns).toContain(m);
    expect(CATALOG.some((c) => c.description.includes("MNX 25"))).toBe(true);
  });

  it("plants the expected traps per vendor", () => {
    expect(quoteFor("V2").rows.filter((r) => r.price === null)).toHaveLength(3);
    expect(quoteFor("V2").rows.some((r) => r.gst_rate_written === 12)).toBe(true);
    expect(quoteFor("V3").rows.filter((r) => r.is_alternate)).toHaveLength(3);
    expect(quoteFor("V4").rows.filter((r) => r.price !== null)).toHaveLength(14);
    expect(quoteFor("V4").rows.some((r) => r.printed_price_before_correction)).toBe(true);
    expect(quoteFor("V1").rows.some((r) => r.bundle_id)).toBe(true);
  });
});
