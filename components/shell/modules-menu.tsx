"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronDown, LayoutGrid } from "lucide-react";

/** Top-bar Modules menu. Closes once the picked page loads (closing on click would unmount the link mid-navigation) and on an outside click. */
export function ModulesMenu({ links }: { links: [string, string][] }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const path = usePathname();
  useEffect(() => setOpen(false), [path]);
  useEffect(() => {
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);
  return (
    <div ref={ref} className="relative">
      <button onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex items-center gap-1.5 rounded-input px-3 py-2 text-ink hover:bg-page">
        <LayoutGrid className="h-4 w-4 text-muted" /> Modules <ChevronDown className="h-3.5 w-3.5 text-muted" />
      </button>
      {open && (
        <div className="absolute left-0 z-50 mt-1 w-52 rounded-card border border-line bg-white p-1 shadow-sm">
          {links.map(([href, label]) => (
            <Link key={href} href={href} className={`block rounded-[8px] px-3 py-2 hover:bg-brand-soft hover:text-brand ${path === href ? "font-medium text-brand" : ""}`}>
              {label}
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
