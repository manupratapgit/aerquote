import Link from "next/link";
import { invitedVendorIds, onlyInvited } from "@/lib/server/invited";
import { notFound } from "next/navigation";
import { Award, ArrowLeft, ChevronLeft, ChevronRight, GitBranch, MessageSquare, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Pill } from "@/components/ui/pill";
import { RecordTabs } from "@/components/rfq/record-tabs";
import { MoreActions } from "@/components/rfq/more-actions";
import { getRfxByCode } from "@/lib/server/inbox";
import { exceptionCounts } from "@/lib/server/compare";
import { db } from "@/lib/server/db";

const STATUS_PILL: Record<string, { label: string; tone: "brand" | "success" | "warning" | "info" | "neutral" }> = {
  draft: { label: "Draft", tone: "neutral" },
  sent: { label: "Sent", tone: "info" },
  in_progress: { label: "In Progress", tone: "brand" },
  awarded: { label: "Awarded", tone: "success" },
};

export default async function RfqLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const rfx = await getRfxByCode(id);
  if (!rfx) notFound();
  const ex = rfx ? await exceptionCounts(rfx.id) : null;
  const [lc, vc] = rfx
    ? await Promise.all([db().from("rfx_lines").select("id", { count: "exact", head: true }).eq("rfx_id", rfx.id), db().from("vendors").select("id")])
    : [null, null];
  const codes = ((await db().from("rfx").select("code").order("created_at")).data ?? []).map((r) => r.code as string);
  const pos = Math.max(0, codes.indexOf(id));
  const lineCount = lc?.count ?? 0, vendorCount = onlyInvited((vc?.data ?? []) as { id: string }[], rfx ? await invitedVendorIds(rfx.id) : null).length;
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start gap-4">
        <div className="flex items-center gap-2">
          <Link href="/" className="flex items-center gap-1 text-sm text-muted hover:text-ink">
            <ArrowLeft className="h-4 w-4" /> Back
          </Link>
          {/* previous / next RFQ, in the order they were created */}
          <div className="ml-2 flex items-center gap-1 rounded-input border border-line bg-white px-1.5 py-1 text-xs text-muted">
            {pos > 0 ? <Link href={`/rfq/${codes[pos - 1]}`} aria-label={`Previous RFQ ${codes[pos - 1]}`} className="hover:text-brand"><ChevronLeft className="h-3.5 w-3.5" /></Link> : <ChevronLeft className="h-3.5 w-3.5 opacity-30" />}
            <span className="tabular-nums">{pos + 1} / {codes.length}</span>
            {pos < codes.length - 1 ? <Link href={`/rfq/${codes[pos + 1]}`} aria-label={`Next RFQ ${codes[pos + 1]}`} className="hover:text-brand"><ChevronRight className="h-3.5 w-3.5" /></Link> : <ChevronRight className="h-3.5 w-3.5 opacity-30" />}
          </div>
        </div>
        <div className="min-w-[320px] flex-1">
          <div className="flex items-center gap-3">
            <h1 className="whitespace-nowrap text-xl font-bold">{id}</h1>
            <Pill tone={STATUS_PILL[rfx?.status ?? ""]?.tone ?? "brand"}>{STATUS_PILL[rfx?.status ?? ""]?.label ?? "In Progress"}</Pill>
          </div>
          <p className="mt-1 text-sm text-muted">
            {rfx?.title} · {rfx?.buyer_org} · {rfx?.plant} · {lineCount} lines · {vendorCount} vendors
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {ex && (
            <Link href={`/rfq/${id}/exceptions`}>
              <Pill tone={ex.red ? "danger" : ex.total ? "warning" : "success"}>
                <TriangleAlert className="h-3.5 w-3.5" /> {ex.total ? `${ex.total} open exceptions · ${ex.red} red · ${ex.amber} amber` : "No open exceptions"}
              </Pill>
            </Link>
          )}
          <MoreActions rfqCode={id} awarded={rfx?.status === "awarded"} />
          <Link href={`/rfq/${id}#timeline`}>
            <Button variant="outline">
              <GitBranch className="h-4 w-4" /> Workflow
            </Button>
          </Link>
          <Link href={`/analyst?rfq=${id}`}>
            <Button variant="outline">
              <MessageSquare className="h-4 w-4" /> Chat
            </Button>
          </Link>
          <Link href={`/rfq/${id}/award`}>
            <Button>
              <Award className="h-4 w-4" /> Award
            </Button>
          </Link>
        </div>
      </div>
      <RecordTabs rfqId={id} />
      <div>{children}</div>
    </div>
  );
}
