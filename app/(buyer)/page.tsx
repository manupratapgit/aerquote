import Link from "next/link";
import { RowLink } from "@/components/ui/row-link";
import { Clock, IndianRupee, PiggyBank, Plus, TriangleAlert } from "lucide-react";
import { Card } from "@/components/ui/card";
import { KpiCard } from "@/components/ui/kpi";
import { Pill } from "@/components/ui/pill";
import { Button } from "@/components/ui/button";
import { db } from "@/lib/server/db";
import { loadRfxSummary } from "@/lib/server/overview";
import { formatINRCompact } from "@/lib/format";

export const dynamic = "force-dynamic";

const STATUS: Record<string, { label: string; tone: "brand" | "success" | "info" | "neutral" }> = {
  draft: { label: "Draft", tone: "neutral" },
  sent: { label: "Sent", tone: "info" },
  in_progress: { label: "In Progress", tone: "brand" },
  awarded: { label: "Awarded", tone: "success" },
};

const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "n/a");

export default async function Dashboard() {
  const rfxs = (await db().from("rfx").select("id, code, title, category, plant, due_date, status, created_at").order("created_at")).data ?? [];
  const sums = await Promise.all(rfxs.map((r) => loadRfxSummary(r)));
  const rows = rfxs.map((r, i) => ({ ...r, s: sums[i] }));
  const live = rows.filter((r) => r.s.covered > 0);
  const spend = live.reduce((t, r) => t + (r.s.award?.total ?? r.s.qualified.total), 0);
  const savings = live.reduce((t, r) => t + r.s.qualified.savings, 0);
  const open = rows.reduce((t, r) => t + r.s.open, 0);
  const awarded = rows.filter((r) => r.s.award && r.s.issuedOn);
  const cycle = awarded.length ? Math.round(awarded.reduce((t, r) => t + (new Date(r.s.award!.at).getTime() - new Date(r.s.issuedOn!).getTime()) / 864e5, 0) / awarded.length) : null;
  const openDays = rows.filter((r) => !r.s.award && r.s.issuedOn).map((r) => Math.round((Date.now() - new Date(r.s.issuedOn!).getTime()) / 864e5));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Good morning, Ananya</h1>
          <p className="mt-1 text-sm text-muted">Open sourcing events for Narmada Auto Components, Chakan and Hosur.</p>
        </div>
        <Link href="/rfq/new"><Button><Plus className="h-4 w-4" /> New RFQ</Button></Link>
      </div>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        <KpiCard tone="success" icon={<IndianRupee className="h-5 w-5" />} label="Spend under evaluation" value={live.length ? formatINRCompact(spend) : "n/a"} trend={live.length ? `qualified L1 or awarded, ${live.length} RFQ${live.length === 1 ? "" : "s"}` : "No quotes read yet"} />
        <KpiCard tone="brand" icon={<PiggyBank className="h-5 w-5" />} label="Savings identified" value={live.length ? formatINRCompact(savings) : "n/a"} trend={live.length ? "vs last PO, same lines" : undefined} trendTone={savings >= 0 ? "success" : "danger"} />
        <KpiCard tone="warning" icon={<TriangleAlert className="h-5 w-5" />} label="Open exceptions" value={open} trend={`${rows.reduce((t, r) => t + r.s.openRed, 0)} red`} trendTone="danger" />
        <KpiCard tone="brand" icon={<Clock className="h-5 w-5" />} label={cycle != null ? "Avg cycle days" : "Days open"} value={cycle ?? (openDays.length ? Math.max(...openDays) : "n/a")} trend={cycle != null ? "issue to award" : openDays.length ? "oldest open RFQ, since issue" : undefined} />
      </div>
      <Card className="overflow-hidden">
        <div className="section-gradient px-5 py-3 text-[15px] font-semibold">RFQs</div>
        {rows.length === 0 ? (
          <div className="p-8 text-center text-sm text-muted">No RFQs yet. <Link href="/rfq/new" className="text-brand hover:underline">Create one in RFx Studio</Link>, or run npm run db:seed for the demo.</div>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-line">
                {["RFQ", "Title", "Category", "Plant", "Replies", "Due", "Open exceptions", "Status"].map((h) => <th key={h} className="th px-5 py-3 text-left">{h}</th>)}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const st = STATUS[r.status] ?? STATUS.draft;
                return (
                  <RowLink key={r.id} href={`/rfq/${r.code}`} className="h-row border-b border-line last:border-0 hover:bg-page">
                    <td className="whitespace-nowrap px-5 font-semibold"><Link href={`/rfq/${r.code}`} className="text-brand hover:underline">{r.code}</Link></td>
                    <td className="px-5">{r.title}</td>
                    <td className="px-5 text-xs text-muted">{r.category ?? "n/a"}</td>
                    <td className="px-5">{r.plant ?? "n/a"}</td>
                    <td className="num whitespace-nowrap px-5">{r.s.vendorsReplied} of {r.s.vendorsTotal}</td>
                    <td className="whitespace-nowrap px-5">{day(r.due_date)}</td>
                    <td className="num px-5">{r.s.open ? <span className={r.s.openRed ? "text-danger" : "text-warning"}>{r.s.open}{r.s.openRed ? ` (${r.s.openRed} red)` : ""}</span> : "0"}</td>
                    <td className="px-5"><Pill tone={st.tone}>{st.label}</Pill></td>
                  </RowLink>
                );
              })}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  );
}
