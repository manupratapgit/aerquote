import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, PenLine, Paperclip } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Pill, StatusPill } from "@/components/ui/pill";
import { AssignLine, ConfirmAll, ConfirmExact, MappingButtons } from "@/components/inbox/mapping-actions";
import { SourceButton } from "@/components/inbox/source-view";
import { compareFields, exactMatchIds, fileGst, groupItems, HARD_TO_READ, matchReason, primaryMapping, quoteDiffers } from "@/lib/inbox/review";
import { getRfxByCode, loadVendorReview, type ReviewItem } from "@/lib/server/inbox";
import { cn } from "@/lib/utils";
import { unitHint } from "@/lib/sell/questionnaire";

export const dynamic = "force-dynamic";

function where(s: ReviewItem["source"]) {
  switch (s.kind) {
    case "xlsx":
      return `${s.sheet ?? "sheet"}${s.cell ? ` ${s.cell}` : ""}`;
    case "pdf":
      return `page ${s.page ?? "?"}`;
    case "docx":
      return `paragraph ${s.paragraph_index ?? "?"}`;
    case "email":
      return `line ${s.line_index ?? "?"}`;
    default:
      return s.region_hint ?? "photo";
  }
}

const price = (i: ReviewItem) => (i.raw_price == null ? null : `${i.raw_currency ?? ""} ${i.raw_price.toLocaleString("en-IN", { minimumFractionDigits: Number.isInteger(i.raw_price) ? 0 : 2, maximumFractionDigits: 2 })}`.trim());

export default async function VendorReview({ params }: { params: Promise<{ id: string; vendor: string }> }) {
  const { id, vendor } = await params;
  const rfx = await getRfxByCode(id);
  if (!rfx) notFound();
  const data = await loadVendorReview(rfx.id, vendor);
  if (!data) notFound();
  const { items, terms, answers, lines, quotes } = data;
  const lineById = new Map(lines.map((l) => [l.id, l]));
  // counts for the header, and the rows "Confirm all exact matches" may touch (never one that needs review)
  const groups = groupItems(items, lines, quotes);
  const exact = exactMatchIds(groups).length;
  // GST written the same way on every line of a file is said once, in the terms card
  const gstOnce = new Map([...new Set(items.map((i) => i.vendor_file_id))].map((f) => [f, fileGst(items, f)] as const).filter(([, t]) => !!t));
  const open = items.filter((i) => i.mappings.some((m) => m.status === "needs_review") || i.mappings.every((m) => m.status === "rejected"));
  const sorted = [...open, ...items.filter((i) => !open.includes(i))];

  return (
    <div className="space-y-4">
      <Link href={`/rfq/${id}/inbox`} className="inline-flex items-center gap-1 text-sm text-muted hover:text-ink">
        <ArrowLeft className="h-4 w-4" /> Quote Inbox
      </Link>
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold">
            {data.vendor.short_code} · {data.vendor.name}
          </h2>
          <p className="text-sm text-muted">
            {items.length} entries read, as written. Prices are not converted here; units, packs, currency and tax are normalized in Compare.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-sm">
            <span className={cn("font-semibold", open.length - groups.notOnRfx.length ? "text-warning" : "text-success")}>{open.length - groups.notOnRfx.length} to review</span>
            <span className="text-muted"> · {items.length - open.length} matched · {groups.notOnRfx.length} not on RFx</span>
          </span>
          <ConfirmExact rfq={id} vendor={vendor} count={exact} />
        </div>
      </div>

      <Card className="overflow-x-auto">
        <table className="w-full min-w-[1000px] text-sm">
          <thead>
            <tr className="border-b border-line">
              {["What the vendor wrote", "Price as written", "Source", "Mapped to RFx line"].map((h) => (
                <th key={h} className="th px-4 py-3 text-left">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sorted.map((i) => {
              const needs = open.includes(i);
              const live = i.mappings.filter((m) => m.status !== "rejected");
              const p = primaryMapping(i);
              const pl = p && i.scope !== "group" && i.bundle_components.length <= 1 ? lineById.get(p.rfx_line_id) : undefined;
              // unit or make that differs from the RFx line, and what follows from it
              const diffs = pl ? compareFields(i, pl, p, quotes).filter((f) => f.field !== "Part no." && f.state === "differs") : [];
              return (
                <tr key={i.id} className={cn("border-b border-line align-top last:border-0", needs && "bg-warning-soft/40")}>
                  <td className="max-w-[340px] px-4 py-3">
                    <div className="font-medium text-ink">{i.scope === "group" ? `"${i.raw_description}"` : i.raw_description}</div>
                    <div className="mt-1 flex flex-wrap gap-1.5 text-xs text-muted">
                      {i.raw_item_code && <span>Code {i.raw_item_code}</span>}
                      {i.raw_mpn && <span>Part {i.raw_mpn}</span>}
                      {i.offered_brand && <span>Make {i.offered_brand}</span>}
                      {i.scope === "group" && <Pill tone="info" className="px-2 py-0 text-[10px]">GROUP STATEMENT</Pill>}
                      {i.bundle_components.length > 1 && <Pill tone="warning" className="px-2 py-0 text-[10px]">BUNDLE: {i.bundle_components.join(" + ")}</Pill>}
                      {i.is_alternate && <StatusPill status="alternate" />}
                      {i.against_reference && <span>instead of {i.against_reference}</span>}
                      {i.confidence < HARD_TO_READ && <Pill tone="warning" className="px-2 py-0 text-[10px]">HARD TO READ</Pill>}
                    </div>
                    {i.reason && i.confidence < HARD_TO_READ && <div className="mt-1 text-xs text-muted">{i.reason}</div>}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3">
                    {price(i) ? <div className="num font-medium">{price(i)}</div> : <div className="text-muted">no price</div>}
                    <div className="text-xs text-muted">{[i.raw_uom && `per ${i.raw_uom}`, i.raw_gst_text && gstOnce.get(i.vendor_file_id) !== i.raw_gst_text && `GST ${i.raw_gst_text}`].filter(Boolean).join(" · ")}</div>
                    {i.printed_price_before_correction != null && (
                      <div className="mt-1 inline-flex items-center gap-1 text-xs text-alt">
                        <PenLine className="h-3 w-3" /> printed <s>{i.printed_price_before_correction}</s>, corrected by hand
                      </div>
                    )}
                    {i.condition && <div className="mt-1 max-w-[200px] whitespace-normal text-xs text-warning">{i.condition}</div>}
                  </td>
                  <td className="max-w-[240px] px-4 py-3 text-xs">
                    <div className="flex items-start gap-1">
                      <span className="font-medium text-ink">{i.file_name} · {where(i.source)}</span>
                      <SourceButton
                        className="-mt-0.5 shrink-0"
                        s={{ fileId: i.vendor_file_id, fileName: i.file_name, kind: i.source.kind, where: where(i.source), quote: i.source.quote ?? null, sheet: i.source.sheet ?? null, cell: i.source.cell ?? null, page: i.source.page ?? null, line: i.source.line_index ?? null, para: i.source.paragraph_index ?? null, region: i.source.region_hint ?? null }}
                      />
                    </div>
                    {quoteDiffers(i) && <div className="mt-0.5 line-clamp-2 italic text-muted">&ldquo;{i.source.quote}&rdquo;</div>}
                  </td>
                  <td className="px-4 py-3">
                    <div className="space-y-1.5">
                      {live.slice(0, 6).map((m) => (
                        <div key={m.id} className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="font-medium text-ink">
                            {m.line_no}. {m.label}
                          </span>
                          <span className="text-muted">{matchReason(m)}</span>
                          {m.approved_alternate && <Pill tone="success" className="px-2 py-0 text-[10px]">APPROVED ALT</Pill>}
                          {m.status === "confirmed" && <Pill tone="success" className="px-2 py-0 text-[10px]">CONFIRMED</Pill>}
                          {m.status === "needs_review" && <MappingButtons rfq={id} vendor={vendor} mappingId={m.id} />}
                        </div>
                      ))}
                      {live.length > 6 && <div className="text-xs text-muted">and {live.length - 6} more lines</div>}
                      {diffs.map((f) => (
                        <div key={f.field} className="text-xs text-warning">
                          {f.field}: {f.vendor ?? "not stated"}, RFx {f.rfx}{f.note ? `; ${f.note}` : ""}
                        </div>
                      ))}
                      {live.length === 0 && <div className="text-xs text-muted">Not mapped to any line</div>}
                      {live.some((m) => m.status === "needs_review" && m.reason) && <div className="text-xs text-muted">{live.find((m) => m.reason)?.reason}</div>}
                      <div className="flex flex-wrap items-center gap-2">
                        {live.filter((m) => m.status === "needs_review").length > 1 && (
                          <ConfirmAll rfq={id} vendor={vendor} itemId={i.id} count={live.filter((m) => m.status === "needs_review").length} />
                        )}
                        {(needs || live.length === 0) && <AssignLine rfq={id} vendor={vendor} itemId={i.id} lines={lines} />}
                      </div>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="p-5">
          <div className="mb-2 text-[15px] font-semibold">Commercial terms found ({terms.length})</div>
          {terms.length === 0 && !gstOnce.size && <p className="text-sm text-muted">None stated.</p>}
          {[...gstOnce].filter(([f]) => !terms.some((t) => t.term_type === "gst" && t.vendor_file_id === f)).map(([f, g]) => (
            <div key={f} className="border-b border-line py-2 text-sm last:border-0">
              <div className="flex items-center gap-2">
                <Pill tone="neutral" className="px-2 py-0 text-[10px] uppercase">gst</Pill>
                <span className="text-ink">{g}</span>
              </div>
              <div className="mt-0.5 text-xs text-muted">{items.find((i) => i.vendor_file_id === f)?.file_name} · on every line</div>
            </div>
          ))}
          {terms.map((t) => (
            <div key={t.id} className="border-b border-line py-2 text-sm last:border-0">
              <div className="flex items-center gap-2">
                <Pill tone="neutral" className="px-2 py-0 text-[10px] uppercase">{t.term_type.replace("_", " ")}</Pill>
                <span className="text-ink">{(t.value as { text: string }).text}</span>
              </div>
              <div className="mt-0.5 text-xs text-muted">
                {t.source?.file_name} · {where(t.source)}
                {t.condition && ` · ${t.condition}`}
              </div>
            </div>
          ))}
        </Card>
        <Card className="p-5">
          <div className="mb-2 flex items-baseline justify-between gap-2">
            <span className="text-[15px] font-semibold">Questionnaire answers</span>
            <Link href={`/rfq/${id}/questionnaire`} className="text-xs text-brand hover:underline">Gate results in Questionnaire</Link>
          </div>
          {answers.length === 0 && <p className="text-sm text-muted">No answers in any file from this vendor.</p>}
          {answers.map((a) => {
            const unanswered = a.status === "unanswered";
            // a bare number gets the question's unit: "7" for "Standard lead time (days)?" reads "7 days"
            const unit = a.q.type === "number" ? unitHint(a.q.text) : null;
            const bare = (a.answer_text ?? "").trim();
            const shown = unit && /^-?[\d,]+(\.\d+)?$/.test(bare) ? `${Number(bare.replace(/,/g, "")).toLocaleString("en-IN")}${unit === "%" ? "%" : ` ${unit}`}` : a.answer_text;
            return (
              <div key={a.q.q_no} className="flex gap-3 border-b border-line py-2.5 text-sm last:border-0">
                <span className="w-8 shrink-0 pt-px text-xs text-muted">Q{a.q.q_no}</span>
                <div className="min-w-0 flex-1">
                  <div className="text-xs text-muted">
                    {a.q.text}
                    {a.q.is_gate && <span className="ml-1.5 rounded-full bg-brand-soft px-1.5 py-px text-[10px] font-semibold text-brand">GATE</span>}
                  </div>
                  <div className={cn("mt-0.5 font-medium", unanswered ? "text-muted" : "text-ink")}>{unanswered ? "Not answered" : shown}</div>
                  {a.evidence_file && (
                    <div className="mt-0.5 flex items-start gap-1 text-xs text-muted">
                      <Paperclip className="mt-0.5 h-3 w-3 shrink-0" /> {a.evidence_file}
                    </div>
                  )}
                  {a.status === "partial" && (
                    <div className="mt-0.5 text-xs text-warning">
                      {a.q.type === "file" ? "Partial: a document is named but not attached" : "Partial: only part of the question is answered"}
                    </div>
                  )}
                </div>
                {a.status === "conflicting" && <StatusPill status="conflicting" />}
              </div>
            );
          })}
        </Card>
      </div>
    </div>
  );
}
