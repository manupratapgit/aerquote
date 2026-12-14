import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, PenLine } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Pill, StatusPill } from "@/components/ui/pill";
import { AssignLine, ConfirmAll, MappingButtons } from "@/components/inbox/mapping-actions";
import { getRfxByCode, loadVendorReview, type ReviewItem } from "@/lib/server/inbox";
import { cn } from "@/lib/utils";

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

const METHOD: Record<string, string> = { buyer_code: "buyer code", mpn: "part number", alias: "saved alias", fuzzy: "description", llm: "AI match", buyer: "buyer" };

const price = (i: ReviewItem) => (i.raw_price == null ? null : `${i.raw_currency ?? ""} ${i.raw_price.toLocaleString("en-IN", { minimumFractionDigits: Number.isInteger(i.raw_price) ? 0 : 2, maximumFractionDigits: 2 })}`.trim());

export default async function VendorReview({ params }: { params: Promise<{ id: string; vendor: string }> }) {
  const { id, vendor } = await params;
  const rfx = await getRfxByCode(id);
  if (!rfx) notFound();
  const data = await loadVendorReview(rfx.id, vendor);
  if (!data) notFound();
  const { items, terms, answers, lines } = data;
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
        {open.length > 0 ? <Pill tone="warning">{open.length} need your decision</Pill> : <Pill tone="success">Nothing to review</Pill>}
      </div>

      <Card className="overflow-x-auto">
        <table className="w-full min-w-[1000px] text-sm">
          <thead>
            <tr className="border-b border-line">
              {["What the vendor wrote", "Price as written", "Source", "Read", "Mapped to RFx line"].map((h) => (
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
                    </div>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3">
                    {price(i) ? <div className="num font-medium">{price(i)}</div> : <div className="text-muted">no price</div>}
                    <div className="text-xs text-muted">{[i.raw_uom && `per ${i.raw_uom}`, i.raw_gst_text && `GST ${i.raw_gst_text}`].filter(Boolean).join(" · ")}</div>
                    {i.printed_price_before_correction != null && (
                      <div className="mt-1 inline-flex items-center gap-1 text-xs text-alt">
                        <PenLine className="h-3 w-3" /> printed <s>{i.printed_price_before_correction}</s>, corrected by hand
                      </div>
                    )}
                    {i.condition && <div className="mt-1 max-w-[200px] whitespace-normal text-xs text-warning">{i.condition}</div>}
                  </td>
                  <td className="max-w-[240px] px-4 py-3 text-xs">
                    <div className="font-medium text-ink">
                      {i.file_name} · {where(i.source)}
                    </div>
                    <div className="mt-0.5 line-clamp-2 italic text-muted">&ldquo;{i.source.quote}&rdquo;</div>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3">
                    {i.confidence < 0.8 ? <StatusPill status="low_confidence" /> : <span className="text-xs text-success">{Math.round(i.confidence * 100)}%</span>}
                    {i.reason && <div className="mt-1 max-w-[180px] whitespace-normal text-xs text-muted">{i.reason}</div>}
                  </td>
                  <td className="px-4 py-3">
                    <div className="space-y-1.5">
                      {live.slice(0, 6).map((m) => (
                        <div key={m.id} className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="font-medium text-ink">
                            {m.line_no}. {m.label}
                          </span>
                          <span className="text-muted">
                            {METHOD[m.method] ?? m.method} {m.method !== "buyer" && `${Math.round(m.score * 100)}%`}
                          </span>
                          {m.approved_alternate && <Pill tone="success" className="px-2 py-0 text-[10px]">APPROVED ALT</Pill>}
                          {m.status === "confirmed" && <Pill tone="success" className="px-2 py-0 text-[10px]">CONFIRMED</Pill>}
                          {m.status === "needs_review" && <MappingButtons rfq={id} vendor={vendor} mappingId={m.id} />}
                        </div>
                      ))}
                      {live.length > 6 && <div className="text-xs text-muted">and {live.length - 6} more lines</div>}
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
          {terms.length === 0 && <p className="text-sm text-muted">None stated.</p>}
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
          <div className="mb-2 text-[15px] font-semibold">Questionnaire answers</div>
          {answers.length === 0 && <p className="text-sm text-muted">No answers in any file from this vendor.</p>}
          {answers.map((a) => (
            <div key={a.q.q_no} className="flex gap-3 border-b border-line py-2 text-sm last:border-0">
              <span className="w-8 shrink-0 text-muted">Q{a.q.q_no}</span>
              <div className="min-w-0 flex-1">
                <div className={cn(a.status === "unanswered" ? "text-muted" : "text-ink")}>{a.status === "unanswered" ? "Not answered" : a.answer_text}</div>
                {a.evidence_file && <div className="text-xs text-muted">Evidence: {a.evidence_file}</div>}
              </div>
              {a.status === "conflicting" && <StatusPill status="conflicting" />}
              {a.status === "partial" && <Pill tone="warning" className="px-2 py-0 text-[10px]">PARTIAL</Pill>}
            </div>
          ))}
        </Card>
      </div>
    </div>
  );
}
