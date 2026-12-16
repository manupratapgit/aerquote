"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, CheckCircle2, Download, IndianRupee, ListChecks, Loader2, Pencil, PiggyBank, ShieldCheck, Undo2, Users, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, GradientCard, IconTile } from "@/components/ui/card";
import { KpiCard } from "@/components/ui/kpi";
import { formatINR, formatINRCompact, formatDateTimeIST } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { AwardContext } from "@/lib/award/load";
import { vendorLabel, withVendorNames } from "@/lib/vendor-names";
import type { Override } from "@/lib/award/award";
import { approveAward, previewAward } from "@/app/(buyer)/rfq/[id]/award/actions";

const LEVEL = {
  red: { cls: "bg-danger-soft text-danger", dot: "bg-danger" },
  amber: { cls: "bg-warning-soft text-warning", dot: "bg-warning" },
  ok: { cls: "bg-success-soft text-success", dot: "bg-success" },
} as const;

type Approved = { id: string; code: string; at: string; remarks: string | null; scenario_id: string | null; total: number } | null;

export function AwardWorkspace({ rfqCode, scenarios, initial, initialOverrides, approved }: { rfqCode: string; scenarios: { id: string; name: string; by: string }[]; initial: AwardContext; initialOverrides: Override[]; approved: Approved }) {
  const names = Object.fromEntries(initial.vendors.map((v) => [v.short_code, v.name]));
  const named = (t: string) => withVendorNames(t, names);
  const router = useRouter();
  const [ctx, setCtx] = useState(initial);
  const [overrides, setOverrides] = useState<Override[]>(initialOverrides);
  const [editing, setEditing] = useState<number | null>(null);
  const [to, setTo] = useState("");
  const [reason, setReason] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [modal, setModal] = useState(false);
  const [pending, start] = useTransition();
  const a = ctx.award;

  const recalc = (next: Override[], scenarioId = ctx.scenario.id) =>
    start(async () => {
      setErr(null);
      const r = await previewAward(rfqCode, scenarioId, next);
      if (!r.ok) return setErr(r.error);
      setCtx(r.data);
      setOverrides(next);
      setEditing(null);
      setReason("");
    });

  const memoHref = `/api/export/award-memo?rfq=${rfqCode}&scenario=${ctx.scenario.id}&o=${encodeURIComponent(JSON.stringify(overrides))}`;
  const isApprovedView = approved && approved.scenario_id === ctx.scenario.id && JSON.stringify(overrides) === JSON.stringify(initialOverrides);

  return (
    <div className="space-y-4">
      {approved && (
        <div className="flex flex-wrap items-center gap-3 rounded-card border border-success/30 bg-success-soft px-4 py-3 text-sm">
          <CheckCircle2 className="h-5 w-5 text-success" />
          <div className="flex-1">
            <span className="font-semibold">{approved.code} approved</span> on {formatDateTimeIST(approved.at)} for {formatINRCompact(approved.total)}.
            {approved.remarks && <span className="text-muted"> Remarks: &quot;{approved.remarks}&quot;</span>}
          </div>
          <a href={`/api/export/award-memo?rfq=${rfqCode}&award=${approved.id}`} className="inline-flex items-center gap-1.5 rounded-input border border-success/40 bg-white px-3 py-1.5 font-medium text-success hover:bg-success-soft">
            <Download className="h-4 w-4" /> Approved memo (PDF)
          </a>
        </div>
      )}

      <Card className="flex flex-wrap items-center gap-3 p-4">
        <label className="text-sm font-medium">Scenario</label>
        <select
          value={ctx.scenario.id}
          onChange={(e) => {
            router.replace(`/rfq/${rfqCode}/award?s=${e.target.value}`, { scroll: false });
            recalc([], e.target.value);
          }}
          className="min-w-[320px] rounded-input border border-line bg-white px-3 py-2 text-sm"
        >
          {scenarios.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
        {pending && <Loader2 className="h-4 w-4 animate-spin text-muted" />}
        <div className="ml-auto flex gap-2">
          <a href={memoHref}><Button variant="outline"><Download className="h-4 w-4" /> Draft memo (PDF)</Button></a>
          <Button variant="success" disabled={pending || !a.rows.length || !!isApprovedView} onClick={() => setModal(true)}>
            <CheckCircle2 className="h-4 w-4" /> {isApprovedView ? "Approved" : "Approve award"}
          </Button>
        </div>
      </Card>
      {err && <p className="text-sm text-danger">{err}</p>}

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <KpiCard icon={<IndianRupee className="h-5 w-5" />} tone="brand" label="Award total" value={formatINRCompact(a.total)} trend={`${a.lines_covered} of ${a.lines_total} lines · ${a.basis === "landed" ? "landed" : "ex-GST"}`} />
        <KpiCard icon={<PiggyBank className="h-5 w-5" />} tone="success" label="Savings vs last PO" value={formatINRCompact(a.savings)} trend={a.savings_pct != null ? `${a.savings_pct}% on the same lines` : undefined} trendTone={a.savings >= 0 ? "success" : "danger"} />
        <KpiCard icon={<Users className="h-5 w-5" />} tone="info" label="Vendors awarded" value={a.by_vendor.length} trend={a.by_vendor[0] ? `Top: ${names[a.by_vendor[0].vendor] ?? a.by_vendor[0].vendor} at ${a.by_vendor[0].share_pct}%` : undefined} />
        <KpiCard icon={<ListChecks className="h-5 w-5" />} tone={overrides.length ? "warning" : "success"} label="Buyer overrides" value={overrides.length} trend={overrides.length ? "Each with a reason" : "Scenario as computed"} />
      </div>

      <div className="grid gap-4 xl:grid-cols-[1fr_380px]">
        <div className="min-w-0 space-y-4">
          <GradientCard title="Allocation by vendor" icon={<IconTile><Users className="h-5 w-5" /></IconTile>}>
            <table className="w-full text-sm">
              <thead><tr className="text-left text-[11px] uppercase tracking-wide text-muted"><th className="py-2">Vendor</th><th className="text-right">Lines</th><th className="text-right">Annual value</th><th className="text-right">Share</th></tr></thead>
              <tbody>
                {a.by_vendor.map((v) => (
                  <tr key={v.vendor} className="border-t border-line">
                    <td className="py-2.5"><span className="font-medium">{v.vendor}</span> {v.name}</td>
                    <td className="text-right tabular-nums">{v.lines}</td>
                    <td className="text-right tabular-nums">{formatINR(v.value)}</td>
                    <td className="text-right tabular-nums">{v.share_pct}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </GradientCard>

          <Card className="overflow-hidden">
            <div className="flex items-center justify-between border-b border-line px-5 py-3">
              <div className="font-semibold">Lines</div>
              <div className="text-xs text-muted">Change a line&apos;s vendor to override the scenario. A reason is required and goes into the memo and the audit log.</div>
            </div>
            <table className="w-full text-sm">
              <thead><tr className="text-left text-[11px] uppercase tracking-wide text-muted"><th className="px-5 py-2">Line</th><th>Vendor</th><th className="text-right">Unit price</th><th className="text-right">Annual value</th><th className="text-right">vs last PO</th><th className="w-40" /></tr></thead>
              <tbody>
                {[...a.rows.map((r) => ({ kind: "row" as const, line_no: r.line_no, r })), ...a.uncovered.map((u) => ({ kind: "none" as const, line_no: u.line_no, u }))]
                  .sort((x, y) => x.line_no - y.line_no)
                  .map((x) => {
                    const r = x.kind === "row" ? x.r : null;
                    const choices = ctx.choices[x.line_no] ?? [];
                    return (
                      <tr key={x.line_no} className={cn("border-t border-line align-top", r?.overridden && "bg-brand-soft/40")}>
                        <td className="px-5 py-2.5"><div className="font-medium">{x.line_no}</div><div className="text-[11px] text-muted">{r?.code ?? (x.kind === "none" ? x.u.code : "")}</div></td>
                        <td className="py-2.5">
                          {r ? <><span className="inline-block max-w-[220px] truncate align-bottom font-medium" title={names[r.vendor]}>{vendorLabel(r.vendor, names)}</span>{r.is_alternate && <span className="ml-1 rounded-full bg-brand-soft px-1.5 text-[10px] font-semibold text-brand">ALTERNATE</span>}</> : <span className="text-warning">No award</span>}
                          {r?.overridden && <div className="text-[11px] text-brand">Override from {r.overridden.from ? names[r.overridden.from] ?? r.overridden.from : "none"}: &quot;{r.overridden.reason}&quot;</div>}
                          {x.kind === "none" && <div className="max-w-[320px] text-[11px] text-muted">{named(x.u.reason)}</div>}
                        </td>
                        <td className="py-2.5 text-right tabular-nums">{r ? formatINR(r.unit_price, { decimals: true }) : ""}</td>
                        <td className="py-2.5 text-right tabular-nums">{r ? formatINR(r.annual_value) : ""}</td>
                        <td className={cn("py-2.5 text-right tabular-nums", r?.saving_vs_last_po != null && (r.saving_vs_last_po >= 0 ? "text-success" : "text-danger"))}>
                          {r?.saving_vs_last_po != null ? `${r.saving_vs_last_po >= 0 ? "-" : "+"}${formatINR(Math.abs(r.saving_vs_last_po))}` : ""}
                        </td>
                        <td className="px-3 py-2 text-right">
                          {editing === x.line_no ? (
                            <div className="space-y-1.5 text-left">
                              <select value={to} onChange={(e) => setTo(e.target.value)} className="w-full rounded-input border border-line px-2 py-1 text-xs">
                                <option value="">Vendor...</option>
                                {choices.filter((c) => c.vendor !== r?.vendor).map((c) => <option key={c.vendor + c.is_alternate} value={c.vendor}>{vendorLabel(c.vendor, names)} · {formatINR(c.unit_price, { decimals: true })}{c.is_alternate ? " (alt)" : ""}</option>)}
                              </select>
                              <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason (required)" className="w-full rounded-input border border-line px-2 py-1 text-xs" />
                              <div className="flex gap-1">
                                <Button size="sm" disabled={!to || !reason.trim() || pending} onClick={() => recalc([...overrides.filter((o) => o.line_no !== x.line_no), { line_no: x.line_no, to, reason: reason.trim() }])}>Apply</Button>
                                <Button size="sm" variant="ghost" onClick={() => setEditing(null)}><X className="h-3.5 w-3.5" /></Button>
                              </div>
                            </div>
                          ) : r?.overridden ? (
                            <Button size="sm" variant="ghost" disabled={pending} onClick={() => recalc(overrides.filter((o) => o.line_no !== x.line_no))}><Undo2 className="h-3.5 w-3.5" /> Undo</Button>
                          ) : choices.filter((c) => c.vendor !== r?.vendor).length ? (
                            <Button size="sm" variant="ghost" onClick={() => { setEditing(x.line_no); setTo(""); setReason(""); }}><Pencil className="h-3.5 w-3.5" /> Change</Button>
                          ) : <span className="text-[11px] text-muted">No other price</span>}
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </Card>
        </div>

        <div className="space-y-4">
          <GradientCard title="Risks" icon={<IconTile tone="warning"><AlertTriangle className="h-5 w-5" /></IconTile>}>
            <ul className="space-y-3">
              {a.risks.map((r) => (
                <li key={r.key} className="flex gap-2.5">
                  <span className={cn("mt-1.5 h-2 w-2 shrink-0 rounded-full", LEVEL[r.level].dot)} />
                  <div>
                    <div className="text-sm font-medium">{r.label}</div>
                    <div className="text-xs text-muted">{named(r.detail)}</div>
                  </div>
                </li>
              ))}
            </ul>
          </GradientCard>
          <Card className="p-4 text-xs text-muted">
            <div className="mb-1 flex items-center gap-1.5 font-semibold text-ink"><ShieldCheck className="h-4 w-4 text-success" /> How this was calculated</div>
            <ul className="list-disc space-y-0.5 pl-4">
              {ctx.scenario.method.map((m, i) => <li key={i}>{named(m)}</li>)}
              <li>USD at {ctx.fx.rate} INR/USD as of {ctx.fx.date}. Savings compare with the last PO price on the same lines at RFx quantities.</li>
            </ul>
          </Card>
        </div>
      </div>

      {modal && <ApproveModal rfqCode={rfqCode} ctx={ctx} overrides={overrides} onClose={() => setModal(false)} onDone={() => { setModal(false); router.refresh(); }} />}
    </div>
  );
}

function ApproveModal({ rfqCode, ctx, overrides, onClose, onDone }: { rfqCode: string; ctx: AwardContext; overrides: Override[]; onClose: () => void; onDone: () => void }) {
  const [remarks, setRemarks] = useState("");
  const [notify, setNotify] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const a = ctx.award;
  const n = a.by_vendor.length;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4" role="dialog" aria-modal="true" aria-label="Approve award">
      <div className="w-full max-w-3xl rounded-card bg-white p-6 shadow-sm">
        <div className="mb-5 flex items-start gap-3">
          <IconTile tone="success"><CheckCircle2 className="h-5 w-5" /></IconTile>
          <div>
            <div className="text-lg font-semibold">Approve award?</div>
            <div className="text-sm text-muted">This will finalize the award and start the next steps.</div>
          </div>
        </div>
        <div className="grid gap-5 md:grid-cols-2">
          <div className="space-y-3">
            <div className="rounded-card border border-line p-4">
              <div className="flex items-center justify-between">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-muted">RFQ</div>
                <span className="inline-flex items-center gap-1 rounded-full border border-success/40 px-2 py-0.5 text-[11px] font-medium text-success"><CheckCircle2 className="h-3 w-3" /> Approving</span>
              </div>
              <div className="font-mono text-sm font-semibold">{rfqCode}</div>
              <div className="text-sm text-muted">{ctx.rfx.title}</div>
              <div className="my-3 h-px bg-line" />
              <div className="text-[11px] font-semibold uppercase tracking-wide text-muted">Award amount</div>
              <div className="text-xl font-bold">{formatINR(a.total)}</div>
              <div className="text-xs text-muted">{a.lines_covered} of {a.lines_total} lines · {n} vendor{n === 1 ? "" : "s"} · saves {formatINRCompact(a.savings)} vs last PO{overrides.length ? ` · ${overrides.length} override${overrides.length === 1 ? "" : "s"}` : ""}</div>
            </div>
            <div className="rounded-card border border-success/30 bg-success-soft p-4">
              <div className="mb-1.5 flex items-center gap-1.5 text-sm font-semibold text-success"><CheckCircle2 className="h-4 w-4" /> What will happen:</div>
              <ul className="list-disc space-y-1 pl-5 text-sm text-ink">
                <li>RFQ status changes to &quot;Awarded&quot;</li>
                <li>The award and its memo are frozen as approved</li>
                {notify && <li>Award letters logged for {n} vendor{n === 1 ? "" : "s"} (stub, nothing is sent)</li>}
                <li>Exceptions still open or asked of vendors are closed as accepted, with the reason &quot;Closed at award&quot;</li>
                <li>Decision and remarks written to the audit log</li>
                <li>PO creation is out of scope for this prototype</li>
              </ul>
            </div>
            <label className="flex items-start gap-3 rounded-card border border-success/30 bg-success-soft p-4 text-sm">
              <input type="checkbox" checked={notify} onChange={(e) => setNotify(e.target.checked)} className="mt-0.5 h-4 w-4 accent-[#5B3DF5]" />
              <span><span className="font-medium">Notify awarded vendors</span><br /><span className="text-xs text-muted">{n} vendor{n === 1 ? "" : "s"} will get an award letter (logged only)</span></span>
            </label>
          </div>
          <div className="flex flex-col">
            <label className="mb-1.5 text-sm font-medium">Remarks</label>
            <textarea value={remarks} onChange={(e) => setRemarks(e.target.value)} placeholder="Add any remarks or comments..." className="min-h-[180px] flex-1 rounded-input border border-line p-3 text-sm" />
          </div>
        </div>
        {err && <p className="mt-3 text-sm text-danger">{err}</p>}
        <div className="mt-6 flex justify-end gap-2">
          <Button variant="outline" onClick={onClose} disabled={pending}>Cancel</Button>
          <Button
            variant="success"
            disabled={pending}
            onClick={() =>
              start(async () => {
                const r = await approveAward(rfqCode, ctx.scenario.id, overrides, remarks, notify);
                if (!r.ok) return setErr(r.error);
                onDone();
              })
            }
          >
            {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />} Confirm approval
          </Button>
        </div>
      </div>
    </div>
  );
}
