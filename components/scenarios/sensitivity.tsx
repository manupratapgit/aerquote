"use client";

import { withVendorNames, type VendorNames } from "@/lib/vendor-names";
import { useState, useTransition } from "react";
import { Loader2 } from "lucide-react";
import { sensitivityAction } from "@/app/(buyer)/rfq/[id]/scenarios/actions";

const CASES = [
  { variable: "fx_usd_inr", delta: 3, label: "USD/INR +3%" },
  { variable: "fx_usd_inr", delta: -3, label: "USD/INR -3%" },
  { variable: "freight_pct", delta: 50, label: "Freight estimate +50%" },
  { variable: "duty_pct", delta: 25, label: "Duty estimate +25%" },
];

export function SensitivityPanel({ rfqCode, scenarioId, names }: { rfqCode: string; scenarioId: string; names: VendorNames }) {
  const [rows, setRows] = useState<Record<string, Record<string, unknown>>>({});
  const [pending, start] = useTransition();
  const [which, setWhich] = useState<string | null>(null);
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {CASES.map((c) => (
          <button
            key={c.label}
            disabled={pending}
            onClick={() => {
              setWhich(c.label);
              start(async () => {
                const r = await sensitivityAction(rfqCode, scenarioId, c.variable, c.delta);
                setRows((x) => ({ ...x, [c.label]: r }));
              });
            }}
            className="inline-flex items-center gap-1 rounded-full border border-line bg-white px-3 py-1 text-xs hover:border-brand hover:text-brand disabled:opacity-50"
          >
            {pending && which === c.label && <Loader2 className="h-3 w-3 animate-spin" />} {c.label}
          </button>
        ))}
      </div>
      {Object.entries(rows).map(([label, r]) => (
        <div key={label} className="rounded-input bg-page px-3 py-2 text-xs">
          {"error" in r ? (
            <span className="text-danger">{withVendorNames(String(r.error), names)}</span>
          ) : (
            <>
              <span className="font-medium">{label}</span> ({String(r.assumption_changed)}): total {String(r.base_total)} to {String(r.new_total)}, change {String(r.change)}.{" "}
              {(r.lines_changing_vendor as unknown[]).length ? `${(r.lines_changing_vendor as unknown[]).length} lines change vendor.` : "No line changes vendor."} <span className="text-muted">{withVendorNames(String(r.note), names)}</span>
            </>
          )}
        </div>
      ))}
    </div>
  );
}
