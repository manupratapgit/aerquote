"use client";

import { useEffect, useState } from "react";
import { Download, FileSearch, Loader2, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { previewKind } from "@/components/ui/file-preview";
import type { Excerpt } from "@/lib/inbox/excerpt";
import type { SourceRef } from "@/lib/inbox/view";

/**
 * "View source": the vendor's file opened where this entry was read. A spreadsheet shows the cells around the one
 * read, an email or Word file the lines around it, a PDF opens at the page, a photo shows whole with the region named.
 */
export function SourceButton({ s, className }: { s: SourceRef; className?: string }) {
  const [open, setOpen] = useState(false);
  const [ex, setEx] = useState<Excerpt | null>(null);
  const kind = previewKind(s.fileName);
  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", esc);
    if (!kind && !ex) {
      const q = new URLSearchParams();
      if (s.sheet) q.set("sheet", s.sheet);
      if (s.cell) q.set("cell", s.cell);
      if (s.line != null) q.set("line", String(s.line));
      if (s.para != null) q.set("para", String(s.para));
      if (s.quote) q.set("quote", s.quote.slice(0, 300));
      fetch(`/api/files/${s.fileId}/excerpt?${q}`).then((r) => r.json()).then(setEx).catch(() => setEx({ kind: "none", message: "Could not open the file." }));
    }
    return () => window.removeEventListener("keydown", esc);
  }, [open, kind, ex, s]);

  const file = `/api/files/${s.fileId}`;
  return (
    <>
      <button type="button" onClick={(e) => { e.stopPropagation(); setOpen(true); }} title={`View source: ${s.fileName}, ${s.where}`} aria-label={`View source in ${s.fileName}, ${s.where}`}
        className={cn("inline-flex h-6 w-6 items-center justify-center rounded text-muted hover:bg-page hover:text-brand", className)}>
        <FileSearch className="h-3.5 w-3.5" />
      </button>
      {open && (
        <div role="dialog" aria-modal="true" aria-label={`${s.fileName}, ${s.where}`} className="fixed inset-0 z-50 flex items-center justify-center bg-ink/60 p-4" onClick={(e) => { e.stopPropagation(); setOpen(false); }}>
          <div className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-card bg-white shadow-xl" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
            <div className="flex items-center gap-3 border-b border-line px-4 py-2.5 text-sm">
              <span className="min-w-0 flex-1 truncate"><span className="font-medium">{s.fileName}</span> <span className="text-muted">· {s.where}</span></span>
              <a href={`${file}?download=1`} className="inline-flex items-center gap-1 text-brand hover:underline"><Download className="h-4 w-4" /> Download</a>
              <button type="button" aria-label="Close" onClick={() => setOpen(false)} className="rounded p-1 text-muted hover:bg-page hover:text-ink"><X className="h-4 w-4" /></button>
            </div>
            {s.quote && <div className="border-b border-line bg-warning-soft/40 px-4 py-2 text-xs"><span className="text-muted">Read from: </span>&ldquo;{s.quote}&rdquo;</div>}
            <div className="min-h-0 flex-1 overflow-auto bg-page">
              {kind === "pdf" && <iframe src={`${file}#page=${s.page ?? 1}`} title={s.fileName} className="h-[75vh] w-full border-0 bg-white" />}
              {kind === "image" && (
                <div className="p-3">
                  {s.region && <p className="mb-2 text-xs text-muted">Region: {s.region}</p>}
                  {/* a vendor's own upload, served from our storage */}
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={file} alt={s.fileName} className="mx-auto max-h-[72vh] max-w-full object-contain" />
                </div>
              )}
              {!kind && !ex && <div className="flex items-center gap-2 p-6 text-sm text-muted"><Loader2 className="h-4 w-4 animate-spin" /> Opening the file...</div>}
              {ex?.kind === "none" && <p className="p-6 text-sm text-muted">{ex.message}</p>}
              {ex?.kind === "grid" && (
                <div className="p-3">
                  <p className="mb-2 text-xs text-muted">Sheet {ex.sheet}</p>
                  <table className="border-collapse bg-white text-xs">
                    <thead>
                      <tr><th className="border border-line bg-page px-2 py-1" />{ex.cols.map((c) => <th key={c} className="border border-line bg-page px-2 py-1 font-medium text-muted">{c}</th>)}</tr>
                    </thead>
                    <tbody>
                      {ex.rows.map((r, ri) => (
                        <tr key={r.n}>
                          <td className="border border-line bg-page px-2 py-1 text-right text-muted">{r.n}</td>
                          {r.cells.map((c, ci) => {
                            const hit = ex.hit?.r === ri && ex.hit?.c === ci;
                            const row = ex.hit?.r === ri;
                            return <td key={ci} className={cn("max-w-[220px] truncate border border-line px-2 py-1", hit ? "bg-warning-soft font-semibold ring-2 ring-inset ring-warning" : row && "bg-warning-soft/40")} title={c}>{c}</td>;
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {ex?.kind === "lines" && (
                <ol className="p-3 font-mono text-xs">
                  {ex.rows.map((r, i) => (
                    <li key={r.n} className={cn("flex gap-3 rounded px-2 py-0.5", i === ex.hit && "bg-warning-soft font-semibold")}>
                      <span className="w-8 shrink-0 text-right text-muted">{r.n}</span>
                      <span className="whitespace-pre-wrap">{r.text || " "}</span>
                    </li>
                  ))}
                </ol>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
