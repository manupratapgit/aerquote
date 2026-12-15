"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import { runScenarioAction } from "@/app/(buyer)/rfq/[id]/scenarios/actions";

export function ScenarioBuilder({ rfqCode, vendors }: { rfqCode: string; vendors: { code: string; name: string }[] }) {
  const router = useRouter();
  const [strategy, setStrategy] = useState("l1_per_line");
  const [basis, setBasis] = useState("unit_ex_gst");
  const [gate, setGate] = useState(true);
  const [lfl, setLfl] = useState(true);
  const [cap, setCap] = useState("");
  const [minV, setMinV] = useState("");
  const [vendor, setVendor] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const sel = "h-9 rounded-input border border-line bg-white px-2 text-sm";
  return (
    <form
      className="flex flex-wrap items-end gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          setError(null);
          const r = await runScenarioAction(rfqCode, {
            strategy, basis,
            eligible: { quality_gate_pass: gate },
            constraints: { like_for_like_only: lfl, ...(strategy === "split" && cap ? { max_share_per_vendor: Number(cap) } : {}), ...(strategy === "split" && minV ? { min_vendors: Number(minV) } : {}) },
            ...(strategy === "single_vendor" && vendor ? { vendor } : {}),
          });
          if (r.ok) router.push(`/rfq/${rfqCode}/scenarios?s=${r.id}`);
          else setError(r.error);
        });
      }}
    >
      <label className="text-xs text-muted">Strategy<br />
        <select className={sel} value={strategy} onChange={(e) => setStrategy(e.target.value)}>
          <option value="l1_per_line">Cheapest per line (L1)</option>
          <option value="split">Split with constraints</option>
          <option value="single_vendor">Single vendor</option>
        </select>
      </label>
      <label className="text-xs text-muted">Price basis<br />
        <select className={sel} value={basis} onChange={(e) => setBasis(e.target.value)}>
          <option value="unit_ex_gst">Unit ex-GST</option>
          <option value="landed">Landed (estimate)</option>
        </select>
      </label>
      {strategy === "split" && (
        <>
          <label className="text-xs text-muted">Max share per vendor %<br /><input className={`${sel} w-24`} value={cap} onChange={(e) => setCap(e.target.value)} placeholder="e.g. 60" inputMode="decimal" /></label>
          <label className="text-xs text-muted">Min vendors<br /><input className={`${sel} w-20`} value={minV} onChange={(e) => setMinV(e.target.value)} placeholder="e.g. 2" inputMode="numeric" /></label>
        </>
      )}
      {strategy === "single_vendor" && (
        <label className="text-xs text-muted">Vendor<br />
          <select className={sel} value={vendor} onChange={(e) => setVendor(e.target.value)}>
            <option value="">Rank all eligible</option>
            {vendors.map((v) => <option key={v.code} value={v.code}>{v.code} {v.name}</option>)}
          </select>
        </label>
      )}
      <label className="flex h-9 items-center gap-1.5 text-sm"><input type="checkbox" checked={gate} onChange={(e) => setGate(e.target.checked)} /> Quality gates passed only</label>
      <label className="flex h-9 items-center gap-1.5 text-sm"><input type="checkbox" checked={lfl} onChange={(e) => setLfl(e.target.checked)} /> Like-for-like only</label>
      <Button type="submit" disabled={pending}>{pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />} Run scenario</Button>
      {error && <span className="text-sm text-danger">{error}</span>}
    </form>
  );
}
