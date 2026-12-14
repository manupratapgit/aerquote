import Link from "next/link";
import { Clock, IndianRupee, PiggyBank, TriangleAlert } from "lucide-react";
import { Card } from "@/components/ui/card";
import { KpiCard } from "@/components/ui/kpi";
import { Pill } from "@/components/ui/pill";

export default function Dashboard() {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Good morning, Ananya</h1>
        <p className="mt-1 text-sm text-muted">Open sourcing events for Narmada Auto Components, Chakan and Hosur.</p>
      </div>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        <KpiCard tone="success" icon={<IndianRupee className="h-5 w-5" />} label="Spend under evaluation" value="n/a" />
        <KpiCard tone="brand" icon={<PiggyBank className="h-5 w-5" />} label="Savings identified" value="n/a" />
        <KpiCard tone="warning" icon={<TriangleAlert className="h-5 w-5" />} label="Open exceptions" value="n/a" />
        <KpiCard tone="brand" icon={<Clock className="h-5 w-5" />} label="Avg cycle days" value="n/a" />
      </div>
      <Card className="overflow-hidden">
        <div className="section-gradient px-5 py-3 text-[15px] font-semibold">Open RFQs</div>
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-line">
              {["RFQ", "Title", "Category", "Plant", "Vendors", "Due", "Status"].map((h) => (
                <th key={h} className="th px-5 py-3 text-left">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr className="h-row border-b border-line last:border-0 hover:bg-page">
              <td className="px-5 font-semibold">
                <Link href="/rfq/RFQ-MRO-26-0142" className="text-brand hover:underline">
                  RFQ-MRO-26-0142
                </Link>
              </td>
              <td className="px-5">MRO annual rate contract FY2026-27</td>
              <td className="px-5">MRO (4 categories)</td>
              <td className="px-5">Chakan, Hosur</td>
              <td className="num px-5">5</td>
              <td className="px-5">n/a</td>
              <td className="px-5">
                <Pill>In Progress</Pill>
              </td>
            </tr>
          </tbody>
        </table>
      </Card>
    </div>
  );
}
