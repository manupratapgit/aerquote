/**
 * Spend history from past POs. Pure and deterministic.
 * Savings quarter over quarter = what this quarter's quantities would have cost at last quarter's prices, minus what they cost.
 * Negative means prices went up.
 */
import { r2 } from "@/lib/normalize/normalize";

export interface PoRow {
  item_code: string;
  category: string;
  vendor_name: string;
  unit_price_inr: number;
  qty: number;
  po_date: string;
}

/** Indian financial year quarter: FY starts 1 April. 2026-11-06 is FY27 Q3. */
export function fyQuarter(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  const m = d.getUTCMonth(); // 0 = Jan
  const fyEnd = m >= 3 ? d.getUTCFullYear() + 1 : d.getUTCFullYear();
  const q = m >= 3 ? Math.floor((m - 3) / 3) + 1 : 4;
  return `FY${String(fyEnd).slice(2)} Q${q}`;
}

const qKey = (label: string) => label.replace(/FY(\d+) Q(\d)/, "$1$2");

export interface QuarterRow {
  quarter: string;
  spend: number;
  po_lines: number;
  savings_vs_prev_quarter: number | null;
  price_change_pct: number | null;
  top_vendor: string;
  top_vendor_share_pct: number;
}

export function spendByQuarter(pos: PoRow[], category?: string): QuarterRow[] {
  const rows = pos.filter((p) => !category || p.category === category);
  const quarters = [...new Set(rows.map((p) => fyQuarter(p.po_date)))].sort((a, b) => qKey(a).localeCompare(qKey(b)));
  const out: QuarterRow[] = [];
  quarters.forEach((q, i) => {
    const cur = rows.filter((p) => fyQuarter(p.po_date) === q);
    const spend = cur.reduce((s, p) => s + p.unit_price_inr * p.qty, 0);
    const byV = new Map<string, number>();
    for (const p of cur) byV.set(p.vendor_name, (byV.get(p.vendor_name) ?? 0) + p.unit_price_inr * p.qty);
    const top = [...byV.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
    let savings: number | null = null, change: number | null = null;
    if (i > 0) {
      const prev = new Map(rows.filter((p) => fyQuarter(p.po_date) === quarters[i - 1]).map((p) => [p.item_code, p.unit_price_inr]));
      const both = cur.filter((p) => prev.has(p.item_code));
      const atPrev = both.reduce((s, p) => s + prev.get(p.item_code)! * p.qty, 0);
      const atCur = both.reduce((s, p) => s + p.unit_price_inr * p.qty, 0);
      savings = r2(atPrev - atCur);
      change = atPrev ? r2(((atCur - atPrev) / atPrev) * 100) : null;
    }
    out.push({ quarter: q, spend: r2(spend), po_lines: cur.length, savings_vs_prev_quarter: savings, price_change_pct: change, top_vendor: top?.[0] ?? "", top_vendor_share_pct: spend ? r2(((top?.[1] ?? 0) / spend) * 100) : 0 });
  });
  return out;
}

export interface GroupRow {
  group: string;
  spend: number;
  share_pct: number;
  latest_quarter_spend: number;
}

export function spendByGroup(pos: PoRow[], by: "category" | "vendor", category?: string): GroupRow[] {
  const rows = pos.filter((p) => !category || p.category === category);
  const latest = rows.map((p) => fyQuarter(p.po_date)).sort((a, b) => qKey(b).localeCompare(qKey(a)))[0];
  const total = rows.reduce((s, p) => s + p.unit_price_inr * p.qty, 0);
  const m = new Map<string, { spend: number; latest: number }>();
  for (const p of rows) {
    const k = by === "category" ? p.category : p.vendor_name;
    const x = m.get(k) ?? { spend: 0, latest: 0 };
    x.spend += p.unit_price_inr * p.qty;
    if (fyQuarter(p.po_date) === latest) x.latest += p.unit_price_inr * p.qty;
    m.set(k, x);
  }
  return [...m.entries()]
    .map(([group, x]) => ({ group, spend: r2(x.spend), share_pct: total ? r2((x.spend / total) * 100) : 0, latest_quarter_spend: r2(x.latest) }))
    .sort((a, b) => b.spend - a.spend);
}
