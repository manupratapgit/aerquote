"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, FileText, Loader2, Paperclip, Send, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { tooLarge } from "@/lib/upload-limit";
import { sellerReply } from "@/app/(seller)/sell/[token]/actions";

export function SellerReply({ token, rfqCode }: { token: string; rfqCode: string }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [text, setText] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [drag, setDrag] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();

  const submit = () =>
    start(async () => {
      setMsg(null);
      const big = tooLarge(file);
      if (big) return setMsg({ ok: false, text: big });
      const fd = new FormData();
      fd.set("text", text);
      if (file) fd.set("file", file);
      const r = await sellerReply(token, rfqCode, fd);
      setMsg({ ok: r.ok, text: r.message });
      if (r.ok) {
        setText("");
        setFile(null);
      }
      router.refresh();
    });

  return (
    <div className="space-y-3">
      <textarea value={text} onChange={(e) => setText(e.target.value)} rows={5} placeholder="Type your answer, or paste your price list..." className="w-full rounded-input border border-line px-3 py-2 text-sm" />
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
          <span className="text-muted">Drop any file here, or click to choose</span>
        )}
        <input ref={input} type="file" className="hidden" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
      </div>
      <div className="flex justify-end">
        <Button onClick={submit} disabled={pending || (!text.trim() && !file)}>{pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} {pending ? "Sending..." : "Send reply"}</Button>
      </div>
      {msg && (
        <p className={`flex items-start gap-1.5 text-sm ${msg.ok ? "text-success" : "text-warning"}`}>
          {msg.ok && <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />} {msg.text}
        </p>
      )}
    </div>
  );
}
