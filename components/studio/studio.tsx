"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { ClipboardList, FileText, Loader2, Paperclip, Plus, Send, ShoppingCart, Sparkles, Trash2, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, GradientCard, IconTile } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { addDays, applyOps, blockers, MAX_DUE_DAYS, todayIST, CONTRACT_TYPES, DELIVERY_PLANS, intakeSteps, isSpot, missingFields, noAlternates, PLANTS, proposeLines, standardQuestionnaire, unitsFor, type MasterItem, type StudioQuestion, type StudioState } from "@/lib/studio/studio";
import { attachLines, copilotEdit, sendToVendors } from "@/app/(buyer)/rfq/new/actions";

type Msg = { role: "copilot" | "buyer"; text: string; chips?: string[]; step?: string; multi?: boolean; tone?: "warn" | "ok" };

const blank = (terms: Record<string, unknown>): StudioState => ({
  title: "New RFQ", categories: [], plant: null, contract_type: null, delivery_plan: null, due_date: null, lines: [], questionnaire: [], terms, intake_done: [],
});

export interface StudioVendor {
  id: string;
  short_code: string;
  name: string;
  city: string | null;
  is_incumbent: boolean;
}

export function Studio({ master: initialMaster, questionnaire, terms, templateCode, vendors }: { master: MasterItem[]; questionnaire: StudioQuestion[]; terms: Record<string, unknown>; templateCode: string; vendors: StudioVendor[] }) {
  const [master, setMaster] = useState(initialMaster);
  const categories = useMemo(() => [...new Set(master.map((m) => m.category))], [master]);
  const steps = useMemo(() => intakeSteps(categories), [categories]);
  const byCode = useMemo(() => new Map(master.map((m) => [m.code, m])), [master]);
  const [s, setS] = useState<StudioState>(() => blank(terms));
  const [msgs, setMsgs] = useState<Msg[]>([
    { role: "copilot", text: `Hello Ananya. Let's build the RFQ. I will ask a few questions; you can skip any of them, fill in the template on the right yourself, or type a change at any time, like "add 200 V-belts", "rename to Lubricants Q1 spot buy", "deliver to Hosur" or "add the questionnaire". To add many lines at once, attach an Excel or CSV line list with the paperclip.` },
    { role: "copilot", text: steps[0].ask, chips: steps[0].chips, step: steps[0].key, multi: true },
  ]);
  const [picked, setPicked] = useState<string[]>([]);
  const [input, setInput] = useState("");
  const [sent, setSent] = useState<{ code: string; title: string; invites: { vendor: string; link: string }[] } | null>(null);
  const [chosen, setChosen] = useState<string[]>(() => vendors.map((v) => v.id));
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const endRef = useRef<HTMLDivElement>(null);
  const say = (...m: Msg[]) => {
    setMsgs((x) => [...x.map((y) => ({ ...y, chips: undefined })), ...m]);
    setTimeout(() => { endRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" }); }, 50);
  };

  const askNext = (st: StudioState): Msg[] => {
    const next = steps.find((x) => !st.intake_done.includes(x.key));
    if (!next) return [];
    if (next.key === "lines") {
      const all = proposeLines(master, st.categories);
      const before = all.filter((l) => l.annual_qty != null).length;
      if (!st.categories.length) return askNext({ ...st, intake_done: [...st.intake_done, "lines"] });
      return [{ role: "copilot", text: `From your item master I can propose ${all.length} lines in ${st.categories.join(", ")}. ${before} of them were on ${templateCode}; I will carry over last year's quantities for those.`, chips: next.chips, step: "lines" }];
    }
    return [{ role: "copilot", text: next.ask, chips: next.chips, step: next.key, multi: next.multi }];
  };

  const checks = (st: StudioState): Msg[] => {
    const miss = missingFields(st);
    const noAlt = noAlternates(st, master);
    const out: Msg[] = [];
    if (miss.length) out.push({ role: "copilot", tone: "warn", text: `To compare vendors like for like I still need: ${miss.map((m) => `line ${m.line_no} ${m.fields.join(" and ")}`).join("; ")}. Fill them in the table, or tell me (for example "line 3 qty 400").` });
    if (noAlt.length) out.push({ role: "copilot", text: `${noAlt.length} lines have no approved alternate makes in the item master (lines ${noAlt.join(", ")}). Vendors offering other makes there will be flagged for engineering review.` });
    return out;
  };

  const answer = (step: string, value: string | string[] | null) => {
    let st = { ...s, intake_done: [...s.intake_done, step] };
    const label = value == null ? "Skip" : Array.isArray(value) ? value.join(", ") : value;
    const extra: Msg[] = [];
    if (value != null) {
      if (step === "category") st = { ...st, categories: value as string[], title: `${(value as string[]).length > 1 ? "MRO" : (value as string[])[0]} rate contract` };
      if (step === "plant") st = { ...st, plant: value as string };
      if (step === "contract_type") st = { ...st, contract_type: value as string, title: `${st.title.replace(/ rate contract| spot buy| framework.*/i, "")} ${(value as string).toLowerCase()}`.trim() };
      if (step === "delivery_plan") st = { ...st, delivery_plan: value as string };
      if (step === "lines") {
        st = { ...st, lines: proposeLines(master, st.categories, value === "Only items bought last year") };
        extra.push({ role: "copilot", tone: "ok", text: `Added ${st.lines.length} lines.` }, ...checks(st));
      }
      if (step === "questionnaire") {
        const qs = standardQuestionnaire(questionnaire, st.categories);
        st = { ...st, questionnaire: qs, terms };
        extra.push({ role: "copilot", tone: "ok", text: `Added ${qs.length} questions (${qs.filter((q) => q.is_gate).length} are pass/fail gates) and the standard terms: price basis, validity, payment and delivery. Review the template, then Send to vendors.` });
      }
    }
    setS(st);
    setPicked([]);
    say({ role: "buyer", text: label }, ...extra, ...askNext(st));
  };

  const loadTemplate = () => {
    const st: StudioState = {
      ...blank(terms), title: "MRO annual rate contract CY2028", categories, plant: "Chakan (Pune), Hosur", contract_type: "Annual rate contract", delivery_plan: "Monthly call-offs",
      lines: proposeLines(master, categories, true), questionnaire, terms, intake_done: steps.map((x) => x.key),
    };
    setS(st);
    say({ role: "buyer", text: `Start from ${templateCode}` }, { role: "copilot", tone: "ok", text: `Loaded ${st.lines.length} lines, ${questionnaire.length} questions and the terms from ${templateCode}. Change anything by typing, or edit the table.` }, ...checks(st));
  };

  const edit = (fn: (st: StudioState) => StudioState) => setS((x) => fn(x));
  const send = () => {
    if (!input.trim()) return;
    const text = input.trim();
    setInput("");
    say({ role: "buyer", text });
    start(async () => {
      setErr(null);
      const r = await copilotEdit(s, text);
      if (!r.ok) return say({ role: "copilot", tone: "warn", text: r.error });
      setS(r.state);
      const ready: Msg[] = r.blockers == null ? [] : r.blockers.length
        ? [{ role: "copilot", tone: "warn", text: `Not ready to send yet. ${r.blockers.join(" ")}` }]
        : [{ role: "copilot", tone: "ok", text: "Everything needed is in place. Review the template, then click Send to vendors below it." }];
      say(...(r.reply ? [{ role: "copilot" as const, text: `${r.reply}${r.cached ? " (cached)" : ""}` }] : []), ...(r.applied.length ? [{ role: "copilot" as const, tone: "ok" as const, text: r.applied.join(" ") }] : []), ...(r.rejected.length ? [{ role: "copilot" as const, tone: "warn" as const, text: r.rejected.join(" ") }] : []), ...checks(r.state), ...askNext(r.state).filter(() => r.blockers == null), ...ready);
    });
  };

  // a line list attached in the chat: Excel or CSV with an item code and a quantity per row
  const fileRef = useRef<HTMLInputElement>(null);
  const attach = (file: File | undefined) => {
    if (!file) return;
    say({ role: "buyer", text: `Attached ${file.name}` });
    const fd = new FormData();
    fd.set("file", file);
    start(async () => {
      setErr(null);
      const r = await attachLines(s, fd);
      if (fileRef.current) fileRef.current.value = "";
      if (!r.ok) return say({ role: "copilot", tone: "warn", text: r.error });
      setMaster(r.master);
      setS(r.state);
      say(
        ...(r.created.length ? [{ role: "copilot" as const, tone: "ok" as const, text: `Added ${r.created.length} new item${r.created.length === 1 ? "" : "s"} to the item master: ${r.created.join(", ")}. Part numbers stay unverified until checked.` }] : []),
        ...(r.applied.length ? [{ role: "copilot" as const, tone: "ok" as const, text: r.applied.join(" ") }] : [{ role: "copilot" as const, tone: "warn" as const, text: "No lines were added from the file." }]),
        ...(r.rejected.length ? [{ role: "copilot" as const, tone: "warn" as const, text: r.rejected.join(" ") }] : []),
        ...checks(r.state), ...askNext(r.state),
      );
    });
  };

  const current = msgs[msgs.length - 1];
  const miss = missingFields(s);
  const block = blockers(s);
  const setField = (field: "plant" | "contract_type" | "delivery_plan", key: string, v: string) =>
    edit((x) => ({ ...x, [field]: v || null, intake_done: v && !x.intake_done.includes(key) ? [...x.intake_done, key] : x.intake_done }));
  const [addCode, setAddCode] = useState("");

  return (
    <div className="grid gap-4 xl:grid-cols-[420px_1fr]">
      {/* ---------------- co-pilot */}
      <Card className="flex h-[480px] flex-col overflow-hidden xl:h-[calc(100vh-220px)] xl:min-h-[560px]">
        <div className="section-gradient flex items-center gap-3 px-4 py-3">
          <IconTile><Sparkles className="h-5 w-5" /></IconTile>
          <div className="flex-1 font-semibold">Co-pilot</div>
          {!s.lines.length && <Button size="sm" variant="outline" onClick={loadTemplate}>Start from {templateCode}</Button>}
        </div>
        <div className="flex-1 space-y-3 overflow-y-auto p-4">
          {msgs.map((m, i) => (
            <div key={i} className={cn("flex gap-2", m.role === "buyer" && "justify-end")}>
              {m.role === "copilot" && <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand text-white"><Sparkles className="h-3.5 w-3.5" /></span>}
              <div className={cn("max-w-[85%] rounded-card px-3 py-2 text-sm", m.role === "buyer" ? "bg-brand-soft" : m.tone === "warn" ? "bg-warning-soft" : m.tone === "ok" ? "bg-success-soft" : "bg-page")}>
                {m.text}
                {m.chips && i === msgs.length - 1 && m.step && (
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    {m.chips.map((c) => (
                      <button
                        key={c}
                        onClick={() => (m.multi ? setPicked((p) => (p.includes(c) ? p.filter((x) => x !== c) : [...p, c])) : answer(m.step!, c))}
                        className={cn("rounded-full border px-3 py-1 text-xs", m.multi && picked.includes(c) ? "border-brand bg-brand text-white" : "border-line bg-white hover:border-brand")}
                      >
                        {c}
                      </button>
                    ))}
                    {m.multi && <Button size="sm" disabled={!picked.length} onClick={() => answer(m.step!, picked)}>Done</Button>}
                    <button onClick={() => answer(m.step!, null)} className="ml-auto text-xs font-medium text-brand hover:underline">Skip</button>
                  </div>
                )}
              </div>
            </div>
          ))}
          {pending && <div className="flex items-center gap-2 text-xs text-muted"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Reading your request</div>}
          <div ref={endRef} />
        </div>
        <div className="border-t border-line p-3">
          <div className="flex items-center gap-2 rounded-full border border-line bg-white px-3 py-1.5">
            <input ref={fileRef} type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={(e) => attach(e.target.files?.[0])} />
            <button onClick={() => fileRef.current?.click()} disabled={pending || !!sent} title="Attach a line list: Excel or CSV with an item code and a quantity per row. New item codes with the item master columns are added to the master." aria-label="Attach a line list (Excel or CSV)" className="text-muted hover:text-brand disabled:opacity-40"><Paperclip className="h-4 w-4" /></button>
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && send()}
              placeholder={current?.chips ? "Or type a change, e.g. add 200 V-belts..." : "What's on your mind..."}
              className="flex-1 bg-transparent text-sm outline-none"
              disabled={pending || !!sent}
            />
            <button onClick={send} disabled={pending || !input.trim()} className="text-brand disabled:text-muted" aria-label="Send"><Send className="h-4 w-4" /></button>
          </div>
        </div>
      </Card>

      {/* ---------------- template */}
      <div className="min-w-0 space-y-4">
        <GradientCard title="Scope" icon={<IconTile><FileText className="h-5 w-5" /></IconTile>} right={<span className="text-xs text-muted">{[s.categories.length, s.plant, s.contract_type, s.delivery_plan].filter(Boolean).length} of 4 set</span>}>
          <div className="grid gap-3 md:grid-cols-2">
            <label className="text-xs font-medium text-muted md:col-span-2">Title<input value={s.title} onChange={(e) => edit((x) => ({ ...x, title: e.target.value }))} className="mt-1 w-full rounded-input border border-line px-3 py-2 text-sm text-ink" /></label>
            <div className="text-xs font-medium text-muted md:col-span-2">
              Categories
              <div className="mt-1 flex flex-wrap gap-1.5">
                {categories.map((c) => {
                  const on = s.categories.includes(c);
                  return (
                    <button key={c} onClick={() => edit((x) => ({ ...x, categories: on ? x.categories.filter((y) => y !== c) : [...x.categories, c], intake_done: x.intake_done.includes("category") ? x.intake_done : [...x.intake_done, "category"] }))}
                      className={cn("rounded-full border px-3 py-1 text-xs", on ? "border-brand bg-brand text-white" : "border-line bg-white text-ink hover:border-brand")}>{c}</button>
                  );
                })}
              </div>
            </div>
            <Select label="Plant" value={s.plant} options={PLANTS} onChange={(v) => setField("plant", "plant", v)} />
            <Select label="Contract type" value={s.contract_type} options={CONTRACT_TYPES} onChange={(v) => setField("contract_type", "contract_type", v)} />
            <Select label="Delivery plan" value={s.delivery_plan} options={DELIVERY_PLANS} onChange={(v) => setField("delivery_plan", "delivery_plan", v)} />
            <label className="text-xs font-medium text-muted">Quote due<input type="date" min={addDays(todayIST(), 1)} max={addDays(todayIST(), MAX_DUE_DAYS)} value={s.due_date ?? ""} onChange={(e) => edit((x) => ({ ...x, due_date: e.target.value || null }))} className="mt-1 w-full rounded-input border border-line px-3 py-2 text-sm text-ink" /></label>
          </div>
        </GradientCard>

        <GradientCard title={<span>Items / Line Items <span className="ml-1 text-xs font-normal text-muted">{s.lines.length} items</span></span>} icon={<IconTile><ShoppingCart className="h-5 w-5" /></IconTile>}
          right={
            <div className="flex items-center gap-2">
              <select value={addCode} onChange={(e) => setAddCode(e.target.value)} className="max-w-[260px] rounded-input border border-line bg-white px-2 py-1.5 text-xs">
                <option value="">Add from item master...</option>
                {master.filter((m) => !s.lines.some((l) => l.item_code === m.code)).map((m) => <option key={m.code} value={m.code}>{m.code} · {m.description.slice(0, 40)}</option>)}
              </select>
              <Button size="sm" disabled={!addCode} onClick={() => { const r = applyOps(s, [{ op: "add", item_code: addCode, annual_qty: null, uom: null, notes: null }], master); setS(r.state); setAddCode(""); }}><Plus className="h-4 w-4" /> Add Item</Button>
            </div>
          }>
          {s.lines.length === 0 ? <p className="text-sm text-muted">No lines yet. Answer the co-pilot, add from the item master, or start from {templateCode}.</p> : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr className="text-left text-[11px] uppercase tracking-wide text-muted"><th className="py-2">#</th><th>Item</th><th>Make / part no.</th><th>Unit</th><th className="text-right">{isSpot(s) ? "Quantity" : "Annual qty"}</th><th>Alternates</th><th /></tr></thead>
                <tbody>
                  {s.lines.map((l, i) => {
                    const it = byCode.get(l.item_code)!;
                    const bad = miss.find((m) => m.line_no === i + 1);
                    return (
                      <tr key={l.item_code} className="border-t border-line">
                        <td className="py-2 pr-2 text-muted">{i + 1}</td>
                        <td className="py-2 pr-2"><div className="font-medium">{it.code}</div><div className="max-w-[280px] truncate text-xs text-muted">{it.description}</div></td>
                        <td className="pr-2 text-xs">{[it.manufacturer, it.mpn].filter(Boolean).join(" ") || "Any make"}</td>
                        <td className="pr-2">
                          <select value={l.uom ?? ""} onChange={(e) => edit((x) => ({ ...x, lines: x.lines.map((y, j) => (j === i ? { ...y, uom: e.target.value || null } : y)) }))} className="rounded-input border border-line px-1.5 py-1 text-xs">
                            <option value="">Unit...</option>
                            {unitsFor(it).map((u) => <option key={u}>{u}</option>)}
                          </select>
                        </td>
                        <td className="pr-2 text-right">
                          <input type="number" min={1} value={l.annual_qty ?? ""} placeholder="Needed" onChange={(e) => edit((x) => ({ ...x, lines: x.lines.map((y, j) => (j === i ? { ...y, annual_qty: e.target.value ? Number(e.target.value) : null } : y)) }))}
                            className={cn("w-24 rounded-input border px-2 py-1 text-right text-xs tabular-nums", bad?.fields.includes("annual quantity") ? "border-warning bg-warning-soft" : "border-line")} />
                        </td>
                        <td className="text-xs text-muted">{it.approved_alternates.length ? `${it.approved_alternates.length} approved` : "None"}</td>
                        <td><button aria-label={`Remove line ${i + 1}`} onClick={() => edit((x) => ({ ...x, lines: x.lines.filter((_, j) => j !== i) }))} className="p-1 text-muted hover:text-danger"><Trash2 className="h-4 w-4" /></button></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          {miss.length > 0 && <p className="mt-3 flex items-center gap-1.5 text-xs text-warning"><TriangleAlert className="h-3.5 w-3.5" /> {miss.length} lines need a quantity or unit before sending.</p>}
        </GradientCard>

        <GradientCard title={<span>Questionnaire <span className="ml-1 text-xs font-normal text-muted">{s.questionnaire.length} questions · {s.questionnaire.filter((q) => q.is_gate).length} gates</span></span>} icon={<IconTile><ClipboardList className="h-5 w-5" /></IconTile>}>
          {s.questionnaire.length === 0 ? (
            <div className="flex flex-wrap items-center gap-3">
              <p className="flex-1 text-sm text-muted">Not added yet. Vendors answer it in their own format; the gates (GST, ISO 9001, authorised dealer) decide who qualifies.</p>
              <Button size="sm" variant="outline" onClick={() => edit((x) => ({ ...x, questionnaire: standardQuestionnaire(questionnaire, x.categories), terms, intake_done: x.intake_done.includes("questionnaire") ? x.intake_done : [...x.intake_done, "questionnaire"] }))}><Plus className="h-4 w-4" /> Add standard questionnaire and terms</Button>
            </div>
          ) : (
            <ol className="space-y-1.5 text-sm">
              {s.questionnaire.map((q) => <li key={q.q_no} className="flex gap-2"><span className="w-6 text-muted">Q{q.q_no}</span><span className="flex-1">{q.text}</span>{q.is_gate && <span className="h-fit rounded-full bg-brand-soft px-2 py-0.5 text-[10px] font-semibold text-brand">GATE</span>}</li>)}
            </ol>
          )}
          {Object.keys(s.terms).length > 0 && s.questionnaire.length > 0 && (
            <div className="mt-4 rounded-input bg-page p-3 text-xs">
              <div className="mb-1 font-semibold">Terms</div>
              <ul className="space-y-0.5 text-muted">{Object.entries(s.terms).map(([k, v]) => <li key={k}><span className="text-ink">{k.replace(/_/g, " ")}:</span> {String(v)}</li>)}</ul>
            </div>
          )}
        </GradientCard>

        <Card className="flex flex-wrap items-center gap-3 p-4">
          {sent ? (
            <div className="w-full space-y-2 text-sm">
              <div className="font-semibold text-success">{sent.code} &ldquo;{sent.title}&rdquo; sent to {sent.invites.length} vendor{sent.invites.length === 1 ? "" : "s"} (stub: logged, nothing emailed). Status: Sent.</div>
              <ul className="space-y-0.5 text-xs text-muted">{sent.invites.map((x) => <li key={x.vendor}>{x.vendor}: AerSell link {x.link}</li>)}</ul>
              <div className="flex flex-wrap gap-4">
                <Link href={`/rfq/${sent.code}/rfx`} className="font-medium text-brand hover:underline">View RFx</Link>
                <Link href={`/rfq/${sent.code}`} className="text-brand hover:underline">Open {sent.code}</Link>
              </div>
            </div>
          ) : (
            <>
              <div className="w-full">
                <div className="mb-1.5 flex items-center gap-2 text-sm font-semibold">
                  Send to <span className="text-xs font-normal text-muted">{chosen.length} of {vendors.length} vendors</span>
                  <button onClick={() => setChosen(chosen.length === vendors.length ? [] : vendors.map((v) => v.id))} className="ml-auto text-xs font-medium text-brand hover:underline">{chosen.length === vendors.length ? "Clear all" : "Select all"}</button>
                </div>
                <div className="grid gap-1.5 sm:grid-cols-2">
                  {vendors.map((v) => {
                    const on = chosen.includes(v.id);
                    return (
                      <label key={v.id} className={cn("flex cursor-pointer items-center gap-2 rounded-input border px-3 py-2 text-sm", on ? "border-brand bg-brand-soft" : "border-line bg-white")}>
                        <input type="checkbox" checked={on} onChange={() => setChosen((c) => (on ? c.filter((x) => x !== v.id) : [...c, v.id]))} className="accent-[var(--color-brand)]" />
                        <span className="text-xs text-muted">{v.short_code}</span>
                        <span className="flex-1 truncate">{v.name}</span>
                        <span className="text-xs text-muted">{v.city}{v.is_incumbent ? " · incumbent" : ""}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
              <div className="flex-1 text-xs text-muted">Sending creates the RFQ, sets its status to Sent and logs one invitation per chosen vendor with their AerSell link. No email leaves the app.</div>
              {(block.length > 0 || chosen.length === 0) && (
                <ul className="w-full space-y-0.5 text-sm text-warning">
                  {[...block, ...(chosen.length ? [] : ["Pick at least one vendor."])].map((b) => <li key={b} className="flex items-start gap-1.5"><TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />{b}</li>)}
                </ul>
              )}
              {err && <div className="w-full text-sm text-danger">{err}</div>}
              <Button disabled={pending || block.length > 0 || chosen.length === 0} onClick={() => start(async () => { setErr(null); const r = await sendToVendors(s, chosen); if (!r.ok) return setErr(r.error); setSent({ code: r.code, title: r.title, invites: r.invites }); say({ role: "copilot", tone: "ok", text: `Sent ${r.code} "${r.title}" to ${r.invites.length} vendor${r.invites.length === 1 ? "" : "s"}.` }); })}>
                <Send className="h-4 w-4" /> Send to vendors
              </Button>
            </>
          )}
        </Card>
      </div>
    </div>
  );
}

function Select({ label, value, options, onChange }: { label: string; value: string | null; options: string[]; onChange: (v: string) => void }) {
  return (
    <label className="text-xs font-medium text-muted">
      {label}
      <select value={value ?? ""} onChange={(e) => onChange(e.target.value)} className={cn("mt-1 w-full rounded-input border border-line bg-white px-3 py-2 text-sm", value ? "text-ink" : "text-muted")}>
        <option value="">Choose, or ask the co-pilot</option>
        {options.map((o) => <option key={o} value={o}>{o}</option>)}
      </select>
    </label>
  );
}
