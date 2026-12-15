"use client";

import { useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * A table row that opens a page when clicked anywhere on it. The row's own code cell keeps a real link for keyboard
 * users and for opening in a new tab. Replaces the stretched-link overlay, which some browsers (Safari) let spread
 * past the row and over the rest of the page.
 */
export function RowLink({ href, className, children }: { href: string; className?: string; children: ReactNode }) {
  const router = useRouter();
  return (
    <tr
      onClick={(e) => {
        if ((e.target as HTMLElement).closest("a, button, input, select, textarea")) return; // their own action
        if (e.metaKey || e.ctrlKey) return void window.open(href, "_blank");
        router.push(href);
      }}
      onMouseEnter={() => router.prefetch(href)}
      className={cn("cursor-pointer", className)}
    >
      {children}
    </tr>
  );
}
