"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Award, CheckCircle2, Download, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, IconTile } from "@/components/ui/card";
import { formatDateTimeIST } from "@/lib/format";
import { acknowledgeAward } from "@/app/(seller)/sell/[token]/actions";
import type { SellerLetter } from "@/lib/sell/load";

const inr = (n: number, d = 2) => n.toLocaleString("en-IN", { minimumFractionDigits: d, maximumFractionDigits: d });

/** The vendor's own award or regret letter: their lines only, a PDF download and, for an award, an acknowledgement. */
export function AwardLetterCard({ token, rfqCode, letter }: { token: string; rfqCode: string; letter: SellerLetter }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const href = `/api/sell/letter?token=${encodeURIComponent(token)}&rfq=${encodeURIComponent(rfqCode)}`;
  const d = letter.data;

  if (letter.kind === "regret")
    return (
      <Card className="flex flex-wrap items-center gap-3 p-5">
        <IconTile><Award className="h-5 w-5" /></IconTile>
        <div className="flex-1">
          <div className="text-lg font-semibold">Not awarded this time</div>
          <div className="text-sm text-muted">Thank you for quoting. We will invite you to future RFQs.</div>
        </div>
        <a href={href} onClick={() => setTimeout(() => router.refresh(), 1500)} className="inline-flex items-center gap-1.5 text-sm font-medium text-brand hover:underline"><Download className="h-4 w-4" /> Download letter</a>
      </Card>
    );

  return (
    <Card className="border-success p-5">
      <div className="flex flex-wrap items-center gap-3">
        <IconTile><Award className="h-5 w-5" /></IconTile>
        <div className="flex-1">
          <div className="text-lg font-semibold text-success">
            {d && d.kind === "award" ? `You have been awarded ${d.lines.length} line${d.lines.length === 1 ? "" : "s"}, INR ${inr(d.total)} a year` : "You have been awarded lines on this RFQ"}
          </div>
          <div className="text-sm text-muted">{d ? `Award ${d.award_code}. ` : ""}Purchase orders will be released against this award.</div>
        </div>
        <a href={href} onClick={() => setTimeout(() => router.refresh(), 1500)} className="inline-flex items-center gap-1.5 text-sm font-medium text-brand hover:underline"><Download className="h-4 w-4" /> Download award letter (PDF)</a>
      </div>

      {d && d.kind === "award" && (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[560px] text-sm">
            <thead>
              <tr className="border-b border-line text-left text-xs text-muted">
                <th className="py-2 pr-2 font-medium">Line</th>
                <th className="pr-2 font-medium">Item</th>
                <th className="pr-2 font-medium">Make / part no.</th>
                <th className="pr-2 font-medium">Unit</th>
                <th className="pr-2 text-right font-medium">{d.qty_label}</th>
                <th className="pr-2 text-right font-medium">{d.price_label}</th>
                <th className="text-right font-medium">Line value (INR)</th>
              </tr>
            </thead>
            <tbody>
              {d.lines.map((l) => (
                <tr key={l.line_no} className="border-b border-line">
                  <td className="py-1.5 pr-2 text-muted">{l.line_no}</td>
                  <td className="pr-2"><div className="text-xs text-muted">{l.code}</div>{l.description}</td>
                  <td className="pr-2">{l.make || "-"}</td>
                  <td className="pr-2">{l.unit}</td>
                  <td className="pr-2 text-right tabular-nums">{inr(l.annual_qty, 0)}</td>
                  <td className="pr-2 text-right tabular-nums">{inr(l.unit_price)}</td>
                  <td className="text-right tabular-nums">{inr(l.line_value)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr><td colSpan={6} className="py-2 text-right font-semibold">Total</td><td className="text-right font-semibold tabular-nums">{inr(d.total)}</td></tr>
            </tfoot>
          </table>
        </div>
      )}

      <div className="mt-4 rounded-input bg-page p-3">
        {letter.acknowledged_at ? (
          <p className="flex items-center gap-1.5 text-sm text-success"><CheckCircle2 className="h-4 w-4" /> Acknowledged by {letter.acknowledged_by_name} on {formatDateTimeIST(letter.acknowledged_at)}.</p>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <input aria-label="Name of the person acknowledging" placeholder="Your name" value={name} onChange={(e) => setName(e.target.value)} className="min-w-[220px] flex-1 rounded-input border border-line bg-white px-3 py-1.5 text-sm" />
            <Button disabled={pending} onClick={() => start(async () => { const r = await acknowledgeAward(token, rfqCode, name); setMsg({ ok: r.ok, text: r.message }); if (r.ok) router.refresh(); })}>
              {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />} Acknowledge award
            </Button>
          </div>
        )}
        {msg && !letter.acknowledged_at && <p className={`mt-2 text-sm ${msg.ok ? "text-success" : "text-danger"}`}>{msg.text}</p>}
      </div>
    </Card>
  );
}
