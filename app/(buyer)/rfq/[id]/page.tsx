import Link from "next/link";
import { notFound } from "next/navigation";
import { CalendarClock, CircleCheck, CircleDashed, IndianRupee, PiggyBank, Sparkles, TriangleAlert, Timer } from "lucide-react";
import { Card, GradientCard, IconTile } from "@/components/ui/card";
import { KpiCard } from "@/components/ui/kpi";
import { getRfxByCode } from "@/lib/server/inbox";
import { loadRfxSummary } from "@/lib/server/overview";
import { formatINRCompact } from "@/lib/format";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" }) : "n/a");

export default async function OverviewPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const rfx = await getRfxByCode(id);
  if (!rfx) notFound();
  const s = await loadRfxSummary(rfx);
  const q = s.qualified;
  const hasQuotes = s.filesRead > 0 && s.covered > 0;
  const passing = s.gates.filter((g) => g.gate === "pass").map((g) => `${g.name} (${g.code})`);

  const chips: { ok: boolean; text: string }[] = hasQuotes
    ? [
        s.gateQuestions === 0
          ? { ok: true, text: "No quality gate: every vendor is treated as qualified" }
          : { ok: passing.length > 0, text: passing.length ? `Quality gate applied: ${passing.join(", ")} pass` : "No vendor passes the quality gate yet" },
        { ok: q.lines_covered === s.linesTotal, text: `${q.lines_covered} of ${s.linesTotal} lines covered by qualified vendors` },
        { ok: true, text: `FX locked ${day(s.fx.fxDate)} at ${s.fx.fxUsdInr}` },
      ]
    : [
        s.gateQuestions === 0 ? { ok: true, text: "No quality gate: every vendor is treated as qualified" } : { ok: false, text: "Quality gate pending" },
        { ok: false, text: `0 of ${s.linesTotal} lines covered` },
        { ok: false, text: "FX not locked" },
      ];

  const steps = [
    { label: "Issued", date: day(s.issuedOn), done: !!s.issuedOn },
    { label: "Quotes due", date: day(s.dueDate), done: s.dueDate ? new Date(s.dueDate) < new Date() : false },
    { label: `Replies read (${s.filesRead} of ${s.filesTotal} files, ${s.vendorsReplied} of ${s.vendorsTotal} vendors)`, date: s.lastReply ? `last ${day(s.lastReply)}` : "none yet", done: s.filesRead > 0 },
    { label: "Evaluation", date: s.open ? `${s.open} open exceptions` : hasQuotes ? "clear" : "not started", done: hasQuotes && s.openRed === 0 },
    { label: "Award", date: s.award ? `${s.award.code}, ${day(s.award.at)}` : "not yet", done: !!s.award },
  ];

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        <KpiCard tone="success" icon={<IndianRupee className="h-5 w-5" />} label="Qualified L1 total" value={hasQuotes ? formatINRCompact(q.total) : "n/a"} trend={hasQuotes ? `${q.lines_covered} of ${s.linesTotal} lines · ex-GST` : s.filesRead ? "No countable price yet" : "No quotes read yet"} />
        <KpiCard tone="brand" icon={<PiggyBank className="h-5 w-5" />} label="Savings vs last PO" value={hasQuotes ? formatINRCompact(q.savings) : "n/a"} trend={hasQuotes && q.savings_pct != null ? `${q.savings_pct}% on the same lines` : undefined} trendTone={q.savings >= 0 ? "success" : "danger"} />
        <KpiCard tone="warning" icon={<TriangleAlert className="h-5 w-5" />} label="Open red exceptions" value={s.filesRead ? s.openRed : "n/a"} trend={s.filesRead ? `${s.openAmber} amber also open` : undefined} trendTone="danger" />
        <KpiCard tone="brand" icon={<Timer className="h-5 w-5" />} label="Coverage" value={`${s.covered} of ${s.linesTotal}`} trend="lines with at least one countable price" />
      </div>

      <Card className="section-gradient flex gap-4 border-[#E9E1FF] p-6">
        <IconTile tone="brand" className="bg-white"><Sparkles className="h-5 w-5" /></IconTile>
        <div className="min-w-0">
          <div className="text-[17px] font-semibold">Summary &amp; Recommendation</div>
          {hasQuotes ? (
            <p className="mt-2 text-sm leading-6 text-ink">
              Lowest countable price per line among {s.gateQuestions === 0 ? "all vendors (this RFQ has no quality gate)" : <>vendors that pass the quality gate ({passing.join(", ") || "none"})</>} comes to <b>{formatINRCompact(q.total)}</b> a year on {q.lines_covered} of {s.linesTotal} lines,
              {" "}{q.savings >= 0 ? "saving" : "costing"} {formatINRCompact(Math.abs(q.savings))}{q.savings_pct != null ? ` (${Math.abs(q.savings_pct)}%)` : ""} against last PO prices.
              {q.by_vendor[0] && <> {q.by_vendor.map((v) => `${v.name ?? v.vendor} ${v.share_pct}%`).join(", ")} of value.</>}
              {s.gateQuestions > 0 && <>{" "}Across all vendors, unqualified ones included, L1 would be {formatINRCompact(s.anyL1.total)}; the difference is the price of the quality gate.</>}
              {s.openRed > 0 && <> {s.openRed} red exceptions are still open: resolve or ask vendors before award.</>}
            </p>
          ) : (
            <p className="mt-2 text-sm leading-6 text-muted">
              {s.filesRead
                ? <>Replies from {s.vendorsReplied} of {s.vendorsTotal} vendors are read, but no price can be counted yet: each one is assumed, unreadable or held out as an outlier until it is confirmed. {s.open} exceptions are open; <Link href={`/rfq/${id}/exceptions`} className="text-brand hover:underline">resolve them or ask the vendors</Link>.</>
                : "No quotes have been read yet. Once vendor replies are read and normalized, this card shows the qualified L1 position, coverage and savings."}
            </p>
          )}
          <p className="mt-1 text-xs text-muted">Computed from normalized quotes, not written by a model. <Link href={`/analyst?rfq=${id}`} className="text-brand hover:underline">Ask the Analyst</Link> to explain or compare scenarios.</p>
          <div className="mt-3 flex flex-wrap gap-5 text-sm">
            {chips.map((c) => (
              <span key={c.text} className={cn("flex items-center gap-1.5", c.ok ? "text-success" : "text-muted")}>
                {c.ok ? <CircleCheck className="h-4 w-4" /> : <CircleDashed className="h-4 w-4" />} {c.text}
              </span>
            ))}
          </div>
        </div>
      </Card>

      <div id="timeline" className="scroll-mt-4" />
      <GradientCard title="RFQ Timelines" icon={<IconTile tone="brand" className="h-8 w-8"><CalendarClock className="h-4 w-4" /></IconTile>}>
        <ol className="grid gap-3 md:grid-cols-5">
          {steps.map((st) => (
            <li key={st.label} className="flex gap-2">
              {st.done ? <CircleCheck className="mt-0.5 h-4 w-4 shrink-0 text-success" /> : <CircleDashed className="mt-0.5 h-4 w-4 shrink-0 text-muted" />}
              <div>
                <div className="text-sm font-medium">{st.label}</div>
                <div className="text-xs text-muted">{st.date}</div>
              </div>
            </li>
          ))}
        </ol>
      </GradientCard>
    </div>
  );
}
