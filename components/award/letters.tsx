import { Download, Eye, FileText } from "lucide-react";
import { GradientCard, IconTile } from "@/components/ui/card";
import { formatDateTimeIST } from "@/lib/format";
import { cn } from "@/lib/utils";
import { CreateLettersButton } from "./create-letters";

export interface LetterRow {
  short_code: string;
  name: string;
  kind: "award" | "regret";
  sent_at: string | null;
  viewed_at: string | null;
  acknowledged_at: string | null;
  acknowledged_by_name: string | null;
}

function Pill({ on, label, at, title }: { on: boolean; label: string; at: string | null; title?: string }) {
  return (
    <span title={title ?? (at ? formatDateTimeIST(at) : undefined)} className={cn("rounded-full px-2 py-0.5 text-[11px] font-medium", on ? "bg-success-soft text-success" : "bg-page text-muted")}>
      {label}{on && at ? ` · ${formatDateTimeIST(at)}` : ""}
    </span>
  );
}

/** Award and regret letters of the approved award: what was sent, viewed and acknowledged. */
export function AwardLetters({ rfqCode, awardCode, letters, failed }: { rfqCode: string; awardCode: string; letters: LetterRow[]; failed?: string | null }) {
  const base = `/api/award/letters?rfq=${encodeURIComponent(rfqCode)}`;
  return (
    <GradientCard
      title={<span>Award letters <span className="ml-1 text-xs font-normal text-muted">{awardCode} · {letters.filter((l) => l.kind === "award").length} award, {letters.filter((l) => l.kind === "regret").length} regret</span></span>}
      icon={<IconTile><FileText className="h-5 w-5" /></IconTile>}
    >
      {letters.length === 0 ? (
        <div className="space-y-3 text-sm">
          <p className="text-muted">
            {failed
              ? "The award was approved, but its letters could not be created at the time. Create them now; they go out with the choice made at approval."
              : "No letters exist for this award yet."}
          </p>
          {failed && <p className="text-xs text-muted" title={failed}>Reason: {failed.length > 140 ? `${failed.slice(0, 140)}...` : failed}</p>}
          <CreateLettersButton rfqCode={rfqCode} />
        </div>
      ) : (
        <>
          <div className="mb-3 flex justify-end">
            <a href={`${base}&all=1`} className="inline-flex items-center gap-1.5 text-sm font-medium text-brand hover:underline"><Download className="h-4 w-4" /> Download all</a>
          </div>
          <ul className="divide-y divide-line">
            {letters.map((l) => (
              <li key={l.short_code} className="flex flex-wrap items-center gap-3 py-2.5 text-sm">
                <span className="flex h-7 w-7 items-center justify-center rounded-full bg-brand-soft text-[11px] font-semibold text-brand">{l.short_code}</span>
                <span className="min-w-[180px] flex-1 truncate">{l.name}</span>
                <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-semibold", l.kind === "award" ? "bg-brand-soft text-brand" : "bg-page text-muted")}>{l.kind === "award" ? "Award letter" : "Regret letter"}</span>
                <div className="flex flex-wrap gap-1.5">
                  <Pill on={!!l.sent_at} label={l.sent_at ? "Sent" : "Not sent"} at={l.sent_at} />
                  <Pill on={!!l.viewed_at} label={l.viewed_at ? "Viewed" : "Not viewed yet"} at={l.viewed_at} />
                  {l.kind === "award" && <Pill on={!!l.acknowledged_at} label={l.acknowledged_at ? `Acknowledged by ${l.acknowledged_by_name}` : "Awaiting acknowledgement"} at={l.acknowledged_at} />}
                </div>
                <div className="flex gap-1 text-muted">
                  <a aria-label={`View the letter to ${l.name}`} href={`${base}&vendor=${l.short_code}`} target="_blank" rel="noreferrer" className="p-1 hover:text-brand"><Eye className="h-4 w-4" /></a>
                  <a aria-label={`Download the letter to ${l.name}`} href={`${base}&vendor=${l.short_code}&download=1`} className="p-1 hover:text-brand"><Download className="h-4 w-4" /></a>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </GradientCard>
  );
}
