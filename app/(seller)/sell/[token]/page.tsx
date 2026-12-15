import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Award, CheckCircle2, CircleDot, CircleHelp, Clock, ListChecks } from "lucide-react";
import { Card, GradientCard, IconTile } from "@/components/ui/card";
import { db } from "@/lib/server/db";
import { SellerReply } from "@/components/sell/reply";
import { SellerQuestionnaire } from "@/components/sell/questionnaire";
import { AwardLetterCard } from "@/components/sell/award-letter";
import { DEMO_RFX } from "@/lib/demo/reset";
import { loadSellerPage } from "@/lib/sell/load";
import { formatINR } from "@/lib/format";
import type { QuestionState } from "@/lib/sell/view";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "AerSell", robots: { index: false, follow: false } };

const STATE: Record<QuestionState, { label: string; cls: string; Icon: typeof CircleDot }> = {
  open: { label: "Open", cls: "bg-warning-soft text-warning", Icon: CircleDot },
  answered: { label: "Answered, buyer reviewing", cls: "bg-brand-soft text-brand", Icon: Clock },
  resolved: { label: "Resolved by your reply", cls: "bg-success-soft text-success", Icon: CheckCircle2 },
};

/** AerSell: one vendor's view of one RFQ. Everything shown comes from buildSellerView (lib/sell/view.ts). */
export default async function SellPage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ rfq?: string }> }) {
  const { token } = await params;
  const { rfq } = await searchParams;
  const page = await loadSellerPage(db(), token, rfq ?? DEMO_RFX);
  if (!page) notFound();
  const { view } = page;
  const due = view.due_date ? new Date(view.due_date).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : null;
  const total = view.counts.open + view.counts.answered + view.counts.resolved;

  return (
    <>
      <header className="border-b border-line bg-white">
        <div className="mx-auto flex max-w-3xl flex-wrap items-center gap-x-4 gap-y-1 px-6 py-3">
          <span className="text-xl font-bold tracking-tight text-ink">Aer<span className="text-brand">Sell</span></span>
          <span className="text-sm font-medium">{view.vendor_name}</span>
          <span className="ml-auto flex items-center gap-3 text-xs text-muted">
            <span className="rounded-full bg-page px-2 py-0.5 font-medium text-ink">{view.rfx_code}</span>
            {due && <span>Quotes due {due}</span>}
          </span>
        </div>
      </header>
      <main className="mx-auto max-w-3xl space-y-5 px-6 py-8">
        <div>
          <h1 className="text-xl font-bold">{view.rfx_title}</h1>
          <p className="text-sm text-muted">{view.buyer_org}</p>
          {!view.closed && <p className="mt-3 rounded-card bg-brand-soft px-4 py-3 text-sm text-brand">Reply in your own format. Only answer what&apos;s needed. A spreadsheet, a PDF, a photo of your rate card or a short note all work; nothing has to be retyped into a template.</p>}
        </div>

        {page.letter && <AwardLetterCard token={token} rfqCode={view.rfx_code} letter={page.letter} />}
        {!page.letter && view.award && (
          <Card className={`flex items-center gap-3 p-5 ${view.award.kind === "awarded" ? "border-success" : ""}`}>
            <IconTile><Award className="h-5 w-5" /></IconTile>
            {view.award.kind === "awarded" ? (
              <div><div className="text-lg font-semibold text-success">Awarded: {view.award.lines} line{view.award.lines === 1 ? "" : "s"}, {formatINR(view.award.value)}</div><div className="text-sm text-muted">Annual value at your quoted prices. The buyer will send the purchase order.</div></div>
            ) : (
              <div><div className="text-lg font-semibold">Not awarded this time</div><div className="text-sm text-muted">Thank you for quoting. We will invite you to future RFQs.</div></div>
            )}
          </Card>
        )}

        <GradientCard
          title={<span>Your open questions <span className="ml-1 text-xs font-normal text-muted">{total ? `${view.counts.open} open${view.counts.answered ? `, ${view.counts.answered} answered` : ""}${view.counts.resolved ? `, ${view.counts.resolved} resolved` : ""}` : "none"}</span></span>}
          icon={<IconTile><CircleHelp className="h-5 w-5" /></IconTile>}
        >
          {total === 0 ? (
            <p className="text-sm text-muted">The buyer has no questions for you right now.</p>
          ) : (
            <div className="space-y-4">
              {view.groups.map((g) => (
                <div key={g.topic}>
                  <div className="text-sm font-semibold">{g.topic}</div>
                  {g.items.some((i) => i.line_no != null) && <div className="mb-1 text-xs text-muted">{g.ask}</div>}
                  <ul className="space-y-1.5">
                    {g.items.map((i) => {
                      const s = STATE[i.state];
                      return (
                        <li key={i.id} className="flex items-start gap-2 text-sm">
                          <span className={`mt-0.5 inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${s.cls}`}><s.Icon className="h-3 w-3" />{s.label}<span className="sr-only">: </span></span>
                          <span className={i.state === "resolved" ? "text-muted line-through decoration-line" : ""}>{i.text}</span>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
            </div>
          )}
        </GradientCard>

        <SellerQuestionnaire token={token} rfqCode={view.rfx_code} {...page.questionnaire} />

        {!view.closed && (
          <Card className="p-5">
            <div className="mb-3 text-[15px] font-semibold">Reply</div>
            <SellerReply token={token} rfqCode={view.rfx_code} />
          </Card>
        )}

        <GradientCard title={<span>Lines requested <span className="ml-1 text-xs font-normal text-muted">{page.lines.length} lines</span></span>} icon={<IconTile><ListChecks className="h-5 w-5" /></IconTile>}>
          <table className="w-full text-sm">
            <thead><tr className="text-left text-[11px] uppercase tracking-wide text-muted"><th className="py-1.5">#</th><th>Item</th><th>Make / part no.</th><th>Unit</th><th className="text-right">Annual qty</th></tr></thead>
            <tbody>
              {page.lines.map((l) => (
                <tr key={l.line_no} className="border-t border-line">
                  <td className="py-1.5 pr-2 text-muted">{l.line_no}</td>
                  <td className="pr-2">{l.description}</td>
                  <td className="pr-2 text-xs">{l.make}</td>
                  <td className="pr-2 text-xs">{l.uom}</td>
                  <td className="text-right tabular-nums">{l.annual_qty.toLocaleString("en-IN")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </GradientCard>
      </main>
    </>
  );
}

// reading a vendor file or calling Claude from a server action on this page can take a while
export const maxDuration = 120;
