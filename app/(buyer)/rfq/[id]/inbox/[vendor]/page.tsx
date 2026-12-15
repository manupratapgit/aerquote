import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, FileText } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Pill, StatusPill } from "@/components/ui/pill";
import { FilePreview } from "@/components/ui/file-preview";
import { ReviewList } from "@/components/inbox/review-list";
import { getRfxByCode, loadVendorReview } from "@/lib/server/inbox";
import { db } from "@/lib/server/db";
import { reviewView } from "@/lib/inbox/view";
import { nextItemCode } from "@/lib/inbox/review";
import { formatDateTimeIST } from "@/lib/format";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

const TERM: Record<string, string> = { gst: "GST basis", validity: "Validity", freight: "Freight", payment: "Payment", discount: "Discount", escalation: "Escalation", moq: "Minimum order", lead_time: "Lead time", warranty: "Warranty", duty: "Duty" };
// what a buyer looks for first in a file header
const ORDER = ["gst", "validity", "freight", "payment", "lead_time", "discount", "duty", "moq", "warranty", "escalation"];
const CHANNEL: Record<string, string> = { email: "Email", whatsapp: "WhatsApp", upload: "Uploaded by buyer", aersell: "AerSell" };

export default async function VendorReview({ params }: { params: Promise<{ id: string; vendor: string }> }) {
  const { id, vendor } = await params;
  const rfx = await getRfxByCode(id);
  if (!rfx) notFound();
  const data = await loadVendorReview(rfx.id, vendor);
  if (!data) notFound();
  const { items, terms, answers, lines, quotes, files } = data;
  const view = reviewView(items as Parameters<typeof reviewView>[0], lines, quotes, { ignored: data.ignored, inMaster: data.inMaster });

  // "Add to item master": the RFx's categories, each with its next free code
  const codes = ((await db().from("items").select("buyer_item_code, category")).data ?? []) as { buyer_item_code: string; category: string }[];
  const cats = [...new Set([...lines.map((l) => l.category), ...codes.map((c) => c.category)])].sort();
  const categories = cats.map((name) => ({ name, nextCode: nextItemCode(codes.filter((c) => c.category === name).map((c) => c.buyer_item_code)) }));

  type T = (typeof terms)[number];
  const termText = (t: T) => (t.value as { text?: string }).text ?? "";
  const byFile = (fid: string | null) => terms.filter((t) => (t.vendor_file_id ?? null) === fid).sort((a, b) => ORDER.indexOf(a.term_type) - ORDER.indexOf(b.term_type));
  const fileless = byFile(null);
  const withItems = new Set(items.map((i) => i.vendor_file_id));

  return (
    <div className="space-y-4">
      <Link href={`/rfq/${id}/inbox`} className="inline-flex items-center gap-1 text-sm text-muted hover:text-ink">
        <ArrowLeft className="h-4 w-4" /> Quote Inbox
      </Link>
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold">{data.vendor.short_code} · {data.vendor.name}</h2>
          <p className="text-sm text-muted">{items.length} entries read, as written. Prices are converted in Compare; here each entry is matched to your RFx line.</p>
        </div>
        {view.review.length > 0 ? <Pill tone="warning">{view.review.length} need your decision</Pill> : <Pill tone="success">Nothing to review</Pill>}
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        {files.filter((f) => withItems.has(f.id) || byFile(f.id).length).map((f) => {
          const ts = byFile(f.id);
          const gst = view.fileGst[f.id];
          return (
            <Card key={f.id} className="p-4">
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <FileText className="h-4 w-4 text-muted" />
                <span className="font-semibold">{f.file_name}</span>
                <span className="text-xs text-muted">v{f.version} · {CHANNEL[f.channel] ?? f.channel} · {formatDateTimeIST(f.received_at)}</span>
                <FilePreview fileId={f.id} name={f.file_name} className="ml-auto text-xs" />
              </div>
              <dl className="mt-2 grid grid-cols-[110px_1fr] gap-x-3 gap-y-1 text-xs">
                {gst && !ts.some((t) => t.term_type === "gst") && (<><dt className="text-muted">GST basis</dt><dd>{gst} <span className="text-muted">(on every line)</span></dd></>)}
                {ts.map((t) => (
                  <div key={t.id} className="contents">
                    <dt className="text-muted">{TERM[t.term_type] ?? t.term_type}</dt>
                    <dd>{termText(t)}{t.condition && <span className="text-muted"> · {t.condition}</span>}</dd>
                  </div>
                ))}
                {!ts.length && !gst && <dd className="col-span-2 text-muted">No commercial terms stated in this file.</dd>}
              </dl>
            </Card>
          );
        })}
        {fileless.length > 0 && (
          <Card className="p-4">
            <div className="text-sm font-semibold">Other terms</div>
            <dl className="mt-2 grid grid-cols-[110px_1fr] gap-x-3 gap-y-1 text-xs">
              {fileless.map((t) => (<div key={t.id} className="contents"><dt className="text-muted">{TERM[t.term_type] ?? t.term_type}</dt><dd>{termText(t)}</dd></div>))}
            </dl>
          </Card>
        )}
      </div>

      <ReviewList rfq={id} vendor={vendor} review={view.review} matched={view.matched} loose={view.loose} lines={lines.map((l) => ({ id: l.id, line_no: l.line_no, label: l.label, code: l.code, description: l.description }))} categories={categories} />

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
  );
}
