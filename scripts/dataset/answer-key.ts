/**
 * Ground truth for evaluation tests only. App code must never import this or data/demo/answer_key.json
 * (tests/answer-key-guard.test.ts enforces it).
 */
import { CATALOG } from "./catalog";
import { QUOTES, FX_USD_INR, r2 } from "./quotes";

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

export function buildAnswerKey() {
  const lines = CATALOG.map((it, i) => ({
    line_no: i + 1,
    code: it.code,
    rfx_uom: it.rfx_uom,
    annual_qty: it.annual_qty,
    last_po_price_per_rfx_uom: r2(it.last_po_price * it.rfx_pack_qty),
  }));

  // Outlier rule: below 40% or above 250% of the median of ALL vendor quotes on the line (genuine make only),
  // when at least 3 vendors priced it, else against the last PO price. Including the vendor itself keeps one wild quote from dragging
  // the reference when only two others exist (see DECISIONS.md).
  const outliers = new Set<string>();
  for (const it of CATALOG) {
    const priced = QUOTES.map((q) => ({ v: q.vendor, r: q.rows.find((r) => r.code === it.code)! }))
      .filter((x) => x.r.expected.unit_price_rfx_inr != null && !x.r.is_alternate);
    if (priced.length === 0) continue;
    // fewer than 3 quotes: no meaningful median, so the reference is the last PO price per RFx UoM
    const m = priced.length >= 3 ? median(priced.map((x) => x.r.expected.unit_price_rfx_inr!)) : it.last_po_price * it.rfx_pack_qty;
    for (const x of priced) {
      const p = x.r.expected.unit_price_rfx_inr!;
      if (p < 0.4 * m || p > 2.5 * m) outliers.add(`${x.v}:${it.code}`);
    }
  }

  const vendors = Object.fromEntries(
    QUOTES.map((q) => [
      q.vendor,
      {
        quality_gate: q.expected_gate,
        quality_gate_reasons: q.expected_gate_reasons,
        vendor_level_exceptions: q.expected_vendor_exceptions,
        terms: q.terms,
        lines: Object.fromEntries(
          q.rows.map((r) => {
            const ex = new Set(r.expected.exceptions);
            if (outliers.has(`${q.vendor}:${r.code}`)) ex.add("price_outlier");
            else ex.delete("price_outlier");
            return [
              r.code,
              {
                unit_price_rfx_inr_ex_gst: r.expected.unit_price_rfx_inr,
                status: r.expected.status,
                is_alternate: r.is_alternate,
                exceptions: [...ex].sort(),
                explain: r.expected.explain,
              },
            ];
          }),
        ),
      },
    ]),
  );

  return {
    note: "Evaluation only. Never imported by app code.",
    fx_usd_inr: FX_USD_INR,
    lines,
    vendors,
  };
}
