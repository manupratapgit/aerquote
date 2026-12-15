"use client";

import { useState } from "react";
import { BadgeCheck, ClipboardList, Loader2, Paperclip, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { GradientCard, IconTile } from "@/components/ui/card";
import { formatDateTimeIST, formatDayIST } from "@/lib/format";
import { effortSummary } from "@/lib/sell/profile";
import { isFilled, type SellAnswer, type SellQuestion } from "@/lib/sell/questionnaire";

export type QuestionnaireData = { questions: SellQuestion[]; editable: boolean; note: string; submitted_at: string | null; draft_at: string | null };
type Props = QuestionnaireData & {
  answers: Record<string, SellAnswer>;
  set: (id: string, patch: Partial<SellAnswer>) => void;
  files: Record<string, File | null>;
  setFile: (id: string, f: File | null) => void;
  errors: Record<string, string>;
  pending: boolean;
  /** one-click confirm of profile answers or of an answer read from the vendor's quote */
  onConfirm: (ids: string[]) => void;
};

const field = "w-full rounded-input border border-line bg-white px-3 py-1.5 text-sm disabled:bg-page disabled:text-muted";

function YesNo({ value, disabled, onChange }: { value: "yes" | "no" | null; disabled: boolean; onChange: (v: "yes" | "no") => void }) {
  return (
    <div role="radiogroup" className="inline-flex overflow-hidden rounded-input border border-line">
      {(["yes", "no"] as const).map((v) => (
        <button key={v} type="button" role="radio" aria-checked={value === v} disabled={disabled} onClick={() => onChange(v)}
          className={`px-4 py-1.5 text-sm font-medium ${value === v ? "bg-brand text-white" : "bg-white text-ink hover:bg-page"} disabled:cursor-not-allowed ${v === "no" ? "border-l border-line" : ""}`}>
          {v === "yes" ? "Yes" : "No"}
        </button>
      ))}
    </div>
  );
}

/**
 * The buyer's questionnaire as part of the vendor's one submission (SendQuotation owns the answers and the send).
 * Gate questions say they are required to qualify; nothing says what qualifies.
 */
export function SellerQuestionnaire({ questions, editable, note, submitted_at, draft_at, answers, set, files, setFile, errors, pending, onConfirm }: Props) {
  // profile answers the vendor opened to change; they are then answered like any other question
  const [editing, setEditing] = useState<Set<string>>(new Set());
  if (!questions.length) return null;

  const fromProfile = questions.filter((q) => q.origin === "profile" && !editing.has(q.id));
  const open = questions.filter((q) => !fromProfile.includes(q));
  const toConfirm = fromProfile.filter((q) => !q.profile?.confirmed);
  const effort = effortSummary(questions, answers, isFilled);
  const answerText = (q: SellQuestion) => {
    const a = answers[q.id];
    const main = q.type === "yes_no" || q.type === "file" ? (a.choice === "yes" ? "Yes" : a.choice === "no" ? "No" : "") : `${a.value}${q.unit ? (q.unit === "%" ? "%" : ` ${q.unit}`) : ""}`;
    const doc = q.type === "file" ? a.file_name ?? (a.cert_no ? `${/\s|\.(pdf|jpe?g|png)$/i.test(a.cert_no.trim()) ? "" : "Certificate "}${a.cert_no}${a.cert_date ? `, ${formatDayIST(a.cert_date)}` : ""}` : "") : "";
    return [main, doc, a.remark].filter(Boolean).join(" · ");
  };

  return (
    <GradientCard
      title={<span>Questionnaire <span className="ml-1 text-xs font-normal text-muted">{effort.text}</span></span>}
      icon={<IconTile><ClipboardList className="h-5 w-5" /></IconTile>}
    >
      <p className="mb-4 text-xs text-muted">
        {note}
        {submitted_at && ` Last sent ${formatDateTimeIST(submitted_at)}.`}
        {draft_at && (!submitted_at || draft_at > submitted_at) && ` Draft saved ${formatDateTimeIST(draft_at)}, not yet sent.`}
      </p>
      {fromProfile.length > 0 && (
        <div className="mb-4 rounded-input border border-line bg-page/60 p-3">
          <div className="flex flex-wrap items-center gap-2 text-sm font-medium">
            <UserRound className="h-4 w-4 text-brand" /> From your company profile
            <span className="text-xs font-normal text-muted">answered on an earlier RFQ; nothing to type again</span>
            {editable && toConfirm.length > 0 && (
              <Button className="ml-auto" disabled={pending} onClick={() => onConfirm(toConfirm.map((q) => q.id))}>
                {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <BadgeCheck className="h-4 w-4" />} Confirm all profile answers ({toConfirm.length})
              </Button>
            )}
          </div>
          <ul className="mt-2 divide-y divide-line text-sm">
            {fromProfile.map((q) => (
              <li key={q.id} className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 py-1.5">
                <span className="w-7 shrink-0 text-muted">Q{q.q_no}</span>
                <span className="min-w-0 flex-1">{q.text}</span>
                <span className="font-medium">{answerText(q)}</span>
                <span className="w-full pl-9 text-[11px] text-muted">
                  From your profile{q.profile?.valid_until ? ` (valid till ${formatDayIST(q.profile.valid_until)})` : ""}
                  {q.profile?.confirmed ? <span className="ml-1 font-medium text-success">· Confirmed for this RFQ</span> : null}
                  {editable && (
                    <button type="button" disabled={pending} onClick={() => setEditing((e) => new Set(e).add(q.id))} className="ml-2 font-medium text-brand hover:underline">Change</button>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <ol className="space-y-4">
        {open.map((q) => {
          const a = answers[q.id];
          const off = !editable || pending;
          return (
            <li key={q.id} className="rounded-input border border-line bg-white p-3">
              <div className="flex flex-wrap items-start gap-2 text-sm">
                <span className="w-7 shrink-0 text-muted">Q{q.q_no}</span>
                <span className="flex-1">{q.text}</span>
                {q.required && <span className="rounded-full bg-brand-soft px-2 py-0.5 text-[10px] font-semibold text-brand">Required to qualify</span>}
              </div>
              {q.prefill_note && (
                <p className="ml-9 mt-1 flex flex-wrap items-center gap-2 text-[11px] text-warning">
                  {q.prefill_note}
                  {q.confirmable && editable && (
                    <button type="button" disabled={pending} onClick={() => onConfirm([q.id])} className="inline-flex items-center gap-1 rounded-full border border-brand px-2 py-0.5 font-semibold text-brand hover:bg-brand-soft disabled:opacity-50">
                      <BadgeCheck className="h-3 w-3" /> Confirm
                    </button>
                  )}
                </p>
              )}
              {editing.has(q.id) && <p className="ml-9 mt-1 text-[11px] text-muted">Changing your profile answer: what you send here also updates your profile.</p>}
              <div className="ml-9 mt-2 space-y-2">
                {(q.type === "yes_no" || q.type === "file") && <YesNo value={a.choice} disabled={off} onChange={(v) => set(q.id, { choice: v })} />}
                {q.type === "number" && (
                  <label className="flex items-center gap-2">
                    <input inputMode="decimal" aria-label={`Answer to question ${q.q_no}`} value={a.value} disabled={off} onChange={(e) => set(q.id, { value: e.target.value })} className={`${field} max-w-[160px] text-right tabular-nums`} />
                    {q.unit && <span className="text-xs text-muted">{q.unit}</span>}
                  </label>
                )}
                {q.type === "text" && <input aria-label={`Answer to question ${q.q_no}`} value={a.value} disabled={off} onChange={(e) => set(q.id, { value: e.target.value })} className={field} />}
                {q.type === "file" && (
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <label className={`inline-flex items-center gap-1.5 rounded-input border border-line bg-white px-3 py-1.5 ${off ? "cursor-not-allowed text-muted" : "cursor-pointer hover:border-brand"}`}>
                      <Paperclip className="h-3.5 w-3.5" /> {files[q.id]?.name ?? a.file_name ?? "Upload document"}
                      <input type="file" className="sr-only" disabled={off} accept=".pdf,.jpg,.jpeg,.png" onChange={(e) => setFile(q.id, e.target.files?.[0] ?? null)} />
                    </label>
                    <span className="text-muted">or give the certificate number and date</span>
                    <input aria-label={`Certificate number for question ${q.q_no}`} placeholder="Certificate number" value={a.cert_no} disabled={off} onChange={(e) => set(q.id, { cert_no: e.target.value })} className={`${field} max-w-[200px]`} />
                    <input type="date" aria-label={`Certificate date for question ${q.q_no}`} value={a.cert_date} disabled={off} onChange={(e) => set(q.id, { cert_date: e.target.value })} className={`${field} max-w-[160px]`} />
                  </div>
                )}
                {q.type !== "text" && (
                  <input aria-label={`Remark for question ${q.q_no}`} placeholder="Remark (optional)" value={a.remark} disabled={off} onChange={(e) => set(q.id, { remark: e.target.value })} className={field} />
                )}
                {errors[q.id] && <p className="text-xs text-danger">{errors[q.id]}</p>}
              </div>
            </li>
          );
        })}
      </ol>
    </GradientCard>
  );
}
