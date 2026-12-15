"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, FileText, Loader2, Paperclip, Save, Send, TriangleAlert, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { tooLarge } from "@/lib/upload-limit";
import { requiredBlank, type SellAnswer } from "@/lib/sell/questionnaire";
import { saveQuestionnaire, sendQuotation } from "@/app/(seller)/sell/[token]/actions";
import { SellerQuestionnaire, type QuestionnaireData } from "./questionnaire";

/**
 * Everything the vendor sends on AerSell, with one send: the questionnaire answers and the quotation (a file and/or
 * a message). Save draft keeps unfinished answers here; the per-question Confirm buttons stay one click.
 */
export function SendQuotation({ token, rfqCode, questionnaire, open }: { token: string; rfqCode: string; questionnaire: QuestionnaireData; open: boolean }) {
  const router = useRouter();
  const qs = questionnaire.questions;
  const withForm = qs.length > 0 && questionnaire.editable;
  const [answers, setAnswers] = useState<Record<string, SellAnswer>>(() => Object.fromEntries(qs.map((q) => [q.id, q.answer])));
  const [qFiles, setQFiles] = useState<Record<string, File | null>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [text, setText] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [drag, setDrag] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const input = useRef<HTMLInputElement>(null);

  const formData = (withAnswers: boolean) => {
    const fd = new FormData();
    if (withAnswers) {
      fd.set("answers", JSON.stringify(answers));
      for (const [id, f] of Object.entries(qFiles)) if (f) fd.set(`file_${id}`, f);
    }
    return fd;
  };
  const tooBig = (fs: (File | null)[]) => fs.map((f) => tooLarge(f)).find(Boolean) ?? null;
  const after = (r: { ok: boolean; message: string; errors?: Record<string, string> }, clearQuote: boolean) => {
    setErrors(r.errors ?? {});
    setMsg({ ok: r.ok, text: r.message });
    if (r.ok) {
      setQFiles({});
      if (clearQuote) {
        setText("");
        setFile(null);
      }
    }
    router.refresh();
  };

  const confirm = (ids: string[]) =>
    start(async () => {
      setMsg(null);
      const fd = formData(true);
      fd.set("only", JSON.stringify(ids));
      after(await saveQuestionnaire(token, rfqCode, "submit", fd), false);
    });
  const saveDraft = () =>
    start(async () => {
      setMsg(null);
      const big = tooBig(Object.values(qFiles));
      if (big) return setMsg({ ok: false, text: big });
      after(await saveQuestionnaire(token, rfqCode, "save", formData(true)), false);
    });
  const send = () =>
    start(async () => {
      setMsg(null);
      const big = tooBig([...Object.values(qFiles), file]);
      if (big) return setMsg({ ok: false, text: big });
      const fd = formData(withForm);
      if (open) {
        fd.set("text", text);
        if (file) fd.set("file", file);
      }
      after(await sendQuotation(token, rfqCode, fd), true);
    });

  const hasQuote = !!text.trim() || !!file;
  const blank = withForm ? requiredBlank(qs, answers) : [];
  if (!withForm && !open) return <SellerQuestionnaire {...questionnaire} answers={answers} set={() => {}} files={qFiles} setFile={() => {}} errors={errors} pending={pending} onConfirm={() => {}} />;

  return (
    <>
      <SellerQuestionnaire
        {...questionnaire}
        answers={answers}
        set={(id, patch) => setAnswers((a) => ({ ...a, [id]: { ...a[id], ...patch } }))}
        files={qFiles}
        setFile={(id, f) => setQFiles((x) => ({ ...x, [id]: f }))}
        errors={errors}
        pending={pending}
        onConfirm={confirm}
      />

      <Card className="space-y-3 p-5">
        {open && (
          <>
            <div>
              <div className="text-[15px] font-semibold">Your quotation</div>
              <p className="text-xs text-muted">Attach your quote as it is (a sheet, a PDF or a photo of your rate card), or type it. Send again any time before the due date to revise it.</p>
            </div>
            <textarea value={text} onChange={(e) => setText(e.target.value)} disabled={pending} rows={4} placeholder="Type your prices or a message to the buyer..." className="w-full rounded-input border border-line px-3 py-2 text-sm" />
            <div
              onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
              onDragLeave={() => setDrag(false)}
              onDrop={(e) => { e.preventDefault(); setDrag(false); const f = e.dataTransfer.files[0]; if (f) setFile(f); }}
              onClick={() => input.current?.click()}
              className={`flex cursor-pointer items-center gap-2 rounded-input border border-dashed px-3 py-3 text-sm ${drag ? "border-brand bg-brand-soft" : "border-line"}`}
            >
              <Paperclip className="h-4 w-4 text-muted" />
              {file ? (
                <span className="flex items-center gap-1.5"><FileText className="h-4 w-4 text-brand" />{file.name}
                  <button onClick={(e) => { e.stopPropagation(); setFile(null); }} className="text-muted hover:text-ink" aria-label="Remove file"><X className="h-3.5 w-3.5" /></button>
                </span>
              ) : (
                <span className="text-muted">Drop your quotation file here, or click to choose</span>
              )}
              <input ref={input} type="file" className="hidden" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            </div>
          </>
        )}

        <div className="flex flex-wrap items-center gap-3 border-t border-line pt-3">
          {(blank.length > 0 || (open && !hasQuote)) && (
            <ul className="w-full space-y-0.5 text-xs text-warning">
              {open && !hasQuote && <li className="flex items-center gap-1.5"><TriangleAlert className="h-3.5 w-3.5 shrink-0" />No quotation file or message added{withForm ? "; only your questionnaire answers will be sent" : ""}.</li>}
              {blank.length > 0 && <li className="flex items-center gap-1.5"><TriangleAlert className="h-3.5 w-3.5 shrink-0" />{blank.length} question{blank.length === 1 ? "" : "s"} required to qualify left blank ({blank.map((n) => `Q${n}`).join(", ")}). You can still send.</li>}
            </ul>
          )}
          <Button disabled={pending || (!withForm && !hasQuote)} onClick={send}>
            {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} {pending ? "Sending..." : open ? "Send quotation" : "Send answers"}
          </Button>
          {withForm && (
            <button type="button" disabled={pending} onClick={saveDraft} className="inline-flex items-center gap-1.5 text-sm font-medium text-brand hover:underline disabled:opacity-50"><Save className="h-4 w-4" /> Save draft</button>
          )}
          <span className="flex-1 text-xs text-muted">
            {open && withForm ? "Sends your quotation and your questionnaire answers to the buyer together. " : ""}
            {withForm ? "Save draft only keeps unfinished answers here." : ""}
          </span>
        </div>
        {msg && (
          <p className={`flex items-start gap-1.5 text-sm ${msg.ok ? "text-success" : "text-danger"}`}>
            {msg.ok && <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />} {msg.text}
          </p>
        )}
      </Card>
    </>
  );
}
