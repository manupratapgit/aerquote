/**
 * Award: a scenario's allocation plus buyer overrides, with totals, savings and risks. Pure and deterministic.
 * Totals follow the scenario engine exactly (same rounding, same baseline definition), so an award with no
 * overrides equals its scenario to the paisa.
 */
import { countable, priceOf, type CompareQuote } from "@/lib/compare/l1";
import { r2 } from "@/lib/normalize/normalize";
import type { AllocationRow, ScenarioLine, ScenarioResult, ScenarioVendor, UncoveredLine, VendorShare } from "@/lib/scenarios/engine";

export interface Override {
  line_no: number;
  to: string; // vendor short code
  reason: string;
}

export interface AwardRow extends AllocationRow {
  overridden?: { from: string | null; reason: string };
}

export type RiskLevel = "red" | "amber" | "ok";

export interface Risk {
  key: "single_source" | "concentration" | "unresolved_exceptions" | "alternates" | "conditional_discounts" | "fx_exposure" | "uncovered" | "outside_scenario";
  label: string;
  level: RiskLevel;
  detail: string;
  value?: number;
}

export interface AwardExceptionInput {
  vendor_id: string | null;
  rfx_line_id: string | null;
  type: string;
  severity: string;
  status: string;
}

export interface AwardInput {
  scenario: ScenarioResult;
  lines: ScenarioLine[];
  vendors: ScenarioVendor[];
  quotes: CompareQuote[];
  /** vendor_id|rfx_line_id of quotes that were converted from USD */
  usdQuotes: Set<string>;
  exceptions: AwardExceptionInput[];
  overrides: Override[];
}

export interface Award {
  basis: ScenarioResult["basis"];
  rows: AwardRow[];
  by_vendor: VendorShare[];
  uncovered: UncoveredLine[];
  total: number;
  lines_covered: number;
  lines_total: number;
  baseline_same_lines: number;
  savings: number;
  savings_pct: number | null;
  risks: Risk[];
  overrides: Override[];
}

const money = (n: number) => `INR ${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
const pct = (a: number, b: number) => (b ? r2((a / b) * 100) : 0);

export class OverrideError extends Error {}

export function buildAward(a: AwardInput): Award {
  const basis = a.scenario.basis;
  const opts = { basis: basis === "landed" ? ("landed" as const) : ("ex_gst" as const), includeAlternates: true };
  const vByCode = new Map(a.vendors.map((v) => [v.short_code, v]));
  const vById = new Map(a.vendors.map((v) => [v.id, v]));
  const lineByNo = new Map(a.lines.map((l) => [l.line_no, l]));
  const rows = new Map<number, AwardRow>(a.scenario.allocation.map((r) => [r.line_no, { ...r }]));
  const uncovered = new Map(a.scenario.uncovered.map((u) => [u.line_no, u]));

  for (const o of a.overrides) {
    if (!o.reason?.trim()) throw new OverrideError(`Line ${o.line_no}: a reason is required to override the scenario.`);
    const l = lineByNo.get(o.line_no);
    const v = vByCode.get(o.to);
    if (!l) throw new OverrideError(`Line ${o.line_no} is not on this RFx.`);
    if (!v) throw new OverrideError(`Unknown vendor ${o.to}.`);
    const cands = a.quotes
      .filter((q) => q.vendor_id === v.id && q.rfx_line_id === l.id && countable(q, opts))
      .sort((x, y) => Number(x.is_alternate) - Number(y.is_alternate));
    const q = cands[0];
    if (!q) throw new OverrideError(`Line ${o.line_no}: ${v.short_code} has no price that can count yet (missing, unconfirmed or an open outlier).`);
    const price = priceOf(q, opts.basis)!;
    const prev = rows.get(o.line_no);
    if (prev?.vendor === v.short_code) continue;
    rows.set(o.line_no, {
      line_no: l.line_no, code: l.code, category: l.category, vendor: v.short_code, unit_price: price, annual_qty: l.annual_qty,
      annual_value: r2(price * l.annual_qty), is_alternate: q.is_alternate, last_po_price: l.last_po_price,
      saving_vs_last_po: l.last_po_price != null ? r2((l.last_po_price - price) * l.annual_qty) : null,
      overridden: { from: prev?.vendor ?? null, reason: o.reason.trim() },
    });
    uncovered.delete(o.line_no);
  }

  const list = [...rows.values()].sort((x, y) => x.line_no - y.line_no);
  let total = 0, baseline = 0, onCovered = 0;
  for (const r of list) {
    total += r.annual_value;
    if (r.last_po_price != null) {
      baseline += r.last_po_price * r.annual_qty;
      onCovered += r.annual_value;
    }
  }
  const byV = new Map<string, { lines: number; value: number }>();
  for (const r of list) {
    const x = byV.get(r.vendor) ?? { lines: 0, value: 0 };
    x.lines++;
    x.value += r.annual_value;
    byV.set(r.vendor, x);
  }
  const by_vendor = [...byV.entries()]
    .map(([vendor, x]) => ({ vendor, name: vByCode.get(vendor)!.name, lines: x.lines, value: r2(x.value), share_pct: total ? r2((x.value / total) * 100) : 0 }))
    .sort((x, y) => y.value - x.value);
  const savings = r2(baseline - onCovered);
  total = r2(total);

  // ---------------- risks
  const risks: Risk[] = [];
  const awardedKey = new Set(list.map((r) => `${vByCode.get(r.vendor)!.id}|${lineByNo.get(r.line_no)!.id}`));
  const awardedVendorIds = new Set(list.map((r) => vByCode.get(r.vendor)!.id));

  // single source: only one vendor (any vendor, any make) has a countable price for the line
  const single = list.filter((r) => {
    const l = lineByNo.get(r.line_no)!;
    return new Set(a.quotes.filter((q) => q.rfx_line_id === l.id && countable(q, opts)).map((q) => q.vendor_id)).size === 1;
  });
  const singleVal = r2(single.reduce((s, r) => s + r.annual_value, 0));
  risks.push({
    key: "single_source", label: "Single-source share", value: pct(singleVal, total),
    level: single.length === 0 ? "ok" : pct(singleVal, total) > 10 ? "red" : "amber",
    detail: single.length ? `${single.length} line${single.length === 1 ? "" : "s"} (${money(singleVal)}, ${pct(singleVal, total)}% of the award) ${single.length === 1 ? "has" : "have"} only one vendor with a countable price: ${single.map((r) => `line ${r.line_no} ${r.vendor}`).join(", ")}.` : "Every awarded line has at least two vendors with a countable price.",
  });
  const top = by_vendor[0];
  if (top) risks.push({ key: "concentration", label: "Vendor concentration", value: top.share_pct, level: top.share_pct > 70 ? "red" : top.share_pct > 50 ? "amber" : "ok", detail: `${top.vendor} ${top.name} holds ${top.share_pct}% of the award value.` });

  const unresolved = a.exceptions.filter((e) =>
    (e.status === "open" || e.status === "sent_to_vendor") && e.severity !== "info" && e.vendor_id && awardedVendorIds.has(e.vendor_id) &&
    (e.rfx_line_id == null || awardedKey.has(`${e.vendor_id}|${e.rfx_line_id}`)));
  const red = unresolved.filter((e) => e.severity === "red").length;
  risks.push({
    key: "unresolved_exceptions", label: "Unresolved exceptions", value: unresolved.length,
    level: red ? "red" : unresolved.length ? "amber" : "ok",
    detail: unresolved.length ? `${unresolved.length} open on awarded vendors and lines (${red} red), ${unresolved.filter((e) => e.status === "sent_to_vendor").length} already asked of the vendor.` : "None on awarded vendors and lines.",
  });

  const alts = list.filter((r) => r.is_alternate);
  risks.push({ key: "alternates", label: "Alternates accepted", value: alts.length, level: alts.length ? "amber" : "ok", detail: alts.length ? `${alts.length} lines awarded on an offered alternate make: ${alts.map((r) => `line ${r.line_no} ${r.vendor}`).join(", ")}.` : "All lines awarded on the specified make." });

  const cond = a.exceptions.filter((e) => e.type === "conditional_discount" && e.vendor_id && awardedVendorIds.has(e.vendor_id) && e.status !== "ignored");
  risks.push({
    key: "conditional_discounts", label: "Conditional discounts", value: cond.length, level: cond.length ? "amber" : "ok",
    detail: cond.length ? `${[...new Set(cond.map((e) => vById.get(e.vendor_id!)!.short_code))].join(", ")} ${new Set(cond.map((e) => e.vendor_id)).size === 1 ? "offers" : "offer"} a discount with a condition. It is not included in the award total; confirm before raising POs.` : "No conditional discounts on awarded vendors.",
  });

  const fxVal = r2(list.filter((r) => a.usdQuotes.has(`${vByCode.get(r.vendor)!.id}|${lineByNo.get(r.line_no)!.id}`)).reduce((s, r) => s + r.annual_value, 0));
  risks.push({
    key: "fx_exposure", label: "FX exposure", value: pct(fxVal, total), level: fxVal > 0 ? "amber" : "ok",
    detail: fxVal > 0 ? `${money(fxVal)} (${pct(fxVal, total)}% of the award) is priced in USD. A 1% move in USD/INR changes it by about ${money(r2(fxVal / 100))}.` : "No awarded line is priced in a foreign currency.",
  });

  if (uncovered.size) risks.push({ key: "uncovered", label: "Lines without an award", value: uncovered.size, level: "amber", detail: `${uncovered.size} lines: ${[...uncovered.keys()].sort((x, y) => x - y).join(", ")}. Re-source or ask vendors to quote.` });

  const outside = list.filter((r) => r.overridden && !a.scenario.eligible_vendors.includes(r.vendor));
  if (outside.length) risks.push({ key: "outside_scenario", label: "Awarded outside the scenario's eligible vendors", value: outside.length, level: "red", detail: outside.map((r) => `line ${r.line_no} to ${r.vendor} (${vByCode.get(r.vendor)!.gate === "fail" ? "quality gate failed" : "not eligible in this scenario"})`).join(", ") + "." });

  return {
    basis, rows: list, by_vendor, uncovered: [...uncovered.values()].sort((x, y) => x.line_no - y.line_no), total, lines_covered: list.length, lines_total: a.lines.length,
    baseline_same_lines: r2(baseline), savings, savings_pct: baseline > 0 ? r2((savings / baseline) * 100) : null, risks, overrides: a.overrides,
  };
}
