import { CalendarClock, CircleCheck, IndianRupee, PiggyBank, Sparkles, TriangleAlert, Timer } from "lucide-react";
import { Card, GradientCard, IconTile } from "@/components/ui/card";
import { KpiCard } from "@/components/ui/kpi";

export default function OverviewPage() {
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        <KpiCard tone="success" icon={<IndianRupee className="h-5 w-5" />} label="Like-for-like L1 total" value="n/a" />
        <KpiCard tone="brand" icon={<PiggyBank className="h-5 w-5" />} label="Savings vs last PO" value="n/a" />
        <KpiCard tone="warning" icon={<TriangleAlert className="h-5 w-5" />} label="Open red exceptions" value="n/a" />
        <KpiCard tone="brand" icon={<Timer className="h-5 w-5" />} label="Coverage" value="n/a" />
      </div>
      <Card className="section-gradient flex gap-4 border-[#E9E1FF] p-6">
        <IconTile tone="brand" className="bg-white">
          <Sparkles className="h-5 w-5" />
        </IconTile>
        <div>
          <div className="text-[17px] font-semibold">AI Summary &amp; Recommendation</div>
          <p className="mt-2 text-sm leading-6 text-muted">
            No quotes have been read yet. Once vendor replies are extracted and normalized, Analyst summarizes the
            like-for-like position here, with coverage and every assumption it relied on.
          </p>
          <div className="mt-3 flex flex-wrap gap-5 text-sm text-muted">
            {["Quality gate pending", "0 of 30 lines covered", "FX not locked"].map((t) => (
              <span key={t} className="flex items-center gap-1.5">
                <CircleCheck className="h-4 w-4 text-muted" /> {t}
              </span>
            ))}
          </div>
        </div>
      </Card>
      <GradientCard
        title="RFQ Timelines"
        icon={
          <IconTile tone="brand" className="h-8 w-8">
            <CalendarClock className="h-4 w-4" />
          </IconTile>
        }
      >
        <p className="text-sm text-muted">Issue, response due, evaluation and award dates load with the seed (Phase 1).</p>
      </GradientCard>
    </div>
  );
}
