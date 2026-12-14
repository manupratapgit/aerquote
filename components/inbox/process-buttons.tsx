"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Play, RefreshCw, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";

async function ingest(fileId: string, live: boolean): Promise<{ status: string; error?: string }> {
  const res = await fetch(`/api/ingest/${fileId}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ live }) });
  return res.json().catch(() => ({ status: "failed", error: `HTTP ${res.status}` }));
}

export function ProcessFileButton({ fileId, live, label }: { fileId: string; live: boolean; label: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [, start] = useTransition();
  return (
    <div className="flex flex-col items-end gap-1">
      <Button
        variant={live ? "ghost" : "outline"}
        size="sm"
        disabled={busy}
        title={live ? "Calls Claude again and replaces the cached reading (costs tokens)" : "Uses the cached reading when there is one (no tokens)"}
        onClick={async () => {
          if (live && !confirm("Re-extract this file live? This calls Claude and spends tokens.")) return;
          setBusy(true);
          setError(null);
          const r = await ingest(fileId, live);
          if (r.error) setError(r.error);
          setBusy(false);
          start(() => router.refresh());
        }}
      >
        {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : live ? <RefreshCw className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
        {busy ? "Reading..." : label}
      </Button>
      {error && <span className="max-w-xs text-right text-[11px] text-danger">{error}</span>}
    </div>
  );
}

export function ProcessAllButton({ fileIds }: { fileIds: string[] }) {
  const router = useRouter();
  const [done, setDone] = useState<number | null>(null);
  const [total, setTotal] = useState(0);
  const [errors, setErrors] = useState<string[]>([]);
  const [, start] = useTransition();
  const busy = done !== null;
  return (
    <div className="flex flex-col items-end gap-1">
      <Button
        disabled={busy || fileIds.length === 0}
        onClick={async () => {
          const ids = [...fileIds];
          setTotal(ids.length);
          setDone(0);
          setErrors([]);
          for (const [i, id] of ids.entries()) {
            const r = await ingest(id, false);
            if (r.error) setErrors((e) => [...e, r.error!]);
            setDone(i + 1);
            start(() => router.refresh());
          }
          setDone(null);
        }}
      >
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
        {busy ? `Reading ${done} of ${total}...` : "Read all replies"}
      </Button>
      {errors.length > 0 && <span className="text-[11px] text-danger">{errors[0]}</span>}
    </div>
  );
}
