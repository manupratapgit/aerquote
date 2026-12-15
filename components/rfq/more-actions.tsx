"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { FileDown, FileSpreadsheet, Mail, MoreHorizontal, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Record header menu: the RFQ's real exports and shortcuts. */
export function MoreActions({ rfqCode, awarded }: { rfqCode: string; awarded: boolean }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);
  const item = "flex items-center gap-2 rounded-input px-3 py-2 text-sm text-ink hover:bg-page";
  return (
    <div ref={ref} className="relative">
      <Button variant="outline" onClick={() => setOpen((o) => !o)} aria-expanded={open}><MoreHorizontal className="h-4 w-4" /> More Actions</Button>
      {open && (
        <div className="absolute right-0 z-30 mt-1 w-64 rounded-card border border-line bg-white p-1.5 shadow-lg" onClick={() => setOpen(false)}>
          <a href={`/api/export/comparison?rfq=${rfqCode}`} className={item}><FileSpreadsheet className="h-4 w-4 text-success" /> Export comparison (Excel)</a>
          {awarded && <a href={`/api/export/award-memo?rfq=${rfqCode}`} className={item}><FileDown className="h-4 w-4 text-brand" /> Download award memo (PDF)</a>}
          <Link href={`/rfq/${rfqCode}/exceptions/clarify`} className={item}><Mail className="h-4 w-4 text-brand" /> Clarification emails</Link>
          <Link href={`/rfq/${rfqCode}/inbox`} className={item}><Upload className="h-4 w-4 text-muted" /> Upload a vendor file</Link>
        </div>
      )}
    </div>
  );
}
