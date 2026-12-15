import Link from "next/link";
import { notFound } from "next/navigation";
import { ExternalLink } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Pill } from "@/components/ui/pill";
import { db } from "@/lib/server/db";
import { getRfxByCode } from "@/lib/server/inbox";
import { compareQuotes, state, scenarioVendors, type ToolCtx } from "@/lib/analyst/tools";
import { countable } from "@/lib/compare/l1";

export const dynamic = "force-dynamic";

const GATE = { pass: { label: "PASS", tone: "success" }, fail: { label: "FAIL", tone: "danger" }, unknown: { label: "UNKNOWN", tone: "warning" } } as const;

export default async function VendorsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const rfx = await getRfxByCode(id);
  if (!rfx) notFound();
  const ctx: ToolCtx = { db: db(), rfxId: rfx.id, rfqCode: id, states: new Map(), refs: new Map(), artifacts: [], n: 0 };
  const [vendorsR, filesR, invitesR, s] = await Promise.all([
    db().from("vendors").select("id, short_code, name, city, contact_email, is_incumbent, msme, sell_token").order("short_code"),
    db().from("vendor_files").select("vendor_id, channel, received_at, status").eq("rfx_id", rfx.id),
    db().from("outbox").select("vendor_id, created_at").eq("rfx_id", rfx.id).eq("kind", "rfx_invite"),
    state(ctx),
  ]);
  const quotes = await compareQuotes(ctx, s);
  const gates = new Map(scenarioVendors(s).map((v) => [v.id, v.gate]));
  const lines = s.lines.length;
  const invites = invitesR.data ?? [];

  return (
    <Card className="overflow-hidden">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-line text-left text-[11px] uppercase tracking-wide text-muted">
            <th className="px-5 py-3">Vendor</th><th>Contact</th><th>Invite</th><th>Replies</th><th className="text-right">Lines priced</th><th className="px-3">Quality gate</th><th className="pr-5">Seller link</th>
          </tr>
        </thead>
        <tbody>
          {(vendorsR.data ?? []).map((v) => {
            const files = (filesR.data ?? []).filter((f) => f.vendor_id === v.id);
            const inv = invites.find((i) => i.vendor_id === v.id);
            const priced = new Set(quotes.filter((q) => q.vendor_id === v.id && countable(q, { basis: "ex_gst", includeAlternates: false })).map((q) => q.rfx_line_id)).size;
            const g = GATE[(gates.get(v.id) ?? "unknown") as keyof typeof GATE];
            const channels = [...new Set(files.map((f) => f.channel))].join(", ");
            return (
              <tr key={v.id} className="h-row border-b border-line last:border-0">
                <td className="px-5 py-3">
                  <div className="flex items-center gap-3">
                    <span className="flex h-8 w-8 items-center justify-center rounded-full bg-brand-soft text-xs font-semibold text-brand">{v.short_code}</span>
                    <div>
                      <div className="font-medium">{v.name}</div>
                      <div className="text-xs text-muted">{v.city}{v.is_incumbent ? " · incumbent" : ""}{v.msme ? " · MSME" : ""}</div>
                    </div>
                  </div>
                </td>
                <td className="text-xs text-muted">{v.contact_email ?? "n/a"}</td>
                <td className="text-xs">{inv ? <span className="text-muted">Invited {new Date(inv.created_at).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" })} (stub)</span> : <span className="text-muted">Invited by email</span>}</td>
                <td className="text-xs">{files.length ? <><span className="font-medium">{files.length} file{files.length === 1 ? "" : "s"}</span><span className="text-muted"> · {channels}</span></> : <span className="text-muted">No reply yet</span>}</td>
                <td className="num text-right tabular-nums">{priced} of {lines}</td>
                <td className="px-3">{files.length ? <Pill tone={g.tone} className="py-0.5">{g.label}</Pill> : <span className="text-xs text-muted">n/a</span>}</td>
                <td className="pr-5">
                  {v.sell_token && <Link href={`/sell/${v.sell_token}?rfq=${id}`} target="_blank" className="inline-flex items-center gap-1 text-xs text-brand hover:underline">AerSell <ExternalLink className="h-3 w-3" /></Link>}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </Card>
  );
}
