import { cn } from "@/lib/utils";

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn("animate-pulse rounded-input bg-[#EFEFF5]", className)} />;
}

/** Page-level placeholder: KPI row and a table card, matching the real layout so nothing jumps. */
export function PageSkeleton({ label = "Loading" }: { label?: string }) {
  return (
    <div className="space-y-4" aria-busy="true" aria-label={label}>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-[104px] rounded-card" />)}
      </div>
      <div className="rounded-card border border-line bg-white p-5">
        <Skeleton className="mb-4 h-5 w-48" />
        {[0, 1, 2, 3, 4, 5].map((i) => <Skeleton key={i} className="mb-3 h-8 w-full" />)}
      </div>
      <p className="text-center text-xs text-muted">{label}...</p>
    </div>
  );
}
