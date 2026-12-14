import { cn } from "@/lib/utils";

export type QuoteStatus =
  | "confirmed"
  | "converted"
  | "inferred"
  | "assumed"
  | "conflicting"
  | "outlier"
  | "low_confidence"
  | "missing"
  | "alternate"
  | "accepted_by_buyer";

const statusStyles: Record<QuoteStatus, { label: string; cls: string }> = {
  confirmed: { label: "CONFIRMED", cls: "border border-success text-success bg-white" },
  converted: { label: "CONVERTED", cls: "bg-info-soft text-info" },
  inferred: { label: "INFERRED", cls: "bg-warning-soft text-warning" },
  assumed: { label: "ASSUMED", cls: "bg-warning-soft text-warning" },
  low_confidence: { label: "LOW CONFIDENCE", cls: "bg-warning-soft text-warning" },
  conflicting: { label: "CONFLICT", cls: "bg-danger-soft text-danger" },
  outlier: { label: "OUTLIER", cls: "bg-danger-soft text-danger" },
  missing: { label: "MISSING", cls: "bg-neutral-soft text-muted" },
  alternate: { label: "ALTERNATE", cls: "bg-alt-soft text-alt" },
  accepted_by_buyer: { label: "ACCEPTED", cls: "border border-brand text-brand bg-white" },
};

export function StatusPill({ status, className }: { status: QuoteStatus; className?: string }) {
  const s = statusStyles[status];
  return (
    <span className={cn("inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold tracking-wide", s.cls, className)}>
      {s.label}
    </span>
  );
}

export function Pill({
  children,
  tone = "brand",
  className,
}: {
  children: React.ReactNode;
  tone?: "brand" | "success" | "warning" | "danger" | "info" | "neutral";
  className?: string;
}) {
  const tones = {
    brand: "bg-brand-soft text-brand",
    success: "bg-success-soft text-success",
    warning: "bg-warning-soft text-warning",
    danger: "bg-danger-soft text-danger",
    info: "bg-info-soft text-info",
    neutral: "bg-neutral-soft text-muted",
  } as const;
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-medium", tones[tone], className)}>
      {children}
    </span>
  );
}
