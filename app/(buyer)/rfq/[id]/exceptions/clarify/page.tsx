import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Mail } from "lucide-react";
import { Card } from "@/components/ui/card";
import { ClarifyEditor, type DraftView } from "@/components/clarify/clarify-editor";
import { getRfxByCode } from "@/lib/server/inbox";
import { db } from "@/lib/server/db";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

const STATUS: Record<string, { label: string; cls: string }> = {
  none: { label: "No draft", cls: "bg-page text-muted" },
  draft: { label: "Draft", cls: "bg-warning-soft text-warning" },
  approved: { label: "Approved", cls: "bg-brand-soft text-brand" },
  sent_stub: { label: "Sent (stub)", cls: "bg-success-soft text-success" },
};

const ASKABLE_SKIP = new Set(["alternate_offered", "currency_converted"]);

export default async function ClarifyPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ v?: string }> }) {
  const { id } = await params;
  const { v } = await searchParams;
  const rfx = await getRfxByCode(id);
  if (!rfx) notFound();
  const [vendorsR, exR, draftsR, filesR] = await Promise.all([
    db().from("vendors").select("id, short_code, name, contact_email").order("short_code"),
    db().from("exceptions").select("vendor_id, type, status").eq("rfx_id", rfx.id),
    db().from("clarification_drafts").select("id, vendor_id, subject, body, status, generated_by, guard, exception_ids, created_at, approved_at, sent_at").eq("rfx_id", rfx.id).order("created_at", { ascending: false }),
    db().from("vendor_files").select("vendor_id, file_name, version, reply_to_draft, status").eq("rfx_id", rfx.id).or("reply_to_draft.not.is.null,channel.eq.aersell"),
  ]);
  const vendors = vendorsR.data ?? [];
  const ex = exR.data ?? [];
  const drafts = (draftsR.data ?? []) as (DraftView & { vendor_id: string })[];
  const cur = vendors.find((x) => x.short_code === v) ?? vendors[0];
  const counts = (vid: string) => ({
    open: ex.filter((e) => e.vendor_id === vid && e.status === "open" && !ASKABLE_SKIP.has(e.type)).length,
    asked: ex.filter((e) => e.vendor_id === vid && e.status === "sent_to_vendor").length,
  });
  const mine = drafts.filter((d) => d.vendor_id === cur.id);
  const latest = mine[0] ?? null;
  const replies = (filesR.data ?? []).filter((f) => f.vendor_id === cur.id);

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <Link href={`/rfq/${id}/exceptions`} className="inline-flex items-center gap-1 text-sm text-muted hover:text-ink"><ArrowLeft className="h-4 w-4" /> Exceptions</Link>
        <h2 className="text-[15px] font-semibold">Clarification emails</h2>
        <span className="text-xs text-muted">One email per vendor, built only from that vendor&apos;s own open exceptions. Sending is stubbed.</span>
      </div>
      <div className="grid gap-4 lg:grid-cols-[280px_1fr]">
        <Card className="h-fit p-2">
          {vendors.map((x) => {
            const c = counts(x.id);
            const d = drafts.find((dd) => dd.vendor_id === x.id);
            const st = STATUS[d?.status ?? "none"];
            return (
              <Link key={x.id} href={`/rfq/${id}/exceptions/clarify?v=${x.short_code}`} className={cn("flex items-center gap-3 rounded-input px-2 py-2.5 hover:bg-page", x.id === cur.id && "bg-brand-soft")}>
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white text-xs font-semibold text-brand">{x.short_code}</span>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">{x.name}</div>
                  <div className="text-[11px] text-muted">{c.open} open · {c.asked} asked</div>
                </div>
                <span className={cn("rounded-full px-2 py-0.5 text-[10px] font-semibold", st.cls)}>{st.label}</span>
              </Link>
            );
          })}
        </Card>
        <div className="min-w-0 space-y-4">
          <Card className="p-5">
            <div className="mb-3 flex items-center gap-2">
              <Mail className="h-4 w-4 text-brand" />
              <div className="font-semibold">{cur.short_code} {cur.name}</div>
              <span className="text-xs text-muted">{cur.contact_email ?? "no email on file"}</span>
            </div>
            <ClarifyEditor key={latest?.id ?? cur.id} rfqCode={id} vendorId={cur.id} draft={latest} openCount={counts(cur.id).open + counts(cur.id).asked} replies={replies.map((r) => `v${r.version} ${r.file_name} (${r.status})`)} vendors={vendors.map(({ id, short_code, name }) => ({ id, short_code, name }))} />
          </Card>
          {mine.length > 1 && (
            <Card className="p-4">
              <div className="mb-2 text-xs font-semibold text-muted">EARLIER DRAFTS</div>
              <ul className="space-y-1 text-sm">
                {mine.slice(1).map((d) => (
                  <li key={d.id}>{new Date(d.created_at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} · {d.subject} · {STATUS[d.status]?.label}</li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}

// reading a vendor file or calling Claude from a server action on this page can take a while
export const maxDuration = 120;
