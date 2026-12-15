"use client";

import { useEffect, useMemo, useState, useTransition, type Dispatch, type SetStateAction } from "react";
import { ChevronLeft, ChevronRight, Loader2, Search, Sparkles, TriangleAlert, X } from "lucide-react";
import { formatDayIST } from "@/lib/format";
import { cn } from "@/lib/utils";
import { thinCategories } from "@/lib/studio/suggest";
import { searchVendors } from "@/app/(buyer)/rfq/new/actions";
import type { VendorRow } from "@/lib/server/vendor-directory";

const short = (c: string) => c.replace(" and power transmission", "").replace(" and switchgear", "").replace("Safety and PPE", "Safety/PPE");
const inr = (n: number) => (n >= 1e7 ? `INR ${(n / 1e7).toFixed(2)} Cr` : n >= 1e5 ? `INR ${(n / 1e5).toFixed(1)} L` : n > 0 ? `INR ${Math.round(n).toLocaleString("en-IN")}` : "None");

/**
 * Vendor search for the Send step. The server scores and filters the directory and returns one page; the browser
 * keeps only the vendors the buyer selected.
 */
export function VendorPicker({ lineCodes, chosen, setChosen }: { lineCodes: string[]; chosen: string[]; setChosen: Dispatch<SetStateAction<string[]>> }) {
  const [q, setQ] = useState("");
  const [cats, setCats] = useState<string[] | null>(null); // null until the line categories are known
  const [suggestedOnly, setSuggestedOnly] = useState(false);
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Extract<Awaited<ReturnType<typeof searchVendors>>, { ok: true }> | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [picked, setPicked] = useState<Map<string, VendorRow>>(new Map());
  const [pending, start] = useTransition();
  const codesKey = lineCodes.join(",");

  useEffect(() => {
    const t = setTimeout(
      () =>
        start(async () => {
          const r = await searchVendors({ q, categories: cats ?? [], suggestedOnly, page, lineCodes: codesKey ? codesKey.split(",") : [] });
          if (!r.ok) return setErr(r.error);
          setErr(null);
          setData(r);
          if (cats === null && r.lineCategories.length) setCats(r.lineCategories);
        }),
      q ? 250 : 0,
    );
    return () => clearTimeout(t);
  }, [q, cats, suggestedOnly, page, codesKey]);

  // keep row details for everything selected, so chips and warnings work across pages and searches
  useEffect(() => {
    if (!data) return;
    setPicked((m) => {
      const n = new Map(m);
      for (const r of [...data.rows, ...data.top]) if (chosen.includes(r.id)) n.set(r.id, r);
      return n;
    });
  }, [data, chosen]);

  const selected = chosen.map((id) => picked.get(id)).filter((x): x is VendorRow => !!x);
  const warnings = useMemo(() => (data && chosen.length ? thinCategories(data.lineCategories, selected) : []), [data, chosen.length, selected]);
  const toggle = (r: VendorRow) => setChosen((c) => (c.includes(r.id) ? c.filter((x) => x !== r.id) : [...c, r.id]));
  const allCats = data?.allCategories ?? [];

  return (
    <div className="w-full space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[240px] flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted" />
          <input value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} placeholder="Search name, code, city, category or GSTIN" aria-label="Search vendors" className="w-full rounded-input border border-line bg-white py-2 pl-8 pr-3 text-sm" />
        </div>
        <label className="flex items-center gap-1.5 text-sm"><input type="checkbox" checked={suggestedOnly} onChange={(e) => { setSuggestedOnly(e.target.checked); setPage(1); }} className="accent-[var(--color-brand)]" /> Suggested only</label>
        <button type="button" disabled={!data?.top.length} onClick={() => setChosen((c) => [...new Set([...c, ...data!.top.map((t) => t.id)])])} className="inline-flex items-center gap-1.5 rounded-input border border-brand px-3 py-1.5 text-sm font-medium text-brand hover:bg-brand-soft disabled:opacity-40">
          <Sparkles className="h-4 w-4" /> Select suggested (top {data?.top.length ?? 6})
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        <span className="text-muted">Categories:</span>
        {allCats.map((c) => {
          const on = (cats ?? []).includes(c);
          return (
            <button key={c} type="button" aria-pressed={on} onClick={() => { setCats(on ? (cats ?? []).filter((x) => x !== c) : [...(cats ?? []), c]); setPage(1); }}
              className={cn("rounded-full border px-2.5 py-0.5", on ? "border-brand bg-brand-soft text-brand" : "border-line bg-white text-muted hover:text-ink")}>
              {short(c)}{data?.lineCategories.includes(c) ? " ·" : ""}
            </button>
          );
        })}
        {(cats?.length ?? 0) > 0 && <button type="button" onClick={() => setCats([])} className="text-brand hover:underline">All categories</button>}
      </div>

      <div className="max-h-[420px] overflow-auto rounded-input border border-line">
        <table className="w-full min-w-[860px] text-sm">
          <thead className="sticky top-0 z-10 bg-page text-left text-xs text-muted">
            <tr>
              <th className="w-8 px-2 py-2" />
              <th className="py-2 pr-2 font-medium">Vendor</th>
              <th className="pr-2 font-medium">Categories</th>
              <th className="pr-2 font-medium">City</th>
              <th className="pr-2 font-medium">Last order</th>
              <th className="pr-2 text-right font-medium">Spend, 12 months</th>
              <th className="pr-2 text-right font-medium">Past RFQ replies</th>
            </tr>
          </thead>
          <tbody>
            {(data?.rows ?? []).map((r) => {
              const barred = !!(r.blacklisted || !r.active);
              const on = chosen.includes(r.id);
              return (
                <tr key={r.id} className={cn("border-t border-line align-top", barred && "bg-page/70 text-muted", on && "bg-brand-soft/50")}>
                  <td className="px-2 py-2">
                    <input type="checkbox" aria-label={`Select ${r.name}`} checked={on} disabled={barred} onChange={() => toggle(r)} className="accent-[var(--color-brand)]" />
                  </td>
                  <td className="py-2 pr-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-xs text-muted">{r.short_code}</span>
                      <span className="font-medium">{r.name}</span>
                      {r.suggested && <span className="rounded-full bg-brand-soft px-1.5 py-0.5 text-[10px] font-semibold text-brand">SUGGESTED</span>}
                    </div>
                    {barred ? (
                      <div className="mt-0.5 text-[11px] text-danger">{r.status_note ?? (r.blacklisted ? "Blacklisted" : "Inactive")}</div>
                    ) : r.suggestion.excluded ? (
                      <div className="mt-0.5 text-[11px] text-warning">Not suggested: {r.suggestion.excluded}</div>
                    ) : (
                      r.suggestion.reasons.length > 0 && (
                        <div className="mt-1 flex flex-wrap gap-1">
                          {r.suggestion.reasons.map((x) => <span key={x} className="rounded-full bg-page px-1.5 py-0.5 text-[10px] text-muted">{x}</span>)}
                        </div>
                      )
                    )}
                  </td>
                  <td className="pr-2 py-2 text-xs">{r.categories.map(short).join(", ") || "-"}</td>
                  <td className="pr-2 py-2 text-xs">{r.city}{r.state && r.state !== r.city ? `, ${r.state}` : ""}</td>
                  <td className="pr-2 py-2 text-xs">{r.last_order ? formatDayIST(r.last_order) : "Never"}</td>
                  <td className="pr-2 py-2 text-right text-xs tabular-nums">{inr(r.spend_12m)}</td>
                  <td className="pr-2 py-2 text-right text-xs tabular-nums">{r.rfqs_invited ? `${r.rfqs_replied} of ${r.rfqs_invited}` : "None yet"}</td>
                </tr>
              );
            })}
            {data && !data.rows.length && <tr><td colSpan={7} className="px-3 py-6 text-center text-sm text-muted">No vendor matches. Clear the search or the category filter.</td></tr>}
          </tbody>
        </table>
      </div>
      <div className="flex items-center justify-between text-xs text-muted">
        <span>{pending ? <Loader2 className="inline h-3.5 w-3.5 animate-spin" /> : null} {data ? `${data.total} vendor${data.total === 1 ? "" : "s"}` : "Loading vendors"}{err ? ` · ${err}` : ""}</span>
        {data && data.pages > 1 && (
          <span className="flex items-center gap-2">
            <button type="button" aria-label="Previous page" disabled={page <= 1} onClick={() => setPage(page - 1)} className="disabled:opacity-30"><ChevronLeft className="h-4 w-4" /></button>
            Page {data.page} of {data.pages}
            <button type="button" aria-label="Next page" disabled={page >= data.pages} onClick={() => setPage(page + 1)} className="disabled:opacity-30"><ChevronRight className="h-4 w-4" /></button>
          </span>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-1.5 text-sm">
        <span className="font-medium">Selected ({chosen.length})</span>
        {selected.map((v) => (
          <span key={v.id} className="inline-flex items-center gap-1 rounded-full border border-brand bg-brand-soft px-2 py-0.5 text-xs text-brand">
            {v.short_code} {v.name}
            <button type="button" aria-label={`Remove ${v.name}`} onClick={() => setChosen((c) => c.filter((x) => x !== v.id))}><X className="h-3 w-3" /></button>
          </span>
        ))}
        {chosen.length > 0 && <button type="button" onClick={() => setChosen([])} className="text-xs text-brand hover:underline">Clear</button>}
      </div>
      {warnings.length > 0 && (
        <ul className="space-y-0.5 text-sm text-warning">
          {warnings.map((w) => <li key={w} className="flex items-center gap-1.5"><TriangleAlert className="h-3.5 w-3.5" /> {w}</li>)}
        </ul>
      )}
    </div>
  );
}
