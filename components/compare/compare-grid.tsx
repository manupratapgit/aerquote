"use client";

import { Fragment, useMemo, useState, useTransition } from "react";
import { BadgeCheck, CircleHelp, CircleX, IndianRupee, PiggyBank, ListChecks, TriangleAlert, Settings2 } from "lucide-react";
import { Card } from "@/components/ui/card";
import { KpiCard } from "@/components/ui/kpi";
import { StatusPill } from "@/components/ui/pill";
import { Button } from "@/components/ui/button";
import { CellDrawer, fmtPrice } from "./cell-drawer";
import { l1ByLine, l1Summary, priceOf, vendorTotal, type CompareOptions } from "@/lib/compare/l1";
import { formatINRCompact } from "@/lib/format";
import { setLandedEstimates } from "@/app/(buyer)/rfq/[id]/exceptions/actions";
import type { CompareLineView, CompareQuoteView, CompareVendorView } from "@/lib/server/compare";
import { cn } from "@/lib/utils";

const CATEGORY_ORDER = ["Bearings and power transmission", "Fasteners", "Electrical and switchgear", "Lubricants"];

function Gate({ g }: { g: CompareVendorView["gate"] }) {
  if (g === "pass") return <span className="inline-flex items-center gap-1 text-[11px] font-medium text-success"><BadgeCheck className="h-3.5 w-3.5" /> Gates pass</span>;
  if (g === "fail") return <span className="inline-flex items-center gap-1 text-[11px] font-medium text-danger"><CircleX className="h-3.5 w-3.5" /> Gates fail</span>;
  return <span className="inline-flex items-center gap-1 text-[11px] font-medium text-warning"><CircleHelp className="h-3.5 w-3.5" /> Gates unknown</span>;
}

function Toggle<T extends string>({ value, options, onChange }: { value: T; options: { v: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <div className="inline-flex rounded-input border border-line bg-white p-0.5 text-sm">
      {options.map((o) => (
        <button key={o.v} onClick={() => onChange(o.v)} className={cn("rounded-[6px] px-3 py-1", value === o.v ? "bg-brand-soft font-medium text-brand" : "text-muted hover:text-ink")}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function CompareGrid({
  rfqCode, lines, quotes, vendors, params,
}: {
  rfqCode: string;
  lines: CompareLineView[];
  quotes: CompareQuoteView[];
  vendors: CompareVendorView[];
  params: { fxUsdInr: number; fxDate: string; dutyPct: number; freightPct: number };
}) {
  const [basis, setBasis] = useState<CompareOptions["basis"]>("ex_gst");
  const [alts, setAlts] = useState<"like" | "alts">("like");
  const [cell, setCell] = useState<{ vendorId: string; lineId: string; isAlt: boolean } | null>(null);
  const [est, setEst] = useState({ duty: String(params.dutyPct), freight: String(params.freightPct), open: false });
  const [saving, start] = useTransition();
  const o: CompareOptions = { basis, includeAlternates: alts === "alts" };

  const cl = useMemo(() => lines.map((l) => ({ id: l.id, annual_qty: l.annual_qty, last_po_price: l.last_po?.price ?? null })), [lines]);
  const l1 = useMemo(() => new Map(l1ByLine(cl, quotes, o).map((x) => [x.rfx_line_id, x])), [cl, quotes, basis, alts]); // eslint-disable-line react-hooks/exhaustive-deps
  const summary = useMemo(() => l1Summary(cl, quotes, o), [cl, quotes, basis, alts]); // eslint-disable-line react-hooks/exhaustive-deps
  const shown = vendors.filter((v) => v.replied);
  const openRed = shown.reduce((s, v) => s + v.open.red, 0);
  const byKey = useMemo(() => {
    const m = new Map<string, CompareQuoteView[]>();
    for (const q of quotes) m.set(`${q.vendor_id}|${q.rfx_line_id}`, [...(m.get(`${q.vendor_id}|${q.rfx_line_id}`) ?? []), q]);
    return m;
  }, [quotes]);
  const vName = new Map(vendors.map((v) => [v.id, v.short_code]));
  // the usual order first, then any other category, so no line is ever left out of the grid
  const categories = [...CATEGORY_ORDER.filter((c) => lines.some((l) => l.category === c)), ...[...new Set(lines.map((l) => l.category))].filter((c) => !CATEGORY_ORDER.includes(c)).sort()];

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        <KpiCard icon={<IndianRupee className="h-5 w-5" />} tone="brand" label={`L1 total, ${alts === "like" ? "like-for-like" : "with alternates"}${basis === "landed" ? ", landed" : ""}`} value={formatINRCompact(summary.total)} trend={`${summary.linesCounted} of ${summary.linesTotal} lines`} />
        <KpiCard
          icon={<PiggyBank className="h-5 w-5" />}
          tone="success"
          label="Savings vs last PO"
          value={formatINRCompact(summary.savings)}
          trend={summary.savingsPct != null ? `${summary.savingsPct}% on ${summary.linesWithBaseline} lines with PO history` : undefined}
          trendTone={summary.savings >= 0 ? "success" : "danger"}
        />
        <KpiCard icon={<ListChecks className="h-5 w-5" />} tone="info" label="Coverage" value={`${summary.linesCounted} of ${summary.linesTotal}`} trend="lines with at least one countable price" />
        <KpiCard icon={<TriangleAlert className="h-5 w-5" />} tone="danger" label="Open red exceptions" value={openRed} trend={openRed ? "Review before award" : "None open"} trendTone={openRed ? "danger" : "success"} />
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Toggle value={basis} onChange={setBasis} options={[{ v: "ex_gst", label: "Unit ex-GST" }, { v: "landed", label: "Landed" }]} />
        <Toggle value={alts} onChange={setAlts} options={[{ v: "like", label: "Like-for-like only" }, { v: "alts", label: "Include alternates" }]} />
        <span className="text-xs text-muted">
          FX {params.fxUsdInr} INR/USD as of {params.fxDate}.{basis === "landed" && ` Landed adds estimated duty ${params.dutyPct}% (imports) and freight ${params.freightPct}% where excluded.`}
        </span>
        {basis === "landed" && (
          <Button variant="ghost" size="sm" onClick={() => setEst({ ...est, open: !est.open })}>
            <Settings2 className="h-3.5 w-3.5" /> Edit estimates
          </Button>
        )}
        {basis === "landed" && est.open && (
          <form
            className="flex items-center gap-1.5 text-xs"
            onSubmit={(e) => {
              e.preventDefault();
              start(async () => {
                await setLandedEstimates(rfqCode, Number(est.duty), Number(est.freight));
                setEst((s) => ({ ...s, open: false }));
              });
            }}
          >
            Duty % <input value={est.duty} onChange={(e) => setEst({ ...est, duty: e.target.value })} className="h-8 w-16 rounded-input border border-line px-2" />
            Freight % <input value={est.freight} onChange={(e) => setEst({ ...est, freight: e.target.value })} className="h-8 w-16 rounded-input border border-line px-2" />
            <Button size="sm" type="submit" disabled={saving}>Save</Button>
          </form>
        )}
      </div>

      <Card className="overflow-x-auto">
        <table className="w-full min-w-[1200px] border-separate border-spacing-0 text-sm">
          <thead>
            <tr className="align-top">
              <th className="sticky left-0 z-10 w-[300px] border-b border-line bg-white px-4 py-3 text-left text-xs font-medium text-muted">Line</th>
              {shown.map((v) => {
                const t = vendorTotal(v.id, cl, quotes, o);
                const quoted = lines.filter((l) => (byKey.get(`${v.id}|${l.id}`) ?? []).some((q) => q.status !== "missing" && (o.includeAlternates || !q.is_alternate))).length;
                return (
                  <th key={v.id} className="min-w-[150px] border-b border-l border-line px-3 py-3 text-left font-normal">
                    <div className="flex items-center gap-1.5">
                      <span className="flex h-6 w-6 items-center justify-center rounded-full bg-brand-soft text-[10px] font-semibold text-brand">{v.short_code}</span>
                      <span className="truncate text-xs font-semibold" title={v.name}>{v.name}</span>
                    </div>
                    <div className="mt-1.5 space-y-0.5 text-[11px] text-muted">
                      <div>Quoted {quoted}/{lines.length} · in totals {t.linesCounted}</div>
                      <div className="num font-medium text-ink">{formatINRCompact(t.total)}</div>
                      <div title={v.gateReasons.join(" ")}><Gate g={v.gate} /></div>
                      <div>Lead {v.leadTime ?? "n/a"}</div>
                      <div className="truncate" title={v.payment ?? ""}>{v.payment ?? "Payment n/a"}</div>
                      <div className="flex gap-1">
                        {v.open.red > 0 && (
                          <a href={`/rfq/${rfqCode}/exceptions?vendor=${v.id}`} className="rounded-full bg-danger-soft px-1.5 text-danger hover:underline" title="Open exceptions that could mislead a total (price outlier, unapproved alternate, conflicting values, unclear unit or low-confidence read). Fix before award.">
                            {v.open.red} to fix
                          </a>
                        )}
                        {v.open.amber > 0 && (
                          <a href={`/rfq/${rfqCode}/exceptions?vendor=${v.id}`} className="rounded-full bg-warning-soft px-1.5 text-warning hover:underline" title="Open exceptions that need a buyer or vendor follow-up, such as a missing quote, answer or document.">
                            {v.open.amber} follow-ups
                          </a>
                        )}
                      </div>
                    </div>
                  </th>
                );
              })}
              <th className="min-w-[110px] border-b border-l border-line px-3 py-3 text-left text-xs font-medium text-muted">Last PO</th>
              <th className="min-w-[120px] border-b border-l border-line bg-brand-soft/40 px-3 py-3 text-left text-xs font-medium text-brand">L1</th>
            </tr>
          </thead>
          <tbody>
            {categories.map((cat) => renderCategory(cat))}
          </tbody>
        </table>
      </Card>
      <p className="text-xs text-muted">
        Totals count only confirmed, converted or buyer-accepted values. An open price outlier is held out until the buyer accepts or edits it. Inferred, assumed, low-confidence and conflicting values are shown but held out until accepted. Click any cell for its source.
      </p>
      <CellDrawer rfqCode={rfqCode} cell={cell} onClose={() => setCell(null)} />
    </div>
  );

  function renderCategory(cat: string) {
    const ls = lines.filter((l) => l.category === cat);
    return (
      <Fragment key={cat}>
        <tr>
          <td colSpan={shown.length + 3} className="border-b border-line bg-page px-4 py-2 text-xs font-semibold text-muted">
            {cat} · {ls.length} line{ls.length === 1 ? "" : "s"}
          </td>
        </tr>
        {ls.map((l) => {
          const best = l1.get(l.id);
          return (
            <tr key={l.id} id={`line-${l.line_no}`} className="scroll-mt-24 align-top hover:bg-page/60 target:bg-brand-soft/60">
              <td className="sticky left-0 z-10 border-b border-line bg-white px-4 py-2.5">
                <div className="flex items-start gap-2.5">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {l.image_path && <img src={l.image_path} alt="" className="h-8 w-8 min-w-8 rounded-[8px] bg-brand-soft p-1" />}
                  <div className="min-w-0">
                    <div className="text-xs text-muted">{l.line_no}. {l.code}</div>
                    <div className="truncate font-medium" title={l.description}>{l.manufacturer ?? "Generic"} {l.mpn ?? ""}</div>
                    <div className="truncate text-[11px] text-muted" title={l.description}>{l.description}</div>
                    <div className="text-[11px] text-muted">{l.annual_qty.toLocaleString("en-IN")} {l.uom} / yr</div>
                  </div>
                </div>
              </td>
              {shown.map((v) => {
                const qs = (byKey.get(`${v.id}|${l.id}`) ?? []).filter((q) => o.includeAlternates || !q.is_alternate || !(byKey.get(`${v.id}|${l.id}`) ?? []).some((x) => !x.is_alternate));
                return (
                  <td key={v.id} className="border-b border-l border-line px-2 py-1.5">
                    {qs.length === 0 && <span className="px-1 text-xs text-muted">n/a</span>}
                    {qs.map((q) => {
                      const p = priceOf(q, basis);
                      const isL1 = best?.vendor_id === v.id && best.is_alternate === q.is_alternate && p != null && p === best.price;
                      return (
                        <button
                          key={String(q.is_alternate)}
                          onClick={() => setCell({ vendorId: v.id, lineId: l.id, isAlt: q.is_alternate })}
                          className={cn("block w-full rounded-input px-1.5 py-1 text-left hover:bg-brand-soft/50", isL1 && "ring-1 ring-success", q.is_alternate && !o.includeAlternates && "opacity-60")}
                        >
                          <div className={cn("num font-medium", p == null && "text-muted", q.outlier && "text-danger")}>{p == null ? "n/a" : fmtPrice(p)}</div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-1">
                            <StatusPill status={q.outlier ? "outlier" : q.status} />
                            {q.is_alternate && <StatusPill status="alternate" />}
                            {q.open.red + q.open.amber > 0 && (
                              <span className={cn("text-[10px] font-medium", q.open.red ? "text-danger" : "text-warning")}>
                                {q.open.red + q.open.amber} open
                              </span>
                            )}
                          </div>
                          {q.is_alternate && q.offered_brand && <div className="text-[10px] text-alt">{q.offered_brand}</div>}
                        </button>
                      );
                    })}
                  </td>
                );
              })}
              <td className="border-b border-l border-line px-3 py-2.5 text-xs">
                {l.last_po ? (
                  <>
                    <div className="num font-medium">{fmtPrice(l.last_po.price)}</div>
                    <div className="text-muted" title={l.last_po.vendor}>{l.last_po.date}</div>
                  </>
                ) : (
                  <span className="text-muted">n/a</span>
                )}
              </td>
              <td className="border-b border-l border-line bg-brand-soft/20 px-3 py-2.5 text-xs">
                {best?.price != null ? (
                  <>
                    <div className="num font-semibold text-brand">{fmtPrice(best.price)}</div>
                    <div className="text-muted">
                      {best.ties.map((t) => vName.get(t)).join(", ")}
                      {best.is_alternate ? " (alt)" : ""}
                    </div>
                  </>
                ) : (
                  <span className="text-muted">No countable price</span>
                )}
              </td>
            </tr>
          );
        })}
      </Fragment>
    );
  }
}
