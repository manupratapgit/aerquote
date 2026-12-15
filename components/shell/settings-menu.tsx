"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, RotateCcw, Settings } from "lucide-react";
import { resetDemoAction } from "@/app/actions/demo";

export function SettingsMenu({ budget }: { budget: { used: number; limit: number } }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const pct = Math.min(100, Math.round((budget.used / budget.limit) * 100));
  return (
    <div className="relative">
      <button aria-label="Settings" aria-expanded={open} onClick={() => setOpen((o) => !o)} className="flex h-9 w-9 items-center justify-center rounded-full text-muted hover:bg-page">
        <Settings className="h-[18px] w-[18px]" />
      </button>
      {open && (
        <div className="absolute right-0 mt-1 w-80 rounded-card border border-line bg-white p-3 text-sm shadow-sm">
          <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">Claude usage today</div>
          <div className="h-1.5 overflow-hidden rounded-full bg-page"><div className={`h-full ${pct >= 100 ? "bg-warning" : "bg-brand"}`} style={{ width: `${pct}%` }} /></div>
          <div className="mt-1 text-xs text-muted">{budget.used.toLocaleString("en-IN")} of {budget.limit.toLocaleString("en-IN")} budget tokens{pct >= 100 ? ". Live calls are paused until tomorrow; cached results still work." : "."}</div>
          <div className="my-3 h-px bg-line" />
          <button
            disabled={pending}
            onClick={() => {
              if (!confirm("Reset the demo? Every buyer decision, award, email draft, uploaded file and Studio RFQ is removed. Vendor files stay read; no tokens are spent.")) return;
              start(async () => {
                const r = await resetDemoAction();
                setMsg(r.message);
                router.refresh();
              });
            }}
            className="flex w-full items-center gap-2 rounded-input px-2 py-2 text-left hover:bg-brand-soft hover:text-brand disabled:opacity-50"
          >
            {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <RotateCcw className="h-4 w-4" />} Reset demo
          </button>
          {msg && <p className="mt-2 text-xs text-success">{msg}</p>}
        </div>
      )}
    </div>
  );
}
