import { cn } from "@/lib/utils";

export function Card({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("rounded-card border border-line bg-card shadow-sm", className)} {...props} />;
}

export function IconTile({
  children,
  tone = "brand",
  className,
}: {
  children: React.ReactNode;
  tone?: "brand" | "success" | "warning" | "danger" | "info";
  className?: string;
}) {
  const tones = {
    brand: "bg-brand-soft text-brand",
    success: "bg-success-soft text-success",
    warning: "bg-warning-soft text-warning",
    danger: "bg-danger-soft text-danger",
    info: "bg-info-soft text-info",
  } as const;
  return (
    <div className={cn("flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px]", tones[tone], className)}>
      {children}
    </div>
  );
}

/** Card whose header uses the lavender-to-pink gradient ("RFQ Timelines", "AI Summary & Recommendation") */
export function GradientCard({
  title,
  icon,
  right,
  children,
  className,
}: {
  title: React.ReactNode;
  icon?: React.ReactNode;
  right?: React.ReactNode;
  children?: React.ReactNode;
  className?: string;
}) {
  return (
    <Card className={cn("overflow-hidden", className)}>
      <div className="section-gradient flex items-center gap-3 px-5 py-3">
        {icon}
        <div className="flex-1 text-[15px] font-semibold text-ink">{title}</div>
        {right}
      </div>
      {children && <div className="p-5">{children}</div>}
    </Card>
  );
}
