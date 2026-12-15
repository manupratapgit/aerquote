"use client";

import { useState, useTransition } from "react";
import { Check, FileText, Loader2, Send, ShieldCheck, Sparkles, Inbox } from "lucide-react";
import { Button } from "@/components/ui/button";
import { approveDraft, draftClarification, saveDraft, sendDraft, simulateReply } from "@/app/(buyer)/rfq/[id]/exceptions/clarify/actions";

export interface DraftView {
  id: string;
  subject: string;
  body: string;
  status: "draft" | "approved" | "sent_stub";
  generated_by: "llm" | "template" | "buyer";
  guard: { fallback_reason?: string | null; from_cache?: boolean; leaks?: unknown[] } | null;
  exception_ids: string[];
  created_at: string;
  approved_at: string | null;
  sent_at: string | null;
}

const BY = { llm: "Written by Claude", template: "Built from the template", buyer: "Edited by you" } as const;

export function ClarifyEditor({ rfqCode, vendorId, draft, openCount, replies }: { rfqCode: string; vendorId: string; draft: DraftView | null; openCount: number; replies: string[] }) {
  const [subject, setSubject] = useState(draft?.subject ?? "");
  const [body, setBody] = useState(draft?.body ?? "");
  const [reply, setReply] = useState("");
  const [msg, setMsg] = useState<{ tone: "ok" | "err"; text: string } | null>(null);
  const [pending, start] = useTransition();
  const dirty = !!draft && (subject !== draft.subject || body !== draft.body);
  const sent = draft?.status === "sent_stub";

  const run = (fn: () => Promise<{ ok: boolean; error?: string; note?: string }>) =>
    start(async () => {
      setMsg(null);
      const r = await fn();
      setMsg(r.ok ? (r.note ? { tone: "ok", text: r.note } : null) : { tone: "err", text: r.error ?? "Failed" });
    });

  if (!draft)
    return (
      <div className="space-y-3">
        <p className="text-sm text-muted">{openCount ? `${openCount} open questions for this vendor. Draft an email from them.` : "Nothing open for this vendor."}</p>
        {openCount > 0 && (
          <div className="flex gap-2">
            <Button disabled={pending} onClick={() => run(() => draftClarification(rfqCode, vendorId, true))}>{pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />} Draft with Claude</Button>
            <Button variant="outline" disabled={pending} onClick={() => run(() => draftClarification(rfqCode, vendorId, false))}><FileText className="h-4 w-4" /> Use template</Button>
          </div>
        )}
        {msg && <p className={msg.tone === "err" ? "text-sm text-danger" : "text-sm text-success"}>{msg.text}</p>}
      </div>
    );

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="rounded-full bg-brand-soft px-2 py-0.5 font-medium text-brand">{BY[draft.generated_by]}{draft.guard?.from_cache ? " (cached)" : ""}</span>
        <span className="inline-flex items-center gap-1 rounded-full bg-success-soft px-2 py-0.5 font-medium text-success"><ShieldCheck className="h-3 w-3" /> No other vendor&apos;s names or prices</span>
        <span className="text-muted">{draft.exception_ids.length} exceptions covered</span>
        {draft.guard?.fallback_reason && draft.generated_by === "template" && <span className="text-warning">{draft.guard.fallback_reason}</span>}
      </div>
      <label className="block text-xs font-medium text-muted">Subject
        <input value={subject} disabled={sent} onChange={(e) => setSubject(e.target.value)} className="mt-1 w-full rounded-input border border-line px-3 py-2 text-sm text-ink disabled:bg-page" />
      </label>
      <label className="block text-xs font-medium text-muted">Body
        <textarea value={body} disabled={sent} onChange={(e) => setBody(e.target.value)} rows={18} className="mt-1 w-full rounded-input border border-line px-3 py-2 font-mono text-[13px] leading-relaxed text-ink disabled:bg-page" />
      </label>
      {!sent && (
        <div className="flex flex-wrap gap-2">
          {dirty && <Button variant="outline" disabled={pending} onClick={() => run(() => saveDraft(rfqCode, draft.id, subject, body))}>Save edits</Button>}
          {!dirty && draft.status === "draft" && <Button disabled={pending} onClick={() => run(() => approveDraft(rfqCode, draft.id))}><Check className="h-4 w-4" /> Approve</Button>}
          {!dirty && draft.status === "approved" && <Button variant="success" disabled={pending} onClick={() => run(() => sendDraft(rfqCode, draft.id))}><Send className="h-4 w-4" /> Send (stub)</Button>}
          <Button variant="ghost" disabled={pending} onClick={() => run(() => draftClarification(rfqCode, vendorId, true))}><Sparkles className="h-4 w-4" /> Redraft</Button>
          {pending && <Loader2 className="h-4 w-4 animate-spin self-center text-muted" />}
        </div>
      )}
      {sent && <p className="text-sm text-success">Logged as sent {draft.sent_at ? new Date(draft.sent_at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }) : ""}. Nothing left the app (stub). The questions are marked &quot;asked&quot;.</p>}
      {msg && <p className={msg.tone === "err" ? "text-sm text-danger" : "text-sm text-success"}>{msg.text}</p>}

      {sent && (
        <div className="mt-4 rounded-card border border-line bg-page p-4">
          <div className="mb-1 flex items-center gap-2 text-sm font-semibold"><Inbox className="h-4 w-4 text-brand" /> Simulate vendor reply</div>
          <p className="mb-2 text-xs text-muted">Paste what the vendor sent back. It is saved as their next file version and read by the same extraction as every other file. Answered questions clear on recompute.</p>
          <textarea value={reply} onChange={(e) => setReply(e.target.value)} rows={6} placeholder="Paste the vendor's reply here, as they wrote it." className="w-full rounded-input border border-line bg-white px-3 py-2 text-sm" />
          <div className="mt-2 flex items-center gap-2">
            <Button size="sm" disabled={pending || reply.trim().length < 10} onClick={() => run(() => simulateReply(rfqCode, draft.id, reply))}>{pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Inbox className="h-4 w-4" />} Ingest as next version</Button>
            {replies.length > 0 && <span className="text-xs text-muted">Received: {replies.join(", ")}</span>}
          </div>
        </div>
      )}
    </div>
  );
}
