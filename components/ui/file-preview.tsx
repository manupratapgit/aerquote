"use client";

import { useEffect, useState } from "react";
import { Download, Eye, X } from "lucide-react";
import { cn } from "@/lib/utils";

export const previewKind = (name: string): "image" | "pdf" | null =>
  /\.(png|jpe?g|webp|gif)$/i.test(name) ? "image" : /\.pdf$/i.test(name) ? "pdf" : null;

/**
 * Preview a vendor's file in place: images and PDFs open in a pop-up, anything else downloads.
 * Served by /api/files/[id], so the file never leaves the buyer's side.
 */
export function FilePreview({ fileId, name, className, label = "Preview" }: { fileId: string; name: string; className?: string; label?: string }) {
  const [open, setOpen] = useState(false);
  const kind = previewKind(name);
  const src = `/api/files/${fileId}`;
  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [open]);

  if (!kind)
    return (
      <a href={`${src}?download=1`} aria-label={`Download ${name}`} className={cn("inline-flex items-center gap-1 text-brand hover:underline", className)}>
        <Download className="h-3.5 w-3.5" /> Download
      </a>
    );
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-label={`Preview ${name}`} className={cn("inline-flex items-center gap-1 text-brand hover:underline", className)}>
        <Eye className="h-3.5 w-3.5" /> {label}
      </button>
      {open && (
        <div role="dialog" aria-modal="true" aria-label={name} className="fixed inset-0 z-50 flex items-center justify-center bg-ink/60 p-4" onClick={() => setOpen(false)}>
          <div className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-card bg-white shadow-xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center gap-3 border-b border-line px-4 py-2.5 text-sm">
              <span className="min-w-0 flex-1 truncate font-medium">{name}</span>
              <a href={`${src}?download=1`} className="inline-flex items-center gap-1 text-brand hover:underline"><Download className="h-4 w-4" /> Download</a>
              <button type="button" aria-label="Close preview" onClick={() => setOpen(false)} className="rounded p-1 text-muted hover:bg-page hover:text-ink"><X className="h-4 w-4" /></button>
            </div>
            <div className="min-h-0 flex-1 overflow-auto bg-page">
              {kind === "image" ? (
                // a vendor's own upload, served from our storage
                // eslint-disable-next-line @next/next/no-img-element
                <img src={src} alt={name} className="mx-auto max-h-[80vh] max-w-full object-contain p-3" />
              ) : (
                <iframe src={src} title={name} className="h-[80vh] w-full border-0 bg-white" />
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
