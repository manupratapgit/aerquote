"use client";

import { formatDateTimeIST } from "@/lib/format";
import { useCallback, useEffect, useState } from "react";
import { X, Loader2, FileSpreadsheet, FileText, Mail, FileImage, Calculator, History, TriangleAlert } from "lucide-react";
import { StatusPill } from "@/components/ui/pill";
import { ExceptionActions } from "@/components/exceptions/exception-actions";
import { getCellDetail } from "@/app/(buyer)/rfq/[id]/exceptions/actions";
import type { CellDetail } from "@/lib/server/compare";
import type { SourceView } from "@/lib/server/source";
import { cn } from "@/lib/utils";

export const fmtPrice = (n: number | null | undefined) =>
  n == null ? "n/a" : `INR ${n.toLocaleString("en-IN", { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 })}`;

const SEV = { red: "bg-danger-soft text-danger", amber: "bg-warning-soft text-warning", info: "bg-info-soft text-info" } as const;

function Highlight({ text, quote }: { text: string; quote: string | null }) {
  if (!quote) return <>{text}</>;
  const i = text.indexOf(quote);
  if (i < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, i)}
      <mark className="rounded bg-warning-soft px-0.5 text-ink">{quote}</mark>
      {text.slice(i + quote.length)}
    </>
  );
}

function Source({ v }: { v: SourceView }) {
  const head = (icon: React.ReactNode, where: string) => (
    <div className="mb-2 flex items-center gap-1.5 text-xs text-muted">
      {icon} <span className="font-medium text-ink">{v.file}</span> · {where}
    </div>
  );
  switch (v.kind) {
    case "xlsx":
      return (
        <div>
          {head(<FileSpreadsheet className="h-3.5 w-3.5 text-success" />, `sheet "${v.sheet}", cell ${v.cell}`)}
          <div className="overflow-x-auto rounded-input border border-line">
            <table className="text-xs">
              {v.header.some(Boolean) && (
                <thead className="bg-page text-muted">
                  <tr>{v.header.map((h, i) => <th key={i} className="whitespace-nowrap px-2 py-1 text-left font-medium">{h}</th>)}</tr>
                </thead>
              )}
              <tbody>
                <tr>
                  {v.row.map((c) => (
                    <td key={c.addr} className={cn("whitespace-nowrap px-2 py-1", c.hit && "bg-warning-soft font-semibold ring-1 ring-warning")} title={c.addr}>
                      {c.value}
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      );
    case "docx":
      return (
        <div>
          {head(<FileText className="h-3.5 w-3.5 text-info" />, "Word paragraphs")}
          <div className="space-y-1.5 text-sm">
            {v.paragraphs.map((p) => (
              <p key={p.index} className={cn("rounded-input px-2 py-1", p.hit ? "bg-page" : "text-muted")}>
                <span className="mr-1 text-[10px] text-muted">P{p.index}</span>
                {p.hit ? <Highlight text={p.text} quote={v.quote} /> : p.text}
              </p>
            ))}
          </div>
        </div>
      );
    case "email":
      return (
        <div>
          {head(<Mail className="h-3.5 w-3.5" />, "email text")}
          <pre className="whitespace-pre-wrap rounded-input bg-page p-2 font-sans text-sm">
            {v.lines.map((l) => (
              <div key={l.n} className={l.hit ? "" : "text-muted"}>
                <span className="mr-2 text-[10px] text-muted">L{l.n}</span>
                {l.hit ? <Highlight text={l.text} quote={v.quote} /> : l.text}
              </div>
            ))}
          </pre>
        </div>
      );
    case "image":
      return (
        <div>
          {head(<FileImage className="h-3.5 w-3.5 text-alt" />, v.region ?? "image")}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {v.url && <img src={v.url} alt="Vendor rate card" className="max-h-72 w-full rounded-input border border-line object-contain" />}
          <div className="mt-2 text-sm">
            Read as: <mark className="rounded bg-warning-soft px-1">{v.quote ?? "unreadable"}</mark>
          </div>
        </div>
      );
    case "pdf":
      return (
        <div>
          {head(<FileText className="h-3.5 w-3.5 text-danger" />, `page ${v.page ?? "?"}`)}
          <div className="mb-2 text-sm">
            Quoted text: <mark className="rounded bg-warning-soft px-1">{v.quote}</mark>
          </div>
          {v.url && <iframe src={`${v.url}#page=${v.page ?? 1}`} title="Vendor PDF" className="h-80 w-full rounded-input border border-line" />}
        </div>
      );
    default:
      return (
        <div className="text-sm">
          {head(<FileText className="h-3.5 w-3.5" />, "source")}
          <mark className="rounded bg-warning-soft px-1">{v.quote}</mark>
        </div>
      );
  }
}

export function CellDrawer({
  rfqCode, cell, onClose,
}: {
  rfqCode: string;
  cell: { vendorId: string; lineId: string; isAlt: boolean } | null;
  onClose: () => void;
}) {
  const [d, setD] = useState<CellDetail | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    if (!cell) return;
    setLoading(true);
    setD(await getCellDetail(rfqCode, cell.vendorId, cell.lineId, cell.isAlt));
    setLoading(false);
  }, [rfqCode, cell]);

  useEffect(() => {
    setD(null);
    load();
  }, [load]);

  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);

  if (!cell) return null;
  const q = d?.quote;
  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-ink/20" onClick={onClose}>
      <aside className="h-full w-full max-w-[560px] overflow-y-auto bg-white shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="sticky top-0 z-10 flex items-start gap-3 border-b border-line bg-white px-5 py-4">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {d?.line.image_path && <img src={d.line.image_path} alt="" className="h-10 w-10 rounded-[8px] bg-brand-soft p-1.5" />}
          <div className="min-w-0 flex-1">
            <div className="text-xs text-muted">
              {d ? `${d.vendor.short_code} ${d.vendor.name}` : "Loading"} {cell.isAlt && <span className="ml-1 rounded-full bg-alt-soft px-2 py-0.5 text-[10px] font-semibold text-alt">ALTERNATE</span>}
            </div>
            <div className="font-semibold">{d ? `${d.line.code} · ${d.line.manufacturer ?? "Generic"} ${d.line.mpn ?? ""}` : ""}</div>
            <div className="truncate text-xs text-muted">{d?.line.description}</div>
            {d?.line.image_source === "generic" && <div className="text-[10px] text-muted">Generic category icon</div>}
          </div>
          <button onClick={onClose} className="rounded-input p-1 text-muted hover:bg-page" aria-label="Close">
            <X className="h-5 w-5" />
          </button>
        </div>

        {loading && !d && (
          <div className="flex items-center gap-2 p-5 text-sm text-muted">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading source
          </div>
        )}

        {d && (
          <div className="space-y-5 p-5">
            <section className="flex flex-wrap items-end gap-x-6 gap-y-2">
              <div>
                <div className="text-xs text-muted">Unit price ex-GST, per {d.line.uom}</div>
                <div className="num text-2xl font-semibold">{fmtPrice(q?.unit_price_inr_ex_gst)}</div>
              </div>
              <div>
                <div className="text-xs text-muted">Landed (estimate)</div>
                <div className="num text-lg">{fmtPrice(q?.landed_unit_price_inr)}</div>
              </div>
              <div>
                <div className="text-xs text-muted">Annual ({d.line.annual_qty.toLocaleString("en-IN")} {d.line.uom})</div>
                <div className="num text-lg">{fmtPrice(q?.line_total_inr)}</div>
              </div>
              {q && <StatusPill status={q.status} />}
            </section>
            {q && !["confirmed", "converted", "accepted_by_buyer"].includes(q.status) && (
              <p className="rounded-input bg-warning-soft px-3 py-2 text-xs text-warning">
                Not in totals: only confirmed, converted or buyer-accepted values count.
              </p>
            )}

            <section>
              <h3 className="mb-2 flex items-center gap-1.5 text-sm font-semibold">
                <Calculator className="h-4 w-4 text-brand" /> How this number was computed
              </h3>
              {q?.steps.length ? (
                <ol className="list-decimal space-y-1 pl-5 text-sm">{q.steps.map((s, i) => <li key={i}>{s}</li>)}</ol>
              ) : (
                <p className="text-sm text-muted">No price to convert.</p>
              )}
              {q?.notes.map((n, i) => <p key={i} className="mt-1 text-xs text-muted">{n}</p>)}
              {q?.landed_steps.length ? (
                <ul className="mt-2 space-y-0.5 text-xs text-muted">{q.landed_steps.map((s, i) => <li key={i}>Landed: {s}</li>)}</ul>
              ) : null}
              {q && (
                <p className="mt-2 text-xs text-muted">
                  Read confidence {q.confidence ?? "n/a"}{q.lead_time_days != null ? ` · lead time ${q.lead_time_days} days` : ""}{q.offered_brand ? ` · offered make ${q.offered_brand}` : ""}
                </p>
              )}
            </section>

            <section>
              <h3 className="mb-2 text-sm font-semibold">Source in the vendor&apos;s file</h3>
              {d.sources.length === 0 && <p className="text-sm text-muted">The vendor did not quote this line.</p>}
              <div className="space-y-4">
                {d.sources.map((s, i) => (
                  <div key={i}>
                    <Source v={s.view} />
                    {s.reason && <p className="mt-1 text-xs text-muted">Extractor note: {s.reason}</p>}
                  </div>
                ))}
              </div>
            </section>

            <section>
              <h3 className="mb-2 flex items-center gap-1.5 text-sm font-semibold">
                <TriangleAlert className="h-4 w-4 text-warning" /> Exceptions
              </h3>
              {d.exceptions.length === 0 && <p className="text-sm text-muted">None for this cell.</p>}
              <div className="space-y-3">
                {d.exceptions.map((e) => (
                  <div key={e.id} className="rounded-input border border-line p-3">
                    <div className="mb-1 flex items-center gap-2">
                      <span className={cn("rounded-full px-2 py-0.5 text-[10px] font-semibold", SEV[e.severity])}>{e.label.toUpperCase()}</span>
                    </div>
                    <p className="text-sm">{e.message}</p>
                    {e.suggested_action && <p className="mt-0.5 text-xs text-muted">Suggested: {e.suggested_action}</p>}
                    <div className="mt-2">
                      <ExceptionActions rfqCode={rfqCode} id={e.id} type={e.type} status={e.status} lineLevel onDone={load} />
                    </div>
                  </div>
                ))}
              </div>
            </section>

            <section>
              <h3 className="mb-2 flex items-center gap-1.5 text-sm font-semibold">
                <History className="h-4 w-4 text-muted" /> Audit history
              </h3>
              {d.audit.length === 0 ? (
                <p className="text-sm text-muted">No buyer actions yet.</p>
              ) : (
                <ul className="space-y-1 text-xs">
                  {d.audit.map((a, i) => (
                    <li key={i}>
                      <span className="text-muted">{formatDateTimeIST(a.at)}</span> · {a.actor} · {a.action.replace(/_/g, " ")}
                      {a.reason ? ` · "${a.reason}"` : ""}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        )}
      </aside>
    </div>
  );
}
