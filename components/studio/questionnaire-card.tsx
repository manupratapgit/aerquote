"use client";

import { useState } from "react";
import { ArrowDown, ArrowUp, ClipboardList, Pencil, Plus, Sparkles, Trash2, TriangleAlert, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { GradientCard, IconTile } from "@/components/ui/card";
import {
  addCustomQuestion, addQuestions, editQuestion, fromLibrary, moveQuestion, removeQuestion, staleQuestions, suggestQuestions,
  type LibraryQuestion, type MasterItem, type QType, type QuestionInput, type StudioQuestion, type StudioState,
} from "@/lib/studio/studio";

const TYPE_LABEL: Record<QType, string> = { yes_no: "Yes / No", number: "Number", text: "Text", file: "Document" };

function gateText(q: Pick<StudioQuestion, "type" | "is_gate" | "gate_rule">): string | null {
  if (!q.is_gate) return null;
  if (q.type === "file") return "Gate: document required";
  return `Gate: qualifies on "${q.gate_rule?.expect ?? "?"}"`;
}

/** Text, answer type and gate settings; used for a new question and for editing one. */
function QuestionForm({ initial, submitLabel, onSubmit, onCancel }: { initial: QuestionInput; submitLabel: string; onSubmit: (q: QuestionInput) => string | null; onCancel?: () => void }) {
  const [q, setQ] = useState<QuestionInput>(initial);
  const [err, setErr] = useState<string | null>(null);
  const canGate = q.type === "yes_no" || q.type === "file";
  return (
    <div className="space-y-2 rounded-input border border-line bg-white p-3">
      <input value={q.text} onChange={(e) => setQ({ ...q, text: e.target.value })} placeholder="Write the question, e.g. Do you hold stock in Pune?" className="w-full rounded-input border border-line px-3 py-2 text-sm" />
      <div className="flex flex-wrap items-center gap-3 text-xs">
        <label className="flex items-center gap-1.5">Answer
          <select value={q.type} onChange={(e) => { const type = e.target.value as QType; setQ({ ...q, type, is_gate: type === "yes_no" || type === "file" ? q.is_gate : false }); }} className="rounded-input border border-line px-2 py-1">
            {(Object.keys(TYPE_LABEL) as QType[]).map((t) => <option key={t} value={t}>{TYPE_LABEL[t]}</option>)}
          </select>
        </label>
        <label className={`flex items-center gap-1.5 ${canGate ? "" : "text-muted"}`} title={canGate ? "" : "Only yes/no and document questions can be gates"}>
          <input type="checkbox" disabled={!canGate} checked={q.is_gate} onChange={(e) => setQ({ ...q, is_gate: e.target.checked })} className="accent-[var(--color-brand)]" /> Gate (decides who qualifies)
        </label>
        {q.is_gate && q.type === "yes_no" && (
          <label className="flex items-center gap-1.5">Qualifies on
            <select value={q.expect ?? ""} onChange={(e) => setQ({ ...q, expect: (e.target.value || null) as "yes" | "no" | null })} className="rounded-input border border-line px-2 py-1">
              <option value="">choose</option><option value="yes">Yes</option><option value="no">No</option>
            </select>
          </label>
        )}
        {q.is_gate && q.type === "file" && <span className="text-muted">Document required to qualify</span>}
        <div className="ml-auto flex gap-2">
          {onCancel && <Button size="sm" variant="ghost" onClick={onCancel}><X className="h-3.5 w-3.5" /> Cancel</Button>}
          <Button size="sm" onClick={() => { const e = onSubmit(q); setErr(e); if (!e && !onCancel) setQ(initial); }}>{submitLabel}</Button>
        </div>
      </div>
      {err && <p className="text-xs text-danger">{err}</p>}
    </div>
  );
}

export function QuestionnaireCard({ s, master, library, edit }: { s: StudioState; master: MasterItem[]; library: LibraryQuestion[]; edit: (fn: (st: StudioState) => StudioState) => void }) {
  const [editing, setEditing] = useState<number | null>(null);
  const [adding, setAdding] = useState(false);
  const suggested = suggestQuestions(s.lines, master, library, s.questionnaire);
  const stale = new Map(staleQuestions(s, master).map((x) => [x.q_no, x.note]));
  const markDone = (st: StudioState) => (st.intake_done.includes("questionnaire") ? st : { ...st, intake_done: [...st.intake_done, "questionnaire"] });
  const run = (fn: (st: StudioState) => { state: StudioState; rejected: string[] }) => {
    const r = fn(s);
    if (r.rejected.length) return r.rejected.join(" ");
    edit(() => markDone(r.state));
    return null;
  };

  return (
    <GradientCard
      title={<span>Questionnaire <span className="ml-1 text-xs font-normal text-muted">{s.questionnaire.length} questions · {s.questionnaire.filter((q) => q.is_gate).length} gates · optional</span></span>}
      icon={<IconTile><ClipboardList className="h-5 w-5" /></IconTile>}
    >
      {s.questionnaire.length === 0 && <p className="mb-3 text-sm text-muted">No questions yet. Without a questionnaire every vendor is treated as qualified. Add suggested questions for these items, or write your own.</p>}

      <ol className="space-y-1.5 text-sm">
        {s.questionnaire.map((q, i) => (
          <li key={`${q.q_no}-${q.text}`} className="rounded-input">
            {editing === q.q_no ? (
              <QuestionForm
                initial={{ text: q.text, type: q.type, is_gate: q.is_gate, expect: (q.gate_rule?.expect as "yes" | "no" | undefined) ?? null }}
                submitLabel="Save"
                onCancel={() => setEditing(null)}
                onSubmit={(v) => { const e = run((st) => editQuestion(st, q.q_no, v)); if (!e) setEditing(null); return e; }}
              />
            ) : (
              <div className="group flex items-start gap-2 py-1">
                <span className="w-7 shrink-0 text-muted">Q{q.q_no}</span>
                <div className="min-w-0 flex-1">
                  <div>{q.text}</div>
                  <div className="mt-0.5 flex flex-wrap gap-2 text-[11px] text-muted">
                    <span>{TYPE_LABEL[q.type]}</span>
                    {gateText(q) && <span className="rounded-full bg-brand-soft px-2 font-semibold text-brand">{gateText(q)}</span>}
                    {q.applies_to_category?.length ? <span>{q.applies_to_category.join(", ")}</span> : null}
                  </div>
                  {stale.has(q.q_no) && (
                    <div className="mt-1 flex items-center gap-2 text-xs text-warning">
                      <TriangleAlert className="h-3.5 w-3.5" /> {stale.get(q.q_no)}
                      <button onClick={() => edit((st) => removeQuestion(st, q.q_no).state)} className="font-medium underline">Remove</button>
                    </div>
                  )}
                </div>
                <div className="flex shrink-0 items-center gap-0.5 text-muted">
                  <button aria-label={`Move question ${q.q_no} up`} disabled={i === 0} onClick={() => edit((st) => moveQuestion(st, q.q_no, "up"))} className="p-1 hover:text-ink disabled:opacity-30"><ArrowUp className="h-3.5 w-3.5" /></button>
                  <button aria-label={`Move question ${q.q_no} down`} disabled={i === s.questionnaire.length - 1} onClick={() => edit((st) => moveQuestion(st, q.q_no, "down"))} className="p-1 hover:text-ink disabled:opacity-30"><ArrowDown className="h-3.5 w-3.5" /></button>
                  <button aria-label={`Edit question ${q.q_no}`} onClick={() => setEditing(q.q_no)} className="p-1 hover:text-brand"><Pencil className="h-3.5 w-3.5" /></button>
                  <button aria-label={`Delete question ${q.q_no}`} onClick={() => edit((st) => removeQuestion(st, q.q_no).state)} className="p-1 hover:text-danger"><Trash2 className="h-3.5 w-3.5" /></button>
                </div>
              </div>
            )}
          </li>
        ))}
      </ol>

      {adding ? (
        <div className="mt-3">
          <QuestionForm initial={{ text: "", type: "yes_no", is_gate: false, expect: null }} submitLabel="Add question" onCancel={() => setAdding(false)}
            onSubmit={(v) => { const e = run((st) => addCustomQuestion(st, v)); if (!e) setAdding(false); return e; }} />
        </div>
      ) : (
        <button onClick={() => setAdding(true)} className="mt-3 inline-flex items-center gap-1.5 text-sm font-medium text-brand hover:underline"><Plus className="h-4 w-4" /> Write a custom question</button>
      )}

      {suggested.length > 0 && (
        <div className="mt-4 rounded-input bg-page p-3">
          <div className="mb-2 flex items-center gap-2 text-sm font-semibold">
            <Sparkles className="h-4 w-4 text-brand" /> Suggested for this RFQ <span className="text-xs font-normal text-muted">from the question library, by the categories of the lines</span>
            <button onClick={() => edit((st) => markDone(addQuestions(st, suggested.map((q) => fromLibrary(q)))))} className="ml-auto text-xs font-medium text-brand hover:underline">Add all suggested ({suggested.length})</button>
          </div>
          <ul className="space-y-1">
            {suggested.map((q) => (
              <li key={q.key} className="flex items-start gap-2 text-sm">
                <button aria-label={`Add: ${q.text}`} onClick={() => edit((st) => markDone(addQuestions(st, [fromLibrary(q)])))} className="mt-0.5 rounded-full border border-line bg-white p-0.5 text-brand hover:border-brand"><Plus className="h-3 w-3" /></button>
                <span className="flex-1">{q.text}</span>
                <span className="shrink-0 text-[11px] text-muted">{q.categories?.join(", ") ?? "All categories"}{q.is_gate ? " · gate" : ""}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {Object.keys(s.terms).length > 0 && (
        <div className="mt-4 rounded-input bg-page p-3 text-xs">
          <div className="mb-1 font-semibold">Terms</div>
          <ul className="space-y-0.5 text-muted">{Object.entries(s.terms).map(([k, v]) => <li key={k}><span className="text-ink">{k.replace(/_/g, " ")}:</span> {String(v)}</li>)}</ul>
        </div>
      )}
    </GradientCard>
  );
}
