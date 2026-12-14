"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Sparkles } from "lucide-react";

export function AnalystFab() {
  const pathname = usePathname();
  if (pathname?.startsWith("/analyst")) return null;
  // Phase 4 replaces this link with a slide-over panel; for now it opens the full page.
  return (
    <Link
      href="/analyst"
      aria-label="Open Analyst"
      className="fixed bottom-6 right-6 z-50 flex h-14 w-14 items-center justify-center rounded-full bg-brand text-white shadow-lg shadow-brand/30 hover:bg-brand-hover"
    >
      <Sparkles className="h-6 w-6" />
    </Link>
  );
}
