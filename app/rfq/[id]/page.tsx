import { CalendarClock, CircleCheck, IndianRupee, PiggyBank, Sparkles, TriangleAlert, Timer } from "lucide-react";
import { GradientCard, IconTile } from "@/components/ui/card";
import { KpiCard } from "@/components/ui/kpi";
import { Pill } from "@/components/ui/pill";

export default function OverviewPage() {
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        <KpiCard tone="success" icon={<IndianRupee className="h-5 w-5" />} label="Like-for-like L1 total" value="n/a" />
        <KpiCard tone="brand" icon={<PiggyBank className="h-5 w-5" />} label="Savings vs last PO" value="n/a" />
        <KpiCard tone="warning" icon={<TriangleAlert className="h-5 w-5" />} label="Open red exceptions" value="n/a" />
        <KpiCard tone="brand" icon={<Timer className="h-5 w-5" />} label="Coverage" value="n/a" />
      </div>
      <GradientCard
        title="AI Summary & Recommendation"
        icon={
          <IconTile tone="brand" className="h-8 w-8">
            <Sparkles className="h-4 w-4" />
          </IconTile>
        }
      >
        <p className="text-sm leading-6 text-muted">
          No quotes have been read yet. Once vendor replies are extracted and normalized, Analyst summarizes the
          like-for-like position here, with coverage and every assumption it relied on.
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          <Pill tone="neutral">
            <CircleCheck className="h-3.5 w-3.5" /> Quality gate pending
          </Pill>
          <Pill tone="neutral">
            <CircleCheck className="h-3.5 w-3.5" /> 0 of 30 lines covered
          </Pill>
          <Pill tone="neutral">
            <CircleCheck className="h-3.5 w-3.5" /> FX not locked
          </Pill>
        </div>
      </GradientCard>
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
