"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, CheckCheck, X } from "lucide-react";
import { assignLine, confirmAllForItem, confirmExactMatches, confirmMapping, rejectMapping } from "@/app/(buyer)/rfq/[id]/inbox/actions";

export function MappingButtons({ rfq, vendor, mappingId }: { rfq: string; vendor: string; mappingId: string }) {
  const [pending, start] = useTransition();
  return (
    <span className="inline-flex gap-1">
      <button
        disabled={pending}
        onClick={() => start(() => confirmMapping(rfq, vendor, mappingId))}
        title="Confirm this line"
        className="inline-flex h-6 items-center gap-1 rounded-md border border-success px-1.5 text-[11px] font-medium text-success hover:bg-success-soft disabled:opacity-50"
      >
        <Check className="h-3 w-3" /> Confirm
      </button>
      <button
        disabled={pending}
        onClick={() => start(() => rejectMapping(rfq, vendor, mappingId))}
        title="Not this line"
        className="inline-flex h-6 items-center rounded-md border border-line px-1.5 text-[11px] text-muted hover:bg-page disabled:opacity-50"
      >
        <X className="h-3 w-3" />
      </button>
    </span>
  );
}

export function AssignLine({ rfq, vendor, itemId, lines }: { rfq: string; vendor: string; itemId: string; lines: { id: string; line_no: number; code: string; label: string }[] }) {
  const [pending, start] = useTransition();
  return (
    <select
      disabled={pending}
      defaultValue=""
      onChange={(e) => {
        const v = e.target.value;
        if (v) start(() => assignLine(rfq, vendor, itemId, v));
      }}
      className="h-7 max-w-[220px] rounded-md border border-line bg-white px-1.5 text-xs text-ink"
    >
      <option value="">{pending ? "Saving..." : "Map to line..."}</option>
      {lines.map((l) => (
        <option key={l.id} value={l.id}>
          {l.line_no}. {l.label}
        </option>
      ))}
    </select>
  );
}

export function ConfirmAll({ rfq, vendor, itemId, count }: { rfq: string; vendor: string; itemId: string; count: number }) {
  const [pending, start] = useTransition();
  return (
    <button
      disabled={pending}
      onClick={() => start(() => confirmAllForItem(rfq, vendor, itemId))}
      className="inline-flex h-7 items-center gap-1 rounded-md bg-success px-2 text-xs font-medium text-white hover:brightness-95 disabled:opacity-50"
    >
      <Check className="h-3.5 w-3.5" /> {pending ? "Confirming..." : `Confirm all ${count} lines`}
    </button>
  );
}

/** Confirms every automatic exact match (code, saved alias, full part number) that needs no review. Worked out on the server. */
export function ConfirmExact({ rfq, vendor, count }: { rfq: string; vendor: string; count: number }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [done, setDone] = useState<string | null>(null);
  return (
    <span className="inline-flex items-center gap-2">
      <button
        disabled={pending || !count}
        onClick={() => start(async () => { const r = await confirmExactMatches(rfq, vendor); setDone(`${r.confirmed} confirmed`); router.refresh(); })}
        title="Confirms automatic matches on buyer code, saved alias or full part number. Rows that need review are left alone."
        className="inline-flex h-8 items-center gap-1 rounded-md bg-success px-3 text-xs font-medium text-white hover:brightness-95 disabled:opacity-50"
      >
        <CheckCheck className="h-3.5 w-3.5" /> {pending ? "Confirming..." : `Confirm all exact matches${count ? ` (${count})` : ""}`}
      </button>
      {done && <span className="text-xs text-success">{done}</span>}
    </span>
  );
}
