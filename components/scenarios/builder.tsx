"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import { runScenarioAction } from "@/app/(buyer)/rfq/[id]/scenarios/actions";
import { STRATEGY_LABEL, type Strategy } from "@/lib/scenarios/engine";

export function ScenarioBuilder({ rfqCode, vendors }: { rfqCode: string; vendors: { code: string; name: string }[] }) {
  const router = useRouter();
  const [strategy, setStrategy] = useState("l1_per_line");
  const [basis, setBasis] = useState("unit_ex_gst");
  const [gate, setGate] = useState(true);
  const [lfl, setLfl] = useState(true);
  const [cap, setCap] = useState("");
  const [minV, setMinV] = useState("");
  const [vendor, setVendor] = useState("");
  const [premium, setPremium] = useState("");
  const [maxV, setMaxV] = useState("2");
  const num = (x: string) => (x.trim() === "" ? undefined : Number(x));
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
            constraints: {
              like_for_like_only: lfl,
              ...((strategy === "split" || strategy === "consolidation") && num(cap) != null ? { max_share_per_vendor: num(cap) } : {}),
              ...(strategy === "split" && num(minV) != null ? { min_vendors: num(minV) } : {}),
              ...(strategy === "least_lead_time" && num(premium) != null ? { price_premium_cap_pct: num(premium) } : {}),
              ...(strategy === "consolidation" ? { max_vendors: Number(maxV) } : {}),
            },
            ...(strategy === "single_vendor" && vendor ? { vendor } : {}),
          });
          if (r.ok) router.push(`/rfq/${rfqCode}/scenarios?s=${r.id}`);
          else setError(r.error);
        });
      }}
    >
      <label className="text-xs text-muted">Strategy<br />
        <select className={sel} value={strategy} onChange={(e) => setStrategy(e.target.value)}>
          {(Object.keys(STRATEGY_LABEL) as Strategy[]).map((k) => <option key={k} value={k}>{STRATEGY_LABEL[k]}</option>)}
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
      {strategy === "least_lead_time" && (
        <label className="text-xs text-muted">Price premium cap %<br /><input className={`${sel} w-28`} value={premium} onChange={(e) => setPremium(e.target.value)} placeholder="optional, e.g. 10" inputMode="decimal" /></label>
      )}
      {strategy === "consolidation" && (
        <>
          <label className="text-xs text-muted">Max vendors<br />
            <select className={`${sel} w-20`} value={maxV} onChange={(e) => setMaxV(e.target.value)}>{[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}</select>
          </label>
          <label className="text-xs text-muted">Max share %<br /><input className={`${sel} w-24`} value={cap} onChange={(e) => setCap(e.target.value)} placeholder="optional" inputMode="decimal" /></label>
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
