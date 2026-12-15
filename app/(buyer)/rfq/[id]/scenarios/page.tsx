import Link from "next/link";
import { notFound } from "next/navigation";
import { Download, IndianRupee, ListChecks, PiggyBank, Users } from "lucide-react";
import { Card } from "@/components/ui/card";
import { KpiCard } from "@/components/ui/kpi";
import { ScenarioBuilder } from "@/components/scenarios/builder";
import { SensitivityPanel } from "@/components/scenarios/sensitivity";
import { getRfxByCode } from "@/lib/server/inbox";
import { db } from "@/lib/server/db";
import { formatINRCompact } from "@/lib/format";
import type { ScenarioResult } from "@/lib/scenarios/engine";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

const price = (n: number | null) => (n == null ? "n/a" : `INR ${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`);

export default async function ScenariosPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ s?: string }> }) {
  const { id } = await params;
  const { s } = await searchParams;
  const rfx = await getRfxByCode(id);
  if (!rfx) notFound();
  const [list, vendors] = await Promise.all([
    db().from("scenarios").select("id, name, created_by, created_at, result").eq("rfx_id", rfx.id).order("created_at", { ascending: false }),
    db().from("vendors").select("short_code, name").order("short_code"),
  ]);
  const scenarios = (list.data ?? []) as { id: string; name: string; created_by: string; created_at: string; result: ScenarioResult }[];
  const cur = scenarios.find((x) => x.id === s) ?? scenarios[0];
  const r = cur?.result;

  return (
    <div className="space-y-4">
      <Card className="p-4">
        <div className="mb-3 text-sm font-semibold">New scenario</div>
        <ScenarioBuilder rfqCode={id} vendors={(vendors.data ?? []).map((v) => ({ code: v.short_code, name: v.name }))} />
      </Card>

      {!cur ? (
        <p className="text-sm text-muted">No scenarios yet. Run one above, or ask the Analyst.</p>
      ) : (
        <div className="grid gap-4 lg:grid-cols-[260px_1fr]">
          <Card className="h-fit p-2">
            <div className="px-2 py-1.5 text-xs font-semibold text-muted">Saved scenarios</div>
            {scenarios.map((x) => (
              <Link key={x.id} href={`/rfq/${id}/scenarios?s=${x.id}`} className={cn("block rounded-input px-2 py-2 text-sm hover:bg-page", x.id === cur.id && "bg-brand-soft text-brand")}>
                <div className="font-medium">{x.name}</div>
                <div className="text-[11px] text-muted">
                  {formatINRCompact(x.result.total)} · {x.result.lines_covered}/{x.result.lines_total} lines · by {x.created_by}
                </div>
              </Link>
            ))}
          </Card>

          <div className="min-w-0 space-y-4">
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
              <KpiCard icon={<IndianRupee className="h-5 w-5" />} tone="brand" label="Award total" value={formatINRCompact(r!.total)} trend={`${r!.lines_covered} of ${r!.lines_total} lines`} />
              <KpiCard icon={<PiggyBank className="h-5 w-5" />} tone="success" label="Savings vs last PO" value={formatINRCompact(r!.savings)} trend={r!.savings_pct != null ? `${r!.savings_pct}% on the same lines` : undefined} trendTone={r!.savings >= 0 ? "success" : "danger"} />
              <KpiCard icon={<Users className="h-5 w-5" />} tone="info" label="Vendors awarded" value={r!.by_vendor.length} trend={r!.by_vendor[0] ? `Top: ${r!.by_vendor[0].vendor} at ${r!.by_vendor[0].share_pct}%` : undefined} />
              <KpiCard icon={<ListChecks className="h-5 w-5" />} tone={r!.uncovered.length ? "warning" : "success"} label="Lines without an award" value={r!.uncovered.length} trend={r!.feasible ? "Constraints met" : "Constraints not fully met"} trendTone={r!.feasible ? "success" : "danger"} />
            </div>

            <Card className="p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="font-semibold">{cur.name}</div>
                  <ul className="mt-1 space-y-0.5 text-xs text-muted">{r!.method.map((m, i) => <li key={i}>{m}</li>)}</ul>
                  {r!.excluded_vendors.length > 0 && <p className="mt-1 text-xs text-muted">Excluded: {r!.excluded_vendors.map((e) => `${e.vendor} (${e.reason})`).join(", ")}</p>}
                </div>
                <a href={`/api/export/scenario?rfq=${id}&id=${cur.id}`} className="inline-flex items-center gap-1.5 rounded-input border border-line px-3 py-1.5 text-sm font-medium text-brand hover:bg-brand-soft">
                  <Download className="h-4 w-4" /> CSV
                </a>
              </div>
              {r!.constraint_moves.length > 0 && (
                <div className="mt-3 rounded-input bg-page px-3 py-2 text-xs">
                  <div className="mb-1 font-medium">Moves to meet constraints</div>
                  <ul className="space-y-0.5">{r!.constraint_moves.map((m, i) => <li key={i}>{m}</li>)}</ul>
                </div>
              )}
              <div className="mt-3">
                <div className="mb-1.5 text-xs font-medium">Sensitivity</div>
                <SensitivityPanel key={cur.id} rfqCode={id} scenarioId={cur.id} />
              </div>
            </Card>

            {r!.options && (
              <Card className="overflow-x-auto p-4">
                <div className="mb-2 text-sm font-semibold">Single-vendor options</div>
                <table className="w-full text-sm">
                  <thead className="text-left text-xs text-muted"><tr><th className="py-1">Vendor</th><th>Gate</th><th>Lines</th><th>Total</th><th>Savings vs last PO</th><th>Not covered</th></tr></thead>
                  <tbody>
                    {r!.options.map((o) => (
                      <tr key={o.vendor} className="border-t border-line">
                        <td className="py-1.5">{o.vendor} {o.name}</td><td>{o.gate}</td><td>{o.lines_covered}</td><td className="num">{formatINRCompact(o.total)}</td>
                        <td className="num">{formatINRCompact(o.savings)} {o.savings_pct != null && <span className="text-muted">({o.savings_pct}%)</span>}</td>
                        <td className="text-xs text-muted">{o.not_covered?.join(", ") || "none"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Card>
            )}

            <div className="grid gap-4 xl:grid-cols-[1fr_320px]">
              <Card className="overflow-x-auto p-4">
                <div className="mb-2 text-sm font-semibold">Allocation</div>
                <table className="w-full text-sm">
                  <thead className="text-left text-xs text-muted"><tr><th className="py-1">Line</th><th>Vendor</th><th className="text-right">Unit price</th><th className="text-right">Annual value</th><th className="text-right">Last PO</th><th className="text-right">Saving</th></tr></thead>
                  <tbody>
                    {r!.allocation.map((a) => (
                      <tr key={a.line_no} className="border-t border-line">
                        <td className="py-1.5">{a.line_no}. {a.code}</td>
                        <td>{a.vendor}{a.is_alternate && <span className="ml-1 rounded-full bg-alt-soft px-1.5 text-[10px] font-semibold text-alt">ALT</span>}</td>
                        <td className="num text-right">{price(a.unit_price)}</td>
                        <td className="num text-right">{formatINRCompact(a.annual_value)}</td>
                        <td className="num text-right">{price(a.last_po_price)}</td>
                        <td className={cn("num text-right", (a.saving_vs_last_po ?? 0) < 0 && "text-danger")}>{a.saving_vs_last_po == null ? "n/a" : formatINRCompact(a.saving_vs_last_po)}</td>
                      </tr>
                    ))}
                    {r!.uncovered.map((u) => (
                      <tr key={u.line_no} className="border-t border-line text-muted">
                        <td className="py-1.5">{u.line_no}. {u.code}</td><td colSpan={5} className="text-xs">Not awarded: {u.reason}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Card>
              <Card className="h-fit p-4">
                <div className="mb-2 text-sm font-semibold">Share by vendor</div>
                {r!.by_vendor.map((v) => (
                  <div key={v.vendor} className="mb-2">
                    <div className="flex justify-between text-xs"><span>{v.vendor} {v.name}</span><span className="num">{v.share_pct}%</span></div>
                    <div className="mt-1 h-2 rounded-full bg-page"><div className="h-2 rounded-full bg-brand" style={{ width: `${Math.min(100, v.share_pct)}%` }} /></div>
                    <div className="mt-0.5 text-[11px] text-muted">{v.lines} lines · {formatINRCompact(v.value)}</div>
                  </div>
                ))}
                {r!.single_source_lines.length > 0 && <p className="mt-2 text-[11px] text-muted">Single-source lines: {r!.single_source_lines.map((x) => `${x.line_no} (${x.vendor})`).join(", ")}</p>}
              </Card>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
