import { Card, IconTile } from "./card";
import { cn } from "@/lib/utils";

export function KpiCard({
  icon,
  tone,
  label,
  value,
  trend,
  trendTone = "success",
}: {
  icon: React.ReactNode;
  tone: "brand" | "success" | "warning" | "danger" | "info";
  label: string;
  value: React.ReactNode;
  trend?: string;
  trendTone?: "success" | "danger";
}) {
  return (
    <Card className="flex items-start gap-4 p-5">
      <IconTile tone={tone}>{icon}</IconTile>
      <div className="min-w-0">
        <div className="text-sm text-muted">{label}</div>
        <div className="num mt-1 text-2xl font-semibold text-ink">{value}</div>
        {trend && (
          <div className={cn("mt-1 text-xs", trendTone === "success" ? "text-success" : "text-danger")}>{trend}</div>
        )}
      </div>
    </Card>
  );
}
