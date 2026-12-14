import Link from "next/link";
import { Bell, ChevronDown, LayoutGrid, Search, Settings, Sparkles } from "lucide-react";

export function TopBar() {
  return (
    <header className="sticky top-0 z-40 flex h-topbar items-center gap-6 border-b border-line bg-white px-6">
      <Link href="/" className="text-xl font-bold tracking-tight text-ink">
        Aer<span className="text-brand">Quote</span>
      </Link>
      <nav className="flex items-center gap-1 text-sm">
        <details className="group relative">
          <summary className="flex cursor-pointer list-none items-center gap-1.5 rounded-input px-3 py-2 text-ink hover:bg-page">
            <LayoutGrid className="h-4 w-4 text-muted" /> Modules <ChevronDown className="h-3.5 w-3.5 text-muted" />
          </summary>
          <div className="absolute left-0 mt-1 w-52 rounded-card border border-line bg-white p-1 shadow-sm">
            {[
              ["/", "Dashboard"],
              ["/rfq/RFQ-MRO-26-0142", "RFQ-MRO-26-0142"],
              ["/rfq/new", "RFx Studio"],
              ["/items", "Item master"],
            ].map(([href, label]) => (
              <Link key={href} href={href} className="block rounded-[8px] px-3 py-2 hover:bg-brand-soft hover:text-brand">
                {label}
              </Link>
            ))}
          </div>
        </details>
        <Link href="/analyst" className="flex items-center gap-1.5 rounded-input px-3 py-2 text-ink hover:bg-page">
          <Sparkles className="h-4 w-4 text-brand" /> Analyst
        </Link>
      </nav>

      <div className="ml-auto flex items-center gap-2">
        <button aria-label="Search" className="flex h-9 w-9 items-center justify-center rounded-full text-muted hover:bg-page">
          <Search className="h-[18px] w-[18px]" />
        </button>
        <button aria-label="Notifications" className="relative flex h-9 w-9 items-center justify-center rounded-full text-muted hover:bg-page">
          <Bell className="h-[18px] w-[18px]" />
          <span className="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-danger px-1 text-[10px] font-semibold text-white">
            3
          </span>
        </button>
        <button aria-label="Settings" className="flex h-9 w-9 items-center justify-center rounded-full text-muted hover:bg-page">
          <Settings className="h-[18px] w-[18px]" />
        </button>
        <span className="flex items-center gap-1.5 rounded-full bg-success-soft px-2.5 py-1 text-xs font-medium text-success">
          <span className="h-1.5 w-1.5 rounded-full bg-success" /> Live
        </span>
        <div className="ml-2 flex items-center gap-3 border-l border-line pl-4">
          <div className="flex h-10 w-10 items-center justify-center rounded-full bg-brand-soft text-sm font-semibold text-brand">AR</div>
          <div className="leading-tight">
            <div className="text-sm font-semibold">Ananya Rao</div>
            <div className="text-xs text-muted">ananya.rao@narmada-auto.example</div>
            <div className="flex items-center gap-1 text-xs text-brand">
              <span className="h-1.5 w-1.5 rounded-full bg-brand" /> Category Buyer
            </div>
          </div>
        </div>
      </div>
    </header>
  );
}
