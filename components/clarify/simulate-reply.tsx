"use client";

import { useRef, useState, useTransition } from "react";
import { FileText, Inbox, Loader2, Mail, MessageCircle, Paperclip, Sparkles, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { tooLarge } from "@/lib/upload-limit";
import { sampleReply, simulateReply } from "@/app/(buyer)/rfq/[id]/exceptions/clarify/actions";

export interface VendorOption {
  id: string;
  short_code: string;
  name: string;
}

/** Buyer-side stand-in for the vendor answering: paste text, drop a file, or use the pre-written sample. */
export function SimulateReply({ rfqCode, draftId, vendorId, vendors, replies }: { rfqCode: string; draftId: string; vendorId: string; vendors: VendorOption[]; replies: string[] }) {
  const [open, setOpen] = useState(false);
  const [vendor, setVendor] = useState(vendorId);
  const [channel, setChannel] = useState<"email" | "whatsapp">("email");
  const [text, setText] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [sample, setSample] = useState<string | null>(null);
  const [drag, setDrag] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const input = useRef<HTMLInputElement>(null);
  const short = vendors.find((v) => v.id === vendor)?.short_code ?? "";

  const useSample = () =>
    start(async () => {
      setMsg(null);
      const s = await sampleReply(short);
      if (!s) return setMsg({ ok: false, text: `No sample reply for ${short} in data/demo/replies.` });
      if (s.kind === "text") {
        setText(s.text);
        setSample(null);
      } else {
        setSample(s.file);
        setFile(null);
      }
    });

  const submit = () =>
    start(async () => {
      setMsg(null);
      const big = tooLarge(file);
      if (big) return setMsg({ ok: false, text: big });
      const fd = new FormData();
      fd.set("vendor_id", vendor);
      fd.set("channel", channel);
      fd.set("text", text);
      if (file) fd.set("file", file);
      if (sample) fd.set("sample", sample);
      const r = await simulateReply(rfqCode, draftId, fd);
      setMsg(r.ok ? { ok: true, text: r.note ?? "Reply ingested." } : { ok: false, text: r.error });
      if (r.ok) {
        setText("");
        setFile(null);
        setSample(null);
      }
    });

  if (!open)
    return (
      <div className="mt-4 flex items-center gap-3">
        <Button variant="outline" onClick={() => setOpen(true)}><Inbox className="h-4 w-4" /> Simulate vendor reply</Button>
        {replies.length > 0 && <span className="text-xs text-muted">Received: {replies.join(", ")}</span>}
      </div>
    );

  const hasInput = text.trim().length > 0 || !!file || !!sample;
  return (
    <div className="mt-4 rounded-card border border-line bg-page p-4">
      <div className="mb-1 flex items-center gap-2 text-sm font-semibold">
        <Inbox className="h-4 w-4 text-brand" /> Simulate vendor reply
        <button onClick={() => setOpen(false)} className="ml-auto text-muted hover:text-ink" aria-label="Close"><X className="h-4 w-4" /></button>
      </div>
      <p className="mb-3 text-xs text-muted">Stands in for the vendor answering. Saved as their next file version and read by the same extraction as every other file; what it answers is resolved on recompute.</p>
      <div className="mb-3 flex flex-wrap items-center gap-3 text-sm">
        <label className="flex items-center gap-2">
          <span className="text-xs text-muted">Vendor</span>
          <select value={vendor} onChange={(e) => { setVendor(e.target.value); setSample(null); }} className="rounded-input border border-line bg-white px-2 py-1 text-sm">
            {vendors.map((v) => <option key={v.id} value={v.id}>{v.short_code} {v.name}</option>)}
          </select>
        </label>
        <div className="flex overflow-hidden rounded-input border border-line bg-white text-xs">
          {(["email", "whatsapp"] as const).map((c) => (
            <button key={c} onClick={() => setChannel(c)} className={`flex items-center gap-1 px-2.5 py-1 ${channel === c ? "bg-brand-soft text-brand" : "text-muted"}`}>
              {c === "email" ? <Mail className="h-3.5 w-3.5" /> : <MessageCircle className="h-3.5 w-3.5" />} {c === "email" ? "Email" : "WhatsApp"}
            </button>
          ))}
        </div>
        <button onClick={useSample} disabled={pending} className="ml-auto inline-flex items-center gap-1 text-xs text-brand hover:underline"><Sparkles className="h-3.5 w-3.5" /> Use sample reply</button>
      </div>
      <textarea value={text} onChange={(e) => setText(e.target.value)} rows={7} placeholder="Paste the vendor's reply here, as they wrote it." className="w-full rounded-input border border-line bg-white px-3 py-2 text-sm" />
      <div
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => { e.preventDefault(); setDrag(false); const f = e.dataTransfer.files[0]; if (f) { setFile(f); setSample(null); } }}
        onClick={() => input.current?.click()}
        className={`mt-2 flex cursor-pointer items-center gap-2 rounded-input border border-dashed px-3 py-2.5 text-sm ${drag ? "border-brand bg-brand-soft" : "border-line bg-white"}`}
      >
        <Paperclip className="h-4 w-4 text-muted" />
        {file || sample ? (
          <span className="flex items-center gap-1.5"><FileText className="h-4 w-4 text-brand" />{file?.name ?? sample}{sample && <span className="text-xs text-muted">(sample)</span>}
            <button onClick={(e) => { e.stopPropagation(); setFile(null); setSample(null); }} className="text-muted hover:text-ink" aria-label="Remove file"><X className="h-3.5 w-3.5" /></button>
          </span>
        ) : (
          <span className="text-muted">Drop a file here, or click to choose (PDF, Excel, Word, photo, text)</span>
        )}
        <input ref={input} type="file" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) { setFile(f); setSample(null); } }} />
      </div>
      <div className="mt-3 flex items-center gap-3">
        <Button size="sm" disabled={pending || !hasInput} onClick={submit}>{pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Inbox className="h-4 w-4" />} Ingest as next version</Button>
        {replies.length > 0 && <span className="text-xs text-muted">Received: {replies.join(", ")}</span>}
      </div>
      {msg && <p className={`mt-2 text-sm ${msg.ok ? "text-success" : "text-danger"}`}>{msg.text}</p>}
    </div>
  );
}
