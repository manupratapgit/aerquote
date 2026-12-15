import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CircleHelp, ListChecks } from "lucide-react";
import { Card, GradientCard, IconTile } from "@/components/ui/card";
import { db } from "@/lib/server/db";
import { SellerReply } from "@/components/sell/reply";
import { DEMO_RFX } from "@/lib/demo/reset";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "AerSell", robots: { index: false, follow: false } };

/**
 * AerSell: one vendor's view of one RFQ. Shows only what the buyer has sent this vendor (the RFQ lines, which every
 * vendor gets, and clarification emails the buyer approved and sent). Never other vendors, prices or analysis.
 */
export default async function SellPage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ rfq?: string }> }) {
  const { token } = await params;
  const { rfq } = await searchParams;
  const vendor = (await db().from("vendors").select("id, name").eq("sell_token", token).maybeSingle()).data;
  if (!vendor) notFound();
  const rfx = (await db().from("rfx").select("id, code, title, buyer_org, plant, due_date, status").eq("code", rfq ?? DEMO_RFX).maybeSingle()).data;
  if (!rfx) notFound();
  const [linesR, draftsR, mineR] = await Promise.all([
    db().from("rfx_lines").select("line_no, uom_requested, annual_qty, items(description, manufacturer, mpn)").eq("rfx_id", rfx.id).order("line_no"),
    db().from("clarification_drafts").select("id, subject, body, sent_at").eq("rfx_id", rfx.id).eq("vendor_id", vendor.id).eq("status", "sent_stub").order("sent_at", { ascending: false }),
    db().from("vendor_files").select("file_name, version, received_at, channel").eq("rfx_id", rfx.id).eq("vendor_id", vendor.id).order("version"),
  ]);
  const asked = draftsR.data ?? [];
  const sent = mineR.data ?? [];
  const due = rfx.due_date ? new Date(rfx.due_date).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : null;

  return (
    <div className="space-y-5">
      <div>
        <div className="text-xs font-medium uppercase tracking-wide text-muted">For {vendor.name}</div>
        <h1 className="mt-1 text-2xl font-bold">{rfx.code}</h1>
        <p className="text-sm text-muted">{rfx.title} · {rfx.buyer_org}{rfx.plant ? ` · ${rfx.plant}` : ""}{due ? ` · quotes due ${due}` : ""}</p>
        <p className="mt-3 rounded-card bg-brand-soft px-4 py-3 text-sm text-brand">Reply in your own format. Only answer what&apos;s needed. A spreadsheet, a PDF, a photo of your rate card or a short note all work; nothing has to be retyped into a template.</p>
      </div>

      <GradientCard title={<span>Your open questions <span className="ml-1 text-xs font-normal text-muted">{asked.length ? `${asked.length} message${asked.length === 1 ? "" : "s"} from the buyer` : "none"}</span></span>} icon={<IconTile><CircleHelp className="h-5 w-5" /></IconTile>}>
        {asked.length ? (
          asked.map((d) => (
            <div key={d.id} className="mb-4 last:mb-0">
              <div className="text-sm font-semibold">{d.subject}</div>
              <div className="mb-2 text-xs text-muted">{d.sent_at ? new Date(d.sent_at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }) : ""}</div>
              <pre className="whitespace-pre-wrap rounded-input bg-page p-3 font-sans text-sm leading-relaxed">{d.body}</pre>
            </div>
          ))
        ) : (
          <p className="text-sm text-muted">{sent.length ? "The buyer has no questions for you right now. You can still send a revised quote below." : "The buyer is waiting for your quote. Send it below, in any format."}</p>
        )}
      </GradientCard>

      <Card className="p-5">
        <div className="mb-3 text-[15px] font-semibold">Reply</div>
        {rfx.status === "awarded" ? <p className="text-sm text-muted">This RFQ has been awarded; replies are closed.</p> : <SellerReply token={token} rfqCode={rfx.code} />}
        {sent.length > 0 && <p className="mt-3 text-xs text-muted">Received from you so far: {sent.length} file{sent.length === 1 ? "" : "s"}, the latest on {new Date(sent[sent.length - 1].received_at).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" })}.</p>}
      </Card>

      <GradientCard title={<span>Lines requested <span className="ml-1 text-xs font-normal text-muted">{(linesR.data ?? []).length} lines</span></span>} icon={<IconTile><ListChecks className="h-5 w-5" /></IconTile>}>
        <table className="w-full text-sm">
          <thead><tr className="text-left text-[11px] uppercase tracking-wide text-muted"><th className="py-1.5">#</th><th>Item</th><th>Make / part no.</th><th>Unit</th><th className="text-right">Annual qty</th></tr></thead>
          <tbody>
            {(linesR.data ?? []).map((l) => {
              const it = l.items as unknown as { description: string; manufacturer: string | null; mpn: string | null };
              return (
                <tr key={l.line_no} className="border-t border-line">
                  <td className="py-1.5 pr-2 text-muted">{l.line_no}</td>
                  <td className="pr-2">{it.description}</td>
                  <td className="pr-2 text-xs">{[it.manufacturer, it.mpn].filter(Boolean).join(" ") || "Any make"}</td>
                  <td className="pr-2 text-xs">{l.uom_requested}</td>
                  <td className="text-right tabular-nums">{Number(l.annual_qty).toLocaleString("en-IN")}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </GradientCard>
    </div>
  );
}
