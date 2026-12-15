"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, Check, CheckCheck, ChevronDown, ChevronRight, CircleCheck, EyeOff, Loader2, PackagePlus, PenLine, Search, Undo2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { SourceButton } from "./source-view";
import { addToItemMaster, assignLine, confirmExactMatches, confirmItem, ignoreItem, notOnRfx } from "@/app/(buyer)/rfq/[id]/inbox/actions";
import type { LineRef, LooseRow, MatchedRow, ReviewRow } from "@/lib/inbox/view";
import type { CompareField } from "@/lib/inbox/review";

type Props = {
  rfq: string;
  vendor: string;
  review: ReviewRow[];
  matched: MatchedRow[];
  loose: LooseRow[];
  lines: LineRef[];
  categories: { name: string; nextCode: string }[];
};

const Tag = ({ children, tone = "neutral", className }: { children: React.ReactNode; tone?: "neutral" | "warning" | "success" | "info"; className?: string }) => (
  <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold",
    { neutral: "bg-neutral-soft text-muted", warning: "bg-warning-soft text-warning", success: "bg-success-soft text-success", info: "bg-info-soft text-info" }[tone], className)}>{children}</span>
);

function Field({ f }: { f: CompareField }) {
  const amber = f.state === "differs" || (f.field === "Unit" && f.state === "unstated" && !!f.note);
  return (
    <div className={cn("grid grid-cols-[72px_1fr_1fr] gap-2 rounded px-2 py-1 text-xs", amber ? "bg-warning-soft/60" : "text-muted")}>
      <span className={cn("font-medium", amber ? "text-warning" : "text-muted")}>{f.field}</span>
      <span className={cn(amber && "font-medium text-ink")}>{f.vendor ?? <span className="italic">not stated</span>}</span>
      <span className="flex flex-wrap items-center gap-1">
        {f.state === "same" && <Check className="h-3 w-3 text-success" aria-label="same" />}
        {f.state === "approved" && <CircleCheck className="h-3 w-3 text-success" aria-label="approved alternate" />}
        {amber && <AlertTriangle className="h-3 w-3 text-warning" aria-label="differs" />}
        <span className={cn(amber && "text-ink")}>{f.rfx ?? <span className="italic">none on RFx</span>}</span>
        {f.note && <span className={cn("w-full", amber ? "text-warning" : f.state === "approved" ? "text-success" : "")}>{f.note}</span>}
      </span>
    </div>
  );
}

/** Searchable line picker: the entry's top suggestions first, then every RFx line. */
function PickLine({ suggestions, lines, onPick, onClose }: { suggestions: LineRef[]; lines: LineRef[]; onPick: (id: string) => void; onClose: () => void }) {
  const [q, setQ] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => inputRef.current?.focus(), []);
  const t = q.trim().toLowerCase();
  const match = (l: LineRef) => !t || `${l.line_no} ${l.code} ${l.label} ${l.description ?? ""}`.toLowerCase().includes(t);
  const sugg = suggestions.filter(match);
  const rest = lines.filter((l) => match(l) && !suggestions.some((s) => s.id === l.id));
  const Item = ({ l }: { l: LineRef }) => (
    <li><button type="button" onClick={() => onPick(l.id)} className="flex w-full gap-2 rounded px-2 py-1 text-left text-xs hover:bg-brand-soft">
      <span className="w-6 shrink-0 text-right text-muted">{l.line_no}.</span><span className="flex-1">{l.label}</span><span className="text-muted">{l.code}</span>
    </button></li>
  );
  return (
    <div className="mt-2 w-full max-w-md rounded-input border border-line bg-white p-2 shadow-sm" onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Escape") onClose(); }}>
      <label className="flex items-center gap-1.5 rounded border border-line px-2">
        <Search className="h-3.5 w-3.5 text-muted" />
        <input ref={inputRef} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search line no., code or item" aria-label="Search RFx lines" className="h-7 flex-1 text-xs outline-none" />
        <button type="button" onClick={onClose} aria-label="Close" className="text-muted hover:text-ink"><X className="h-3.5 w-3.5" /></button>
      </label>
      <div className="mt-1 max-h-56 overflow-auto">
        {sugg.length > 0 && <><div className="px-2 pt-1 text-[10px] font-semibold uppercase text-muted">Suggested</div><ul>{sugg.map((l) => <Item key={l.id} l={l} />)}</ul></>}
        {rest.length > 0 && <><div className="px-2 pt-1 text-[10px] font-semibold uppercase text-muted">All lines</div><ul>{rest.map((l) => <Item key={l.id} l={l} />)}</ul></>}
        {!sugg.length && !rest.length && <p className="px-2 py-2 text-xs text-muted">No line matches.</p>}
      </div>
    </div>
  );
}

function Review({ r, focused, onFocus, rfq, vendor, lines, busy, run }: { r: ReviewRow; focused: boolean; onFocus: () => void; rfq: string; vendor: string; lines: LineRef[]; busy: boolean; run: (f: () => Promise<unknown>) => void }) {
  const [remember, setRemember] = useState(true);
  const [picking, setPicking] = useState(false);
  const ref = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (focused && ref.current && !ref.current.contains(document.activeElement)) ref.current.focus({ preventScroll: false });
  }, [focused]);
  const canConfirm = !!r.line || r.lines.length > 0;
  return (
    <li ref={ref} tabIndex={0} data-row={r.id} onFocus={onFocus} onClick={onFocus}
      className={cn("rounded-input border bg-white p-3 outline-none transition-shadow", focused ? "border-brand ring-2 ring-brand/30" : "border-line")}>
      <div className="mb-2 flex flex-wrap items-center gap-1.5">
        {r.reasons.map((x) => <Tag key={x} tone={x === "Hard to read" || x.endsWith("differs") ? "warning" : x === "Alternate offered" ? "info" : "neutral"}>{x}</Tag>)}
        {r.group && <Tag tone="info">{r.group}</Tag>}
        <SourceButton s={r.source} className="ml-auto" />
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        <div>
          <div className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-muted">Vendor wrote</div>
          <div className="font-medium text-ink">{r.group === "Group statement" ? `"${r.description}"` : r.description}</div>
          <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted">
            {r.code && <span>Code {r.code}</span>}
            {r.price ? <span className="num font-medium text-ink">{r.price}</span> : <span>no price</span>}
            {r.gst && <span>GST {r.gst}</span>}
            {r.against && <span>instead of {r.against}</span>}
          </div>
          {r.corrected_from != null && <div className="mt-1 inline-flex items-center gap-1 text-xs text-alt"><PenLine className="h-3 w-3" /> printed <s>{r.corrected_from}</s>, corrected by hand</div>}
          {r.condition && <div className="mt-1 text-xs text-warning">{r.condition}</div>}
          {r.showQuote && r.source.quote && <div className="mt-1 text-xs italic text-muted">&ldquo;{r.source.quote}&rdquo;</div>}
        </div>
        <div>
          {r.line ? (
            <>
              <div className="mb-1 flex flex-wrap items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide text-muted">
                Your RFx line {r.line.line_no} <Tag>{r.line.reason}</Tag>
              </div>
              <div className="font-medium text-ink">{r.line.label} <span className="text-xs font-normal text-muted">{r.line.code}</span></div>
              {r.line.note && <div className="mt-0.5 text-xs text-muted">{r.line.note}</div>}
            </>
          ) : r.lines.length ? (
            <>
              <div className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-muted">Your RFx lines ({r.lines.length})</div>
              <ul className="space-y-0.5 text-xs">{r.lines.slice(0, 8).map((l) => <li key={l.id}><span className="text-muted">{l.line_no}.</span> {l.label} <span className="text-muted">· {l.reason}</span></li>)}</ul>
              {r.lines.length > 8 && <div className="text-xs text-muted">and {r.lines.length - 8} more</div>}
            </>
          ) : <div className="text-xs text-muted">No line suggested</div>}
        </div>
      </div>
      {r.compare.length > 0 && (
        <div className="mt-2 space-y-0.5 border-t border-line pt-2">
          <div className="grid grid-cols-[72px_1fr_1fr] gap-2 px-2 text-[10px] uppercase text-muted"><span /><span>Vendor</span><span>RFx</span></div>
          {r.compare.map((f) => <Field key={f.field} f={f} />)}
        </div>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-2" onClick={(e) => e.stopPropagation()}>
        {canConfirm && (
          <Button size="sm" variant="success" disabled={busy} onClick={() => run(() => confirmItem(rfq, vendor, r.id, remember))}>
            <Check className="h-4 w-4" /> Confirm{r.lines.length > 1 ? ` all ${r.lines.length} lines` : ""}
          </Button>
        )}
        <Button size="sm" variant="outline" disabled={busy} onClick={() => setPicking((p) => !p)}>Pick another line</Button>
        <Button size="sm" variant="ghost" disabled={busy} onClick={() => run(() => notOnRfx(rfq, vendor, r.id))}>Not on my RFx</Button>
        <label className="ml-auto inline-flex items-center gap-1.5 text-xs text-muted" title="Saves the vendor's code and wording, so their next quote maps on its own">
          <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} /> Remember for this vendor
        </label>
      </div>
      {picking && <PickLine suggestions={r.suggestions} lines={lines} onClose={() => setPicking(false)} onPick={(id) => { setPicking(false); run(() => assignLine(rfq, vendor, r.id, id, remember)); }} />}
    </li>
  );
}

function AddToMaster({ rfq, row, categories, onDone }: { rfq: string; row: LooseRow; categories: Props["categories"]; onDone: (m: string) => void }) {
  const [cat, setCat] = useState(categories[0]?.name ?? "");
  const [code, setCode] = useState(categories[0]?.nextCode ?? "");
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const field = "h-8 rounded-input border border-line bg-white px-2 text-xs";
  return (
    <form className="mt-2 flex flex-wrap items-end gap-2 rounded-input border border-line bg-page/60 p-2 text-xs"
      onSubmit={(e) => { e.preventDefault(); const fd = new FormData(e.currentTarget); start(async () => { const r = await addToItemMaster(rfq, row.id, fd); setMsg(r.message); if (r.ok) onDone(r.message); }); }}>
      <label className="flex flex-col gap-0.5">Category
        <select name="category" value={cat} onChange={(e) => { setCat(e.target.value); setCode(categories.find((c) => c.name === e.target.value)?.nextCode ?? ""); }} className={field}>
          {categories.map((c) => <option key={c.name}>{c.name}</option>)}
        </select>
      </label>
      <label className="flex flex-col gap-0.5">Code<input name="code" value={code} onChange={(e) => setCode(e.target.value)} className={cn(field, "w-32")} /></label>
      <label className="flex flex-1 flex-col gap-0.5">Description<input name="description" defaultValue={row.description} className={cn(field, "min-w-[200px]")} /></label>
      <label className="flex flex-col gap-0.5">Unit<input name="uom" defaultValue={/^(no|nos|pc|pcs|each)\.?$/i.test(row.uom ?? "") ? "piece" : row.uom ?? "piece"} className={cn(field, "w-20")} /></label>
      <Button size="sm" disabled={pending}>{pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <PackagePlus className="h-4 w-4" />} Add</Button>
      {msg && <span className="w-full text-danger">{msg}</span>}
    </form>
  );
}

export function ReviewList({ rfq, vendor, review, matched, loose, lines, categories }: Props) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [focus, setFocus] = useState(0);
  const [showMatched, setShowMatched] = useState(false);
  const [adding, setAdding] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const exact = matched.filter((m) => m.exact).length;
  const ids = useMemo(() => review.map((r) => r.id), [review]);
  // after a row leaves the list (confirmed), the same index is the next row
  useEffect(() => setFocus((f) => Math.min(f, Math.max(0, ids.length - 1))), [ids]);

  const run = (f: () => Promise<unknown>) => start(async () => { await f(); router.refresh(); });

  const onKey = (e: React.KeyboardEvent) => {
    const tag = (e.target as HTMLElement).tagName;
    if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA" || (tag === "BUTTON" && e.key === "Enter")) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      setFocus((f) => Math.max(0, Math.min(ids.length - 1, f + (e.key === "ArrowDown" ? 1 : -1))));
    } else if (e.key === "Enter" && !pending) {
      const r = review[focus];
      if (r && (r.line || r.lines.length)) {
        e.preventDefault();
        const box = document.querySelector<HTMLInputElement>(`[data-row="${r.id}"] input[type=checkbox]`);
        run(() => confirmItem(rfq, vendor, r.id, box ? box.checked : true));
      }
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <p className="text-sm">
          <span className={cn("font-semibold", review.length ? "text-warning" : "text-success")}>{review.length} to review</span>
          <span className="text-muted"> · {matched.length} matched · {loose.length} not on RFx</span>
        </p>
        {pending && <Loader2 className="h-4 w-4 animate-spin text-muted" />}
        <Button size="sm" variant="success" className="ml-auto" disabled={pending || !exact}
          onClick={() => start(async () => { const r = await confirmExactMatches(rfq, vendor); setMsg(`${r.confirmed} exact match${r.confirmed === 1 ? "" : "es"} confirmed.`); router.refresh(); })}>
          <CheckCheck className="h-4 w-4" /> Confirm all exact matches{exact ? ` (${exact})` : ""}
        </Button>
      </div>
      {msg && <p className="text-xs text-success">{msg}</p>}

      <section aria-label="Needs review">
        <h3 className="mb-2 text-sm font-semibold">Needs review ({review.length}) {review.length > 0 && <span className="ml-2 text-xs font-normal text-muted">Enter confirms the selected row; arrow keys move.</span>}</h3>
        {review.length ? (
          <ol className="space-y-2" onKeyDown={onKey}>
            {review.map((r, i) => <Review key={r.id} r={r} focused={i === focus} onFocus={() => setFocus(i)} rfq={rfq} vendor={vendor} lines={lines} busy={pending} run={run} />)}
          </ol>
        ) : <Card className="p-4 text-sm text-muted">Nothing needs your decision.</Card>}
      </section>

      <section aria-label="Matched automatically">
        <button type="button" onClick={() => setShowMatched((s) => !s)} aria-expanded={showMatched} className="mb-2 inline-flex items-center gap-1 text-sm font-semibold">
          {showMatched ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />} Matched automatically ({matched.length})
        </button>
        {showMatched && (
          <Card className="divide-y divide-line">
            {matched.map((m) => (
              <div key={m.id} className="flex flex-wrap items-center gap-x-3 gap-y-0.5 px-4 py-1.5 text-sm">
                <span className="w-8 text-right text-muted">{m.line_no}.</span>
                <span className="min-w-0 flex-1 truncate" title={m.description}>{m.label}{m.more > 0 && <span className="text-xs text-muted"> and {m.more} more line{m.more === 1 ? "" : "s"}</span>}</span>
                <span className="num text-xs">{m.price ?? <span className="text-muted">no price</span>}</span>
                <Tag>{m.reason}</Tag>
                {m.confirmed && <Tag tone="success"><Check className="h-3 w-3" /> Confirmed</Tag>}
                <SourceButton s={m.source} />
              </div>
            ))}
            {!matched.length && <p className="px-4 py-2 text-sm text-muted">None yet.</p>}
          </Card>
        )}
      </section>

      <section aria-label="Not on my RFx">
        <h3 className="mb-2 text-sm font-semibold">Not on my RFx ({loose.length})</h3>
        {loose.length ? (
          <Card className="divide-y divide-line">
            {loose.map((l) => (
              <div key={l.id} className={cn("px-4 py-2 text-sm", l.ignored && "opacity-60")}>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="min-w-0 flex-1">
                    <span className="font-medium">{l.description}</span>
                    <span className="ml-2 text-xs text-muted">{[l.code && `Code ${l.code}`, l.mpn && `Part ${l.mpn}`, l.brand && `Make ${l.brand}`].filter(Boolean).join(" · ")}</span>
                    {l.showQuote && l.source.quote && <span className="block text-xs italic text-muted">&ldquo;{l.source.quote}&rdquo;</span>}
                  </span>
                  <span className="num text-xs">{l.price ?? <span className="text-muted">no price</span>}</span>
                  {l.inMaster && <Tag tone="success">In item master as {l.inMaster}</Tag>}
                  {l.ignored ? (
                    <Button size="sm" variant="ghost" disabled={pending} onClick={() => run(() => ignoreItem(rfq, l.id, false))}><Undo2 className="h-4 w-4" /> Ignored, restore</Button>
                  ) : (
                    <>
                      <Button size="sm" variant="ghost" disabled={pending} onClick={() => run(() => ignoreItem(rfq, l.id, true))}><EyeOff className="h-4 w-4" /> Ignore</Button>
                      {!l.inMaster && <Button size="sm" variant="outline" disabled={pending} onClick={() => setAdding((a) => (a === l.id ? null : l.id))}><PackagePlus className="h-4 w-4" /> Add to item master</Button>}
                    </>
                  )}
                  <SourceButton s={l.source} />
                </div>
                {adding === l.id && <AddToMaster rfq={rfq} row={l} categories={categories} onDone={() => { setAdding(null); router.refresh(); }} />}
              </div>
            ))}
          </Card>
        ) : <p className="text-sm text-muted">Every entry maps to a line.</p>}
      </section>
    </div>
  );
}
