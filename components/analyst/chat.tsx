"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Loader2, MessageSquare, Plus, SendHorizontal, Sparkles } from "lucide-react";
import { Card } from "@/components/ui/card";
import { AnswerView } from "./answer";
import type { AnalystAnswer } from "@/lib/analyst/run";
import type { ChatSummary } from "@/lib/server/analyst";
import { formatDayIST } from "@/lib/format";
import { cn } from "@/lib/utils";

/** Starter questions: each works on its own, with no earlier answer to build on. */
export const DEMO_QUESTIONS = [
  { tag: "Status", tone: "bg-brand-soft text-brand", text: "Which RFQs are open, who has replied, and what needs my attention?" },
  { tag: "Quality", tone: "bg-success-soft text-success", text: "Which vendors cleared the quality questionnaire, and why did the others fail?" },
  { tag: "Award", tone: "bg-brand-soft text-brand", text: "Cheapest per line among vendors who cleared quality: total and saving vs last PO?" },
  { tag: "Gaps", tone: "bg-warning-soft text-warning", text: "Which lines have no qualified quote?" },
];

type Pair = { question: string; answer: AnalystAnswer | null; error?: string };

export function AnalystChat({ rfqCode, conversationId: initialId, initial, chats }: { rfqCode: string | null; conversationId: string; initial: Pair[]; chats: ChatSummary[] }) {
  const router = useRouter();
  const conversationId = initialId;
  const [pairs, setPairs] = useState<Pair[]>(initial);
  const [input, setInput] = useState("");
  const [status, setStatus] = useState<string | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const busy = status !== null;

  useEffect(() => {
    end.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [pairs.length, status]);

  async function ask(q: string) {
    const question = q.trim();
    if (!question || busy) return;
    setInput("");
    setPairs((p) => [...p, { question, answer: null }]);
    setStatus("Starting");
    const setLast = (patch: Partial<Pair>) => setPairs((p) => p.map((x, i) => (i === p.length - 1 ? { ...x, ...patch } : x)));
    try {
      const res = await fetch("/api/analyst", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ rfqCode, conversationId, question }) });
      if (!res.ok || !res.body) {
        const j = await res.json().catch(() => ({}));
        setLast({ error: j.error ?? `Request failed (${res.status})` });
        return;
      }
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        const lines = buf.split("\n");
        buf = lines.pop() ?? "";
        for (const l of lines.filter(Boolean)) {
          const e = JSON.parse(l);
          if (e.type === "status") setStatus(e.text);
          if (e.type === "answer") setLast({ answer: e.answer });
          if (e.type === "error") setLast({ error: e.error });
        }
      }
    } catch (e) {
      setLast({ error: e instanceof Error ? e.message : "Network error" });
    } finally {
      setStatus(null);
      router.replace(`/analyst?c=${conversationId}${rfqCode ? `&rfq=${encodeURIComponent(rfqCode)}` : ""}`, { scroll: false });
    }
  }

  const empty = pairs.length === 0;
  return (
    <div className="-mx-6 -my-6 flex min-h-[calc(100vh-64px)]">
      <aside className="hidden w-64 shrink-0 flex-col border-r border-line bg-white lg:flex">
        <div className="p-3">
          <Link href={rfqCode ? `/analyst?rfq=${encodeURIComponent(rfqCode)}` : "/analyst"} className={cn("flex w-full items-center justify-center gap-1.5 rounded-input border border-line px-3 py-2 text-sm font-medium text-brand hover:bg-brand-soft", busy && "pointer-events-none opacity-50")}>
            <Plus className="h-4 w-4" /> New chat
          </Link>
        </div>
        <div className="px-4 pb-1 text-[11px] font-semibold uppercase tracking-wide text-muted">Previous chats</div>
        <nav className="flex-1 overflow-y-auto px-2 pb-3">
          {chats.length === 0 && <p className="px-2 py-2 text-xs text-muted">No earlier chats yet.</p>}
          {chats.map((c) => (
            <Link key={c.id} href={`/analyst?c=${c.id}`} title={c.title}
              className={cn("block rounded-input px-2 py-2 hover:bg-page", c.id === conversationId && "bg-brand-soft text-brand", busy && "pointer-events-none")}>
              <div className="flex items-start gap-1.5 text-sm"><MessageSquare className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted" /><span className="line-clamp-2">{c.title}</span></div>
              <div className="mt-0.5 pl-5 text-[11px] text-muted">{formatDayIST(c.at)}{c.questions > 1 ? ` · ${c.questions} questions` : ""}{c.focus ? ` · ${c.focus}` : ""}</div>
            </Link>
          ))}
        </nav>
      </aside>
    <div className="assistant-wash flex min-w-0 flex-1 flex-col items-center px-6 pb-6 pt-8">
      <div className="flex w-full max-w-3xl items-center justify-between">
        <div className="text-xs text-muted">All RFQs, items and vendors{rfqCode ? ` · opened from ${rfqCode}` : ""}</div>
        {!empty && (
          <Link href={rfqCode ? `/analyst?rfq=${encodeURIComponent(rfqCode)}` : "/analyst"} className={cn("inline-flex items-center gap-1 rounded-input px-2 py-1 text-xs font-medium text-brand hover:bg-brand-soft lg:hidden", busy && "pointer-events-none opacity-50")}>
            <Plus className="h-3.5 w-3.5" /> New chat
          </Link>
        )}
      </div>

      {empty ? (
        <>
          <div className="mt-10 flex h-12 w-12 items-center justify-center rounded-full bg-brand text-white">
            <Sparkles className="h-6 w-6" />
          </div>
          <h1 className="mt-4 text-3xl font-semibold">Hello Ananya, how can I help today?</h1>
          <p className="mt-2 text-sm text-muted">Analyst answers across every RFQ, the item master, vendors and purchase history, and shows how every number was calculated.</p>
          <div className="mt-8 grid w-full max-w-3xl grid-cols-1 gap-3 sm:grid-cols-2">
            {DEMO_QUESTIONS.map((p, i) => (
              <Card key={i} onClick={() => ask(p.text)} className="cursor-pointer p-4 transition-colors hover:border-brand">
                <span className={cn("rounded-full px-2.5 py-0.5 text-xs font-medium", p.tone)}>{p.tag}</span>
                <p className="mt-3 text-sm text-ink">{p.text}</p>
              </Card>
            ))}
          </div>
        </>
      ) : (
        <div className="w-full max-w-3xl flex-1 space-y-6 py-4">
          {pairs.map((p, i) => (
            <div key={i} className="space-y-3">
              <div className="flex justify-end">
                <div className="max-w-[80%] rounded-card bg-brand px-4 py-2.5 text-sm text-white">{p.question}</div>
              </div>
              <div className="flex gap-3">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand text-white">
                  <Sparkles className="h-4 w-4" />
                </div>
                <Card className="min-w-0 flex-1 p-4">
                  {p.answer ? (
                    <AnswerView answer={p.answer} />
                  ) : p.error ? (
                    <p className="text-sm text-danger">{p.error}</p>
                  ) : (
                    <div className="flex items-center gap-2 text-sm text-muted">
                      <Loader2 className="h-4 w-4 animate-spin" /> {status ?? "Working"}
                    </div>
                  )}
                </Card>
              </div>
            </div>
          ))}
          {!busy && (
            <div className="flex flex-wrap gap-2 pl-11">
              {DEMO_QUESTIONS.filter((d) => !pairs.some((p) => p.question === d.text)).slice(0, 3).map((d, i) => (
                <button key={i} onClick={() => ask(d.text)} className="rounded-full border border-line bg-white px-3 py-1 text-xs text-muted hover:border-brand hover:text-brand">
                  {d.text}
                </button>
              ))}
            </div>
          )}
          <div ref={end} />
        </div>
      )}

      <form
        className="sticky bottom-0 mt-auto w-full max-w-3xl bg-gradient-to-t from-page via-page to-transparent pb-4 pt-6"
        onSubmit={(e) => {
          e.preventDefault();
          ask(input);
        }}
      >
        <div className="flex items-center gap-3 rounded-card border border-line bg-white px-4 py-3 shadow-sm">
          <input value={input} onChange={(e) => setInput(e.target.value)} disabled={busy} placeholder="Ask about any RFQ, item or vendor..." className="flex-1 bg-transparent text-sm outline-none placeholder:text-muted" />
          <button type="submit" disabled={busy || !input.trim()} className="flex h-9 w-9 items-center justify-center rounded-full bg-brand text-white disabled:opacity-50" aria-label="Send">
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <SendHorizontal className="h-4 w-4" />}
          </button>
        </div>
        <p className="mt-2 text-center text-xs text-muted">Numbers come from tools over your stored quotes; the model only explains them.</p>
      </form>
    </div>
    </div>
  );
}
