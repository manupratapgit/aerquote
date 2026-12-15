"use client";

import { useState, useTransition } from "react";
import { Check, MessageSquare, Pencil, EyeOff, RotateCcw, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { acceptException, askVendor, editExceptionValue, ignoreException, reopenException } from "@/app/(buyer)/rfq/[id]/exceptions/actions";

/** Types where Accept or Edit changes which value counts; the rest are notes the buyer acknowledges. */
const VALUE_TYPES = new Set([
  "low_confidence_read", "unit_ambiguous", "pack_size_assumed", "inferred_from_baseline", "conflicting_values", "price_outlier", "missing_line", "list_price_unknown",
]);

export const STATUS_LABEL: Record<string, string> = {
  open: "Open",
  accepted: "Accepted",
  edited: "Value edited",
  sent_to_vendor: "Ask vendor",
  resolved: "Resolved",
  ignored: "Ignored",
};

export function ExceptionActions({
  rfqCode, id, type, status, lineLevel, onDone,
}: {
  rfqCode: string;
  id: string;
  type: string;
  status: string;
  lineLevel: boolean;
  onDone?: () => void;
}) {
  const [mode, setMode] = useState<"none" | "edit" | "ignore">("none");
  const [price, setPrice] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const run = (fn: () => Promise<{ ok: boolean; error?: string }>) =>
    start(async () => {
      setError(null);
      const r = await fn();
      if (!r.ok) setError(r.error ?? "Failed");
      else {
        setMode("none");
        setPrice("");
        setReason("");
        onDone?.();
      }
    });

  if (status !== "open")
    return (
      <div className="flex items-center gap-2">
        <span className="text-xs text-muted">{STATUS_LABEL[status] ?? status}</span>
        <Button variant="ghost" size="sm" disabled={pending} onClick={() => run(() => reopenException(rfqCode, id))}>
          {pending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RotateCcw className="h-3.5 w-3.5" />} Reopen
        </Button>
      </div>
    );

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-1.5">
        <Button variant="outline" size="sm" disabled={pending} onClick={() => run(() => acceptException(rfqCode, id))} title={lineLevel && VALUE_TYPES.has(type) ? "Accept the value as it stands; it then counts in totals" : "Acknowledge"}>
          {pending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />} Accept
        </Button>
        {lineLevel && VALUE_TYPES.has(type) && (
          <Button variant="outline" size="sm" disabled={pending} onClick={() => setMode(mode === "edit" ? "none" : "edit")}>
            <Pencil className="h-3.5 w-3.5" /> Edit value
          </Button>
        )}
        <Button variant="outline" size="sm" disabled={pending} onClick={() => run(() => askVendor(rfqCode, id))}>
          <MessageSquare className="h-3.5 w-3.5" /> Ask vendor
        </Button>
        <Button variant="ghost" size="sm" disabled={pending} onClick={() => setMode(mode === "ignore" ? "none" : "ignore")}>
          <EyeOff className="h-3.5 w-3.5" /> Ignore
        </Button>
      </div>
      {mode !== "none" && (
        <form
          className="flex flex-wrap items-center gap-1.5"
          onSubmit={(e) => {
            e.preventDefault();
            if (mode === "edit") run(() => editExceptionValue(rfqCode, id, Number(price), reason));
            else run(() => ignoreException(rfqCode, id, reason));
          }}
        >
          {mode === "edit" && (
            <input
              autoFocus
              inputMode="decimal"
              placeholder="INR per RFx unit"
              value={price}
              onChange={(e) => setPrice(e.target.value)}
              className="h-8 w-36 rounded-input border border-line px-2 text-sm"
            />
          )}
          <input
            autoFocus={mode === "ignore"}
            placeholder={mode === "edit" ? "Source of the value (required)" : "Reason (required)"}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className="h-8 min-w-[220px] flex-1 rounded-input border border-line px-2 text-sm"
          />
          <Button size="sm" type="submit" disabled={pending}>
            {mode === "edit" ? "Save value" : "Ignore"}
          </Button>
        </form>
      )}
      {error && <div className="text-xs text-danger">{error}</div>}
    </div>
  );
}
