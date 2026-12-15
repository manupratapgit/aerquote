"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Award,
  Columns3,
  FileText,
  Inbox,
  LayoutDashboard,
  ListChecks,
  TriangleAlert,
  Users,
  Workflow,
} from "lucide-react";
import { cn } from "@/lib/utils";

export const RFQ_TABS = [
  { slug: "", label: "Overview", icon: LayoutDashboard },
  { slug: "rfx", label: "RFx", icon: FileText },
  { slug: "vendors", label: "Vendors", icon: Users },
  { slug: "inbox", label: "Quote Inbox", icon: Inbox },
  { slug: "compare", label: "Compare", icon: Columns3 },
  { slug: "exceptions", label: "Exceptions", icon: TriangleAlert },
  { slug: "questionnaire", label: "Questionnaire", icon: ListChecks },
  { slug: "scenarios", label: "Scenarios", icon: Workflow },
  { slug: "award", label: "Award", icon: Award },
] as const;

export function RecordTabs({ rfqId }: { rfqId: string }) {
  const pathname = usePathname();
  const base = `/rfq/${rfqId}`;
  return (
    <div className="flex flex-wrap gap-1 rounded-card border border-line bg-white p-2 shadow-sm">
      {RFQ_TABS.map(({ slug, label, icon: Icon }) => {
        const href = slug ? `${base}/${slug}` : base;
        const active = slug ? pathname?.startsWith(href) : pathname === base;
        return (
          <Link
            key={label}
            href={href}
            className={cn(
              "flex items-center gap-2 whitespace-nowrap rounded-input px-4 py-2.5 text-sm font-medium transition-colors",
              active ? "bg-brand-soft text-brand shadow-[inset_0_-2px_0_var(--color-brand)]" : "text-muted hover:bg-page hover:text-ink",
            )}
          >
            <Icon className="h-4 w-4" />
            {label}
          </Link>
        );
      })}
    </div>
  );
}

