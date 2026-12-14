/**
 * Award scenarios. Pure and deterministic: same inputs, same allocation, same totals.
 * Trust rule applies: only countable values (confirmed, converted, accepted_by_buyer, no open outlier) are allocated.
 */
import { countable, priceOf, type CompareOptions, type CompareQuote } from "@/lib/compare/l1";
import { r2 } from "@/lib/normalize/normalize";

export type Strategy = "l1_per_line" | "single_vendor" | "split";

export interface ScenarioParams {
  strategy: Strategy;
  basis: "unit_ex_gst" | "landed";
  eligible?: { quality_gate_pass?: boolean; exclude_vendor_ids?: string[] };
  constraints?: { max_share_per_vendor?: number; min_vendors?: number; exclude_alternates?: boolean; like_for_like_only?: boolean };
  /** single_vendor: the vendor to evaluate; omitted means rank every eligible vendor */
  vendor_id?: string;
}

export interface ScenarioLine {
  id: string;
  line_no: number;
  code: string;
  category: string;
  annual_qty: number;
  last_po_price: number | null;
}

export interface ScenarioVendor {
  id: string;
  short_code: string;
  name: string;
  gate: "pass" | "fail" | "unknown";
}

export interface AllocationRow {
  line_no: number;
  code: string;
  category: string;
  vendor: string;
  unit_price: number;
  annual_qty: number;
  annual_value: number;
  is_alternate: boolean;
  last_po_price: number | null;
  saving_vs_last_po: number | null;
}

export interface VendorShare {
  vendor: string;
  name: string;
  lines: number;
  value: number;
  share_pct: number;
}

export interface UncoveredLine {
  line_no: number;
  code: string;
  reason: string;
}

export interface SingleVendorOption {
  vendor: string;
  name: string;
  gate: string;
  lines_covered: number;
  total: number;
  baseline_same_lines: number;
  savings: number;
  savings_pct: number | null;
  not_covered: number[];
}

export interface ScenarioResult {
  strategy: Strategy;
  basis: ScenarioParams["basis"];
  method: string[];
  eligible_vendors: string[];
  excluded_vendors: { vendor: string; reason: string }[];
  allocation: AllocationRow[];
  by_vendor: VendorShare[];
  uncovered: UncoveredLine[];
  single_source_lines: { line_no: number; code: string; vendor: string }[];
  options?: SingleVendorOption[];
  constraint_moves: string[];
  feasible: boolean;
  total: number;
  lines_covered: number;
  lines_total: number;
  baseline_same_lines: number;
  savings: number;
  savings_pct: number | null;
}

const money = (n: number) => `INR ${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

interface Ctx {
  lines: ScenarioLine[];
  vendors: ScenarioVendor[];
  quotes: CompareQuote[];
  opts: CompareOptions;
  eligibleIds: Set<string>;
}

/** Countable quotes per line from eligible vendors, cheapest first, genuine make preferred on ties. */
function candidates(c: Ctx, lineId: string) {
  const code = new Map(c.vendors.map((v) => [v.id, v.short_code]));
  return c.quotes
    .filter((q) => q.rfx_line_id === lineId && c.eligibleIds.has(q.vendor_id) && countable(q, c.opts))
    .map((q) => ({ q, price: priceOf(q, c.opts.basis)! }))
    .sort((a, b) => a.price - b.price || Number(a.q.is_alternate) - Number(b.q.is_alternate) || code.get(a.q.vendor_id)!.localeCompare(code.get(b.q.vendor_id)!));
}

function summarize(c: Ctx, pick: Map<string, { q: CompareQuote; price: number }>, base: Omit<ScenarioResult, "allocation" | "by_vendor" | "uncovered" | "single_source_lines" | "total" | "lines_covered" | "lines_total" | "baseline_same_lines" | "savings" | "savings_pct">): ScenarioResult {
  const vById = new Map(c.vendors.map((v) => [v.id, v]));
  const allocation: AllocationRow[] = [];
  const uncovered: UncoveredLine[] = [];
  const single: ScenarioResult["single_source_lines"] = [];
  let total = 0, baseline = 0, lastOnCovered = 0;
  for (const l of c.lines) {
    const p = pick.get(l.id);
    const cands = candidates(c, l.id);
    if (new Set(cands.map((x) => x.q.vendor_id)).size === 1) single.push({ line_no: l.line_no, code: l.code, vendor: vById.get(cands[0].q.vendor_id)!.short_code });
    if (!p) {
      const any = c.quotes.filter((q) => q.rfx_line_id === l.id && c.eligibleIds.has(q.vendor_id) && q.status !== "missing" && (c.opts.includeAlternates || !q.is_alternate));
      uncovered.push({
        line_no: l.line_no,
        code: l.code,
        reason: any.length
          ? `eligible quotes exist but none can count yet: ${any.map((q) => `${vById.get(q.vendor_id)!.short_code} ${q.held ? "open outlier" : q.status}`).join(", ")}`
          : base.strategy === "single_vendor" ? "not quoted by this vendor" : "no quote from an eligible vendor",
      });
      continue;
    }
    const value = r2(p.price * l.annual_qty);
    total += value;
    const saving = l.last_po_price != null ? r2((l.last_po_price - p.price) * l.annual_qty) : null;
    if (l.last_po_price != null) {
      baseline += l.last_po_price * l.annual_qty;
      lastOnCovered += value;
    }
    allocation.push({
      line_no: l.line_no, code: l.code, category: l.category, vendor: vById.get(p.q.vendor_id)!.short_code, unit_price: p.price, annual_qty: l.annual_qty,
      annual_value: value, is_alternate: p.q.is_alternate, last_po_price: l.last_po_price, saving_vs_last_po: saving,
    });
  }
  const byV = new Map<string, { lines: number; value: number }>();
  for (const a of allocation) {
    const x = byV.get(a.vendor) ?? { lines: 0, value: 0 };
    x.lines++;
    x.value += a.annual_value;
    byV.set(a.vendor, x);
  }
  const by_vendor = [...byV.entries()]
    .map(([vendor, x]) => ({ vendor, name: c.vendors.find((v) => v.short_code === vendor)!.name, lines: x.lines, value: r2(x.value), share_pct: total ? r2((x.value / total) * 100) : 0 }))
    .sort((a, b) => b.value - a.value);
  const savings = r2(baseline - lastOnCovered);
  return {
    ...base, allocation, by_vendor, uncovered, single_source_lines: single, total: r2(total), lines_covered: allocation.length, lines_total: c.lines.length,
    baseline_same_lines: r2(baseline), savings, savings_pct: baseline > 0 ? r2((savings / baseline) * 100) : null,
  };
}

export function runScenario(lines: ScenarioLine[], vendors: ScenarioVendor[], quotes: CompareQuote[], p: ScenarioParams): ScenarioResult {
  const likeForLike = p.constraints?.like_for_like_only ?? p.constraints?.exclude_alternates ?? true;
  const opts: CompareOptions = { basis: p.basis === "landed" ? "landed" : "ex_gst", includeAlternates: !likeForLike };
  const replied = new Set(quotes.filter((q) => q.status !== "missing").map((q) => q.vendor_id));
  const excluded: ScenarioResult["excluded_vendors"] = [];
  const eligibleIds = new Set<string>();
  for (const v of vendors) {
    if (!replied.has(v.id)) excluded.push({ vendor: v.short_code, reason: "no quote received" });
    else if (p.eligible?.exclude_vendor_ids?.includes(v.id)) excluded.push({ vendor: v.short_code, reason: "excluded by request" });
    else if (p.eligible?.quality_gate_pass && v.gate !== "pass") excluded.push({ vendor: v.short_code, reason: `quality gates ${v.gate}` });
    else eligibleIds.add(v.id);
  }
  const c: Ctx = { lines, vendors, quotes, opts, eligibleIds };
  const method = [
    `Strategy: ${p.strategy.replace(/_/g, " ")}`,
    `Price basis: ${p.basis === "landed" ? "landed (ex-GST plus estimated duty and freight where excluded)" : "unit price ex-GST"}`,
    likeForLike ? "Like-for-like only: alternate makes excluded" : "Alternate makes allowed",
    `Eligible vendors: ${[...eligibleIds].map((id) => vendors.find((v) => v.id === id)!.short_code).join(", ") || "none"}`,
    "Only confirmed, converted or buyer-accepted values without an open outlier are allocated",
  ];
  if (p.constraints?.max_share_per_vendor != null) method.push(`No vendor above ${p.constraints.max_share_per_vendor}% of awarded value`);
  if (p.constraints?.min_vendors != null) method.push(`At least ${p.constraints.min_vendors} vendors`);
  const base = { strategy: p.strategy, basis: p.basis, method, eligible_vendors: [...eligibleIds].map((id) => vendors.find((v) => v.id === id)!.short_code).sort(), excluded_vendors: excluded, constraint_moves: [] as string[], feasible: true };

  if (p.strategy === "single_vendor") {
    const optionFor = (vid: string) => {
      const pick = new Map<string, { q: CompareQuote; price: number }>();
      for (const l of lines) {
        const x = candidates({ ...c, eligibleIds: new Set([vid]) }, l.id)[0];
        if (x) pick.set(l.id, x);
      }
      return summarize({ ...c, eligibleIds: new Set([vid]) }, pick, { ...base, strategy: "single_vendor" });
    };
    const ids = p.vendor_id ? [p.vendor_id].filter((id) => eligibleIds.has(id)) : [...eligibleIds];
    const results = ids.map((id) => ({ id, r: optionFor(id) }));
    const options: SingleVendorOption[] = results
      .map(({ id, r }) => {
        const v = vendors.find((x) => x.id === id)!;
        return { vendor: v.short_code, name: v.name, gate: v.gate, lines_covered: r.lines_covered, total: r.total, baseline_same_lines: r.baseline_same_lines, savings: r.savings, savings_pct: r.savings_pct, not_covered: r.uncovered.map((u) => u.line_no) };
      })
      .sort((a, b) => b.lines_covered - a.lines_covered || a.total - b.total || a.vendor.localeCompare(b.vendor));
    method.push("Options ranked by lines covered, then by total. Totals are not comparable across options that cover different lines.");
    const top = options[0] ? results.find((x) => vendors.find((v) => v.id === x.id)!.short_code === options[0].vendor)!.r : summarize(c, new Map(), base);
    return { ...top, method, eligible_vendors: base.eligible_vendors, excluded_vendors: excluded, options };
  }

  // L1 per line (also the starting point for split)
  const pick = new Map<string, { q: CompareQuote; price: number }>();
  for (const l of lines) {
    const x = candidates(c, l.id)[0];
    if (x) pick.set(l.id, x);
  }
  if (p.strategy === "l1_per_line") return summarize(c, pick, base);

  // Split: move lines off any vendor above the cap at the lowest cost per rupee moved, then add vendors up to min_vendors.
  const cap = p.constraints?.max_share_per_vendor;
  const minV = p.constraints?.min_vendors;
  const qty = new Map(lines.map((l) => [l.id, l.annual_qty]));
  const lineNo = new Map(lines.map((l) => [l.id, l.line_no]));
  const code = new Map(vendors.map((v) => [v.id, v.short_code]));
  const shares = () => {
    let t = 0;
    const by = new Map<string, number>();
    for (const [lid, x] of pick) {
      const v = x.price * qty.get(lid)!;
      t += v;
      by.set(x.q.vendor_id, (by.get(x.q.vendor_id) ?? 0) + v);
    }
    return { t, by };
  };
  const moves: string[] = [];
  const move = (lid: string, to: { q: CompareQuote; price: number }, why: string) => {
    const from = pick.get(lid)!;
    const extra = (to.price - from.price) * qty.get(lid)!;
    moves.push(`Line ${lineNo.get(lid)}: ${code.get(from.q.vendor_id)} to ${code.get(to.q.vendor_id)} (${why}), cost ${extra >= 0 ? "+" : ""}${money(r2(extra))}`);
    pick.set(lid, to);
  };
  let feasible = true;
  if (cap != null) {
    for (let guard = 0; guard < 500; guard++) {
      const { t, by } = shares();
      const over = [...by.entries()].filter(([, v]) => (v / t) * 100 > cap + 1e-9).sort((a, b) => b[1] - a[1] || code.get(a[0])!.localeCompare(code.get(b[0])!));
      if (!over.length) break;
      const [vid] = over[0];
      let best: { lid: string; to: { q: CompareQuote; price: number }; metric: number } | null = null;
      for (const [lid, cur] of [...pick.entries()].filter(([, x]) => x.q.vendor_id === vid).sort((a, b) => lineNo.get(a[0])! - lineNo.get(b[0])!)) {
        const curVal = cur.price * qty.get(lid)!;
        for (const alt of candidates(c, lid).filter((x) => x.q.vendor_id !== vid)) {
          const altVal = alt.price * qty.get(lid)!;
          const newT = t - curVal + altVal;
          if (((by.get(alt.q.vendor_id) ?? 0) + altVal) / newT * 100 > cap + 1e-9) continue;
          const metric = (altVal - curVal) / curVal;
          if (!best || metric < best.metric - 1e-12) best = { lid, to: alt, metric };
          break; // cheapest alternative that fits is enough for this line
        }
      }
      if (!best) {
        feasible = false;
        const closest = [...by.entries()].sort((a, b) => b[1] - a[1]).map(([id, v]) => `${code.get(id)} ${r2((v / t) * 100)}%`).join(", ");
        moves.push(`Cannot bring ${code.get(vid)} to ${cap}% or less: every remaining move would push another eligible vendor over ${cap}% or has no other countable quote. Closest split found: ${closest}.`);
        break;
      }
      move(best.lid, best.to, `keeps ${code.get(vid)} at or under ${cap}%`);
    }
  }
  if (minV != null) {
    for (let guard = 0; guard < 50; guard++) {
      const used = new Set([...pick.values()].map((x) => x.q.vendor_id));
      if (used.size >= minV) break;
      let best: { lid: string; to: { q: CompareQuote; price: number }; extra: number } | null = null;
      for (const [lid, cur] of pick) {
        for (const alt of candidates(c, lid).filter((x) => !used.has(x.q.vendor_id))) {
          const extra = (alt.price - cur.price) * qty.get(lid)!;
          if (!best || extra < best.extra) best = { lid, to: alt, extra };
          break;
        }
      }
      if (!best) {
        feasible = false;
        moves.push(`Cannot reach ${minV} vendors: no other eligible vendor has a countable quote.`);
        break;
      }
      move(best.lid, best.to, `adds a vendor to reach ${minV}`);
    }
  }
  return summarize(c, pick, { ...base, constraint_moves: moves, feasible });
}

/** Per-line comparison of two results: lines whose awarded vendor changed. */
export function allocationChanges(a: ScenarioResult, b: ScenarioResult) {
  const m = new Map(a.allocation.map((x) => [x.line_no, x]));
  return b.allocation
    .filter((x) => m.get(x.line_no)?.vendor !== x.vendor)
    .map((x) => ({ line_no: x.line_no, code: x.code, from: m.get(x.line_no)?.vendor ?? "none", to: x.vendor }));
}
