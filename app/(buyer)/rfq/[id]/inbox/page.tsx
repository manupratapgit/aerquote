import Link from "next/link";
import { FilePreview } from "@/components/ui/file-preview";
import { notFound } from "next/navigation";
import { FileImage, FileSpreadsheet, FileText, Inbox, Mail, MessageCircle, Upload, Database, ChevronRight } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Pill } from "@/components/ui/pill";
import { EmptyState } from "@/components/ui/empty";
import { ProcessAllButton, ProcessFileButton } from "@/components/inbox/process-buttons";
import { UploadFile, RemoveFile } from "@/components/inbox/upload";
import { db } from "@/lib/server/db";
import { getRfxByCode, loadInbox, type InboxFile } from "@/lib/server/inbox";

export const dynamic = "force-dynamic";

const STATUS: Record<string, { label: string; tone: "neutral" | "info" | "success" | "warning" | "danger" }> = {
  queued: { label: "Queued", tone: "neutral" },
  reading: { label: "Reading", tone: "info" },
  extracted: { label: "Extracted", tone: "success" },
  needs_review: { label: "Needs review", tone: "warning" },
  failed: { label: "Failed", tone: "danger" },
};

function FileIcon({ f }: { f: InboxFile }) {
  const n = f.file_name.toLowerCase();
  const cls = "h-5 w-5";
  if (n.endsWith(".xlsx")) return <FileSpreadsheet className={`${cls} text-success`} />;
  if (n.endsWith(".pdf")) return <FileText className={`${cls} text-danger`} />;
  if (n.endsWith(".docx")) return <FileText className={`${cls} text-info`} />;
  if (/\.(jpe?g|png)$/.test(n)) return <FileImage className={`${cls} text-alt`} />;
  return <Mail className={`${cls} text-muted`} />;
}

function Channel({ c }: { c: string }) {
  const Icon = c === "whatsapp" ? MessageCircle : c === "upload" || c === "aersell" ? Upload : Mail;
  return (
    <span className="inline-flex items-center gap-1 text-xs text-muted">
      <Icon className="h-3.5 w-3.5" /> {c === "whatsapp" ? "WhatsApp" : c === "email" ? "Email" : c === "upload" ? "Upload" : c === "aersell" ? "AerSell" : c}
    </span>
  );
}

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Kolkata" });

export default async function InboxPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const rfx = await getRfxByCode(id);
  if (!rfx) notFound();
  const [{ vendors, spend }, lc] = await Promise.all([loadInbox(rfx.id), db().from("rfx_lines").select("id", { count: "exact", head: true }).eq("rfx_id", rfx.id)]);
  const lineCount = lc.count ?? 0;
  const all = vendors.flatMap((v) => v.files);
  const upload = <UploadFile rfqCode={id} vendors={vendors.map((v) => ({ id: v.id, short_code: v.short_code, name: v.name }))} />;
  if (!all.length)
    return (
      <div className="space-y-4">
        <EmptyState icon={<Inbox className="h-5 w-5" />} title="No replies yet" body={rfx.status === "sent" ? "Vendors have been invited. Replies arrive here by email, WhatsApp or AerSell, or upload one a vendor sent you." : "Upload a vendor reply to start."} />
        <div className="flex justify-center">{upload}</div>
      </div>
    );
  const pending = all.filter((f) => f.status !== "extracted").map((f) => f.id);
  const extracted = all.filter((f) => f.status === "extracted").length;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-[15px] font-semibold">
            {all.length} {all.length === 1 ? "file" : "files"} from {vendors.filter((v) => v.files.length).length} of {vendors.length} vendors · {extracted} read
          </div>
          <div className="mt-0.5 flex items-center gap-1.5 text-xs text-muted">
            <Database className="h-3.5 w-3.5" />
            Claude spend today ~${spend.usd.toFixed(2)} · {spend.tokens.toLocaleString("en-IN")} of {spend.budget.toLocaleString("en-IN")} budget tokens. Cached readings cost nothing.
          </div>
        </div>
        <div className="flex flex-col items-end gap-2">
          <ProcessAllButton fileIds={pending} />
          {upload}
        </div>
      </div>

      {vendors.map((v) => (
        <Card key={v.id} className="overflow-hidden">
          <div className="flex flex-wrap items-center gap-3 border-b border-line px-5 py-3">
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-brand-soft text-xs font-semibold text-brand">{v.short_code}</span>
            <div className="min-w-0 flex-1">
              <div className="font-semibold">{v.name}</div>
              <div className="text-xs text-muted">{v.city}</div>
            </div>
            {v.files.some((f) => f.status === "extracted") && (
              <>
                <span className="text-xs text-muted">{v.mapped_lines} of {lineCount} lines mapped</span>
                {v.review > 0 && <Pill tone="warning">{v.review} to review</Pill>}
                {v.unmapped > 0 && <Pill tone="neutral">{v.unmapped} unmapped</Pill>}
                <Link href={`/rfq/${id}/inbox/${v.short_code}`} className="inline-flex items-center gap-0.5 text-sm font-medium text-brand hover:underline">
                  Review mapping <ChevronRight className="h-4 w-4" />
                </Link>
              </>
            )}
          </div>
          <table className="w-full text-sm">
            <tbody>
              {v.files.map((f) => {
                const s = STATUS[f.status] ?? STATUS.queued;
                return (
                  <tr key={f.id} className="border-b border-line last:border-0">
                    <td className="w-10 py-3 pl-5">
                      <FileIcon f={f} />
                    </td>
                    <td className="px-3 py-3">
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
                        <span className="font-medium">{f.file_name}</span>
                        <FilePreview fileId={f.id} name={f.file_name} className="text-xs" />
                      </div>
                      {f.last_error && <div className={`mt-0.5 max-w-xl text-xs ${f.status === "failed" ? "text-danger" : "text-warning"}`}>{f.last_error}</div>}
                    </td>
                    <td className="whitespace-nowrap px-3">
                      <Channel c={f.channel} />
                    </td>
                    <td className="whitespace-nowrap px-3 text-xs text-muted">{when(f.received_at)}</td>
                    <td className="whitespace-nowrap px-3 text-xs text-muted">v{f.version}</td>
                    <td className="whitespace-nowrap px-3">
                      <div className="flex items-center gap-1.5">
                        <Pill tone={s.tone} className="py-0.5">
                          {s.label}
                        </Pill>
                        {f.from_cache && (
                          <Pill tone="info" className="py-0.5">
                            Cached
                          </Pill>
                        )}
                      </div>
                    </td>
                    <td className="num whitespace-nowrap px-3 text-xs text-muted">{f.status === "extracted" ? `${f.items} ${f.items === 1 ? "entry" : "entries"}` : ""}</td>
                    <td className="whitespace-nowrap py-2 pr-5 text-right">
                      <div className="flex items-center justify-end gap-1">
                        {f.status === "extracted" ? <ProcessFileButton fileId={f.id} live label="Re-extract live" /> : <ProcessFileButton fileId={f.id} live={false} label="Read" />}
                        {(f.channel === "upload" || f.channel === "aersell" || /_reply(_v\d+)?\.txt$/.test(f.file_name)) && <RemoveFile rfqCode={id} fileId={f.id} name={f.file_name} />}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Card>
      ))}
    </div>
  );
}

// reading a vendor file or calling Claude from a server action on this page can take a while
export const maxDuration = 120;
