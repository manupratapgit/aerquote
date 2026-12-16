import Link from "next/link";
import { notFound } from "next/navigation";
import { Mail, TriangleAlert } from "lucide-react";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty";
import { ExceptionActions, STATUS_LABEL } from "@/components/exceptions/exception-actions";
import { getRfxByCode } from "@/lib/server/inbox";
import { loadExceptions } from "@/lib/server/compare";
import { db } from "@/lib/server/db";
import { LABEL } from "@/lib/exceptions/rules";
import { loadExceptionSources } from "@/lib/server/exception-sources";
import { ExceptionSourceList } from "@/components/exceptions/exception-source";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

const SEV_ORDER = ["red", "amber", "info"] as const;
const SEV = {
  red: { label: "To fix", count: "to fix", cls: "bg-danger-soft text-danger" },
  amber: { label: "Follow-up", count: "follow-ups", cls: "bg-warning-soft text-warning" },
  info: { label: "Info", count: "info", cls: "bg-info-soft text-info" },
} as const;

export default async function ExceptionsPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ show?: string; vendor?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const rfx = await getRfxByCode(id);
  if (!rfx) notFound();
  const [all, vendorsR, linesR] = await Promise.all([
    loadExceptions(rfx.id),
    db().from("vendors").select("id, short_code, name").order("short_code"),
    db().from("rfx_lines").select("id, line_no, items(buyer_item_code)").eq("rfx_id", rfx.id),
  ]);
  if (!all.length)
    return <EmptyState icon={<TriangleAlert className="h-5 w-5" />} title="No exceptions" body="Exceptions appear once vendor replies are read and normalized." />;
  const lineCode = new Map((linesR.data ?? []).map((l) => [l.id, { code: (l.items as unknown as { buyer_item_code: string }).buyer_item_code, no: l.line_no }]));
  const showAll = sp.show === "all";
  const rows = all.filter((e) => (showAll || e.status === "open") && (!sp.vendor || e.vendor_id === sp.vendor));
  const open = all.filter((e) => e.status === "open");
  const sources = await loadExceptionSources(rfx.id, rows);
  const vendors = (vendorsR.data ?? []).filter((v) => all.some((e) => e.vendor_id === v.id));
  const q = (o: Record<string, string | undefined>) => {
    const u = new URLSearchParams();
    const next = { show: sp.show, vendor: sp.vendor, ...o };
    for (const [k, v] of Object.entries(next)) if (v) u.set(k, v);
    const s = u.toString();
    return `/rfq/${id}/exceptions${s ? `?${s}` : ""}`;
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="mr-2 text-[15px] font-semibold">
          {open.length} open · {open.filter((e) => e.severity === "red").length} to fix · {open.filter((e) => e.severity === "amber").length} follow-ups ·{" "}
          {open.filter((e) => e.severity === "info").length} info
        </div>
        <Link href={q({ show: undefined })} className={cn("rounded-full px-3 py-1 text-xs", !showAll ? "bg-brand-soft font-medium text-brand" : "text-muted")}>Open</Link>
        <Link href={q({ show: "all" })} className={cn("rounded-full px-3 py-1 text-xs", showAll ? "bg-brand-soft font-medium text-brand" : "text-muted")}>All, with decisions</Link>
        <span className="mx-1 h-4 w-px bg-line" />
        <Link href={q({ vendor: undefined })} className={cn("rounded-full px-3 py-1 text-xs", !sp.vendor ? "bg-brand-soft font-medium text-brand" : "text-muted")}>All vendors</Link>
        {vendors.map((v) => (
          <Link key={v.id} href={q({ vendor: v.id })} className={cn("rounded-full px-3 py-1 text-xs", sp.vendor === v.id ? "bg-brand-soft font-medium text-brand" : "text-muted")} title={v.name}>
            {v.short_code} {v.name.split(" ")[0]}
          </Link>
        ))}
        <Link href={`/rfq/${id}/exceptions/clarify`} className="ml-auto inline-flex items-center gap-1.5 rounded-input border border-line bg-white px-3 py-1.5 text-sm font-medium text-brand hover:bg-brand-soft">
          <Mail className="h-4 w-4" /> Clarification emails
        </Link>
      </div>

      {vendors
        .filter((v) => rows.some((e) => e.vendor_id === v.id))
        .map((v) => {
          const mine = rows.filter((e) => e.vendor_id === v.id);
          return (
            <Card key={v.id} className="overflow-hidden">
              <div className="flex flex-wrap items-center gap-3 border-b border-line px-5 py-3">
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-brand-soft text-xs font-semibold text-brand">{v.short_code}</span>
                <div className="flex-1 font-semibold">{v.name}</div>
                {SEV_ORDER.map((s) => {
                  const n = mine.filter((e) => e.severity === s).length;
                  return n ? <span key={s} className={cn("rounded-full px-2 py-0.5 text-xs font-medium", SEV[s].cls)}>{n} {SEV[s].count}</span> : null;
                })}
              </div>
              {SEV_ORDER.map((s) => {
                const list = mine
                  .filter((e) => e.severity === s)
                  .sort((a, b) => (lineCode.get(a.rfx_line_id ?? "")?.no ?? 0) - (lineCode.get(b.rfx_line_id ?? "")?.no ?? 0) || a.type.localeCompare(b.type));
                if (!list.length) return null;
                return (
                  <div key={s}>
                    <div className="bg-page px-5 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted">{SEV[s].label}</div>
                    <ul className="divide-y divide-line">
                      {list.map((e) => (
                        <li key={e.id} className="grid gap-2 px-5 py-3 md:grid-cols-[180px_1fr_auto] md:items-start">
                          <div>
                            <span className={cn("rounded-full px-2 py-0.5 text-[10px] font-semibold", SEV[e.severity].cls)}>{(LABEL[e.type] ?? e.type).toUpperCase()}</span>
                            <div className="mt-1 text-xs text-muted">{e.rfx_line_id ? `Line ${lineCode.get(e.rfx_line_id)?.no} · ${lineCode.get(e.rfx_line_id)?.code}` : "Whole quote"}</div>
                          </div>
                          <div className="min-w-0">
                            <p className="text-sm">{e.message}</p>
                            {e.suggested_action && <p className="mt-0.5 text-xs text-muted">Suggested: {e.suggested_action}</p>}
                            <ExceptionSourceList src={sources.get(e.id)} />
                            {e.status !== "open" && (
                              <p className="mt-0.5 text-xs text-brand">
                                {STATUS_LABEL[e.status]}
                                {typeof e.resolution?.unit_price_inr === "number" ? `: INR ${e.resolution.unit_price_inr}` : ""}
                                {e.resolution?.reason ? ` · "${String(e.resolution.reason)}"` : ""}
                              </p>
                            )}
                          </div>
                          <ExceptionActions rfqCode={id} id={e.id} type={e.type} status={e.status} lineLevel={!!e.rfx_line_id} />
                        </li>
                      ))}
                    </ul>
                  </div>
                );
              })}
            </Card>
          );
        })}
      {!rows.length && <p className="text-sm text-muted">Nothing to show for this filter.</p>}
    </div>
  );
}
