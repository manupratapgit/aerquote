/**
 * Regression guard on real model output (saved fixtures, no API calls): every item the deterministic matcher
 * auto-maps must land on a line where the vendor really wrote that price.
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import { matchItem, REVIEW_THRESHOLD, type CatalogLine } from "@/lib/mapping/match";
import { Extraction } from "@/lib/llm/prompts/extract.v1";
import { CATALOG } from "../scripts/dataset/catalog";
import { quoteFor } from "../scripts/dataset/quotes";

const LINES: CatalogLine[] = CATALOG.map((c, i) => ({
  rfx_line_id: c.code,
  line_no: i + 1,
  item_id: c.code,
  buyer_item_code: c.code,
  manufacturer: c.manufacturer,
  mpn: c.mpn,
  description: c.description,
  category: c.category,
  approved_alternates: c.approved_alternates,
}));

const dir = "data/fixtures";
const fixtures = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith(".extract.json")) : [];

describe.skipIf(fixtures.length === 0)("deterministic mapping on saved extractions", () => {
  for (const f of fixtures) {
    it(`${f}: no auto-mapped price lands on the wrong line`, () => {
      const vendor = f.slice(0, 2) as "V1";
      const ex = Extraction.parse(JSON.parse(fs.readFileSync(`${dir}/${f}`, "utf8")));
      const truth = quoteFor(vendor);
      for (const item of ex.items) {
        if (item.raw_price == null) continue;
        const m = matchItem(item, LINES, []);
        if (!m || m.score < REVIEW_THRESHOLD) continue;
        const row = truth.rows.find((r) => r.code === m.rfx_line_id)!;
        expect(row.price, `${item.raw_description} -> ${m.rfx_line_id}`).toBe(item.raw_price);
      }
    });
  }
});
