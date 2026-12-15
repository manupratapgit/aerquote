"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2, Plus, SendHorizontal, Sparkles } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { AnswerView } from "./answer";
import type { AnalystAnswer } from "@/lib/analyst/run";
import { cn } from "@/lib/utils";

export const DEMO_QUESTIONS = [
  { tag: "Quality", tone: "bg-success-soft text-success", text: "Which vendors cleared the quality questionnaire, and why did the others fail?" },
  { tag: "Scenario", tone: "bg-brand-soft text-brand", text: "Split it: cheapest per line, only among vendors who cleared quality. Total and saving vs last PO?" },
  { tag: "Scenario", tone: "bg-brand-soft text-brand", text: "Same, but no vendor gets more than 50% of the value." },
  { tag: "Sensitivity", tone: "bg-info-soft text-info", text: "What changes if the USD rate moves 3%?" },
  { tag: "Gaps", tone: "bg-warning-soft text-warning", text: "Which lines have no qualified quote?" },
  { tag: "Chart", tone: "bg-info-soft text-info", text: "Landed cost for the top 2 single-vendor options, as a chart." },
  { tag: "Trend", tone: "bg-brand-soft text-brand", text: "How much are we saving this quarter vs last quarter in this category, and what does it do to margin and risk?" },
  { tag: "Risk", tone: "bg-warning-soft text-warning", text: "What assumptions is this recommendation sensitive to?" },
  { tag: "Lookup", tone: "bg-neutral-soft text-muted", text: "What did Shree Ganesh quote for the MCB line?" },
  { tag: "Export", tone: "bg-success-soft text-success", text: "Draft the award note for Vikram and export the comparison." },
];

type Pair = { question: string; answer: AnalystAnswer | null; error?: string };

export function AnalystChat({ rfqCode, conversationId: initialId, initial }: { rfqCode: string | null; conversationId: string; initial: Pair[] }) {
  const [conversationId, setConversationId] = useState(initialId);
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
    }
  }

  const empty = pairs.length === 0;
  return (
    <div className="assistant-wash -mx-6 -my-6 flex min-h-[calc(100vh-64px)] flex-col items-center px-6 pb-6 pt-8">
      <div className="flex w-full max-w-3xl items-center justify-between">
        <div className="text-xs text-muted">All RFQs, items and vendors{rfqCode ? ` · opened from ${rfqCode}` : ""}</div>
        {!empty && (
          <Button variant="ghost" size="sm" disabled={busy} onClick={() => { setConversationId(crypto.randomUUID()); setPairs([]); }}>
            <Plus className="h-3.5 w-3.5" /> New chat
          </Button>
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
  );
}
