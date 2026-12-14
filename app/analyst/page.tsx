import { Mic, Paperclip, SendHorizontal, Sparkles } from "lucide-react";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";

const prompts = [
  { tag: "Compare", tone: "bg-info-soft text-info", text: "Which vendors cleared the quality questionnaire, and why did the others fail?" },
  { tag: "Scenario", tone: "bg-brand-soft text-brand", text: "Split it: cheapest per line among qualified vendors. Total and saving vs last PO?" },
  { tag: "Gaps", tone: "bg-warning-soft text-warning", text: "Which lines have no qualified quote?" },
  { tag: "Export", tone: "bg-success-soft text-success", text: "Draft the award note for Vikram and export the comparison." },
];

export default function AnalystPage() {
  return (
    <div className="assistant-wash -mx-6 -my-6 flex min-h-[calc(100vh-64px)] flex-col items-center px-6 pb-10 pt-20">
      <div className="flex h-12 w-12 items-center justify-center rounded-full bg-brand text-white">
        <Sparkles className="h-6 w-6" />
      </div>
      <h1 className="mt-4 text-3xl font-semibold">Hello Ananya, how can I help today?</h1>
      <p className="mt-2 text-sm text-muted">Analyst answers from your RFQ data only, and shows how every number was calculated.</p>
      <div className="mt-8 grid w-full max-w-3xl grid-cols-1 gap-3 sm:grid-cols-2">
        {prompts.map((p) => (
          <Card key={p.tag} className="cursor-pointer p-4 transition-colors hover:border-brand">
            <span className={cn("rounded-full px-2.5 py-0.5 text-xs font-medium", p.tone)}>{p.tag}</span>
            <p className="mt-3 text-sm text-ink">{p.text}</p>
          </Card>
        ))}
      </div>
      <div className="mt-auto w-full max-w-3xl pt-10">
        <div className="flex items-center gap-3 rounded-card border border-line bg-white px-4 py-3 shadow-sm">
          <Paperclip className="h-5 w-5 text-muted" />
          <input disabled placeholder="What's on your mind..." className="flex-1 bg-transparent text-sm outline-none placeholder:text-muted" />
          <Mic className="h-5 w-5 text-muted" />
          <button disabled className="flex h-9 w-9 items-center justify-center rounded-full bg-brand text-white opacity-50">
            <SendHorizontal className="h-4 w-4" />
          </button>
        </div>
        <p className="mt-2 text-center text-xs text-muted">Chat is enabled in Phase 4.</p>
      </div>
    </div>
  );
}
