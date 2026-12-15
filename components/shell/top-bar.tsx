import Link from "next/link";
import { Bell, ChevronDown, LayoutGrid, Search, Sparkles } from "lucide-react";
import { db } from "@/lib/server/db";
import { dailyBudget, tokensUsedToday } from "@/lib/llm/client";
import { SettingsMenu } from "./settings-menu";

export async function TopBar() {
  const limit = dailyBudget();
  const used = await tokensUsedToday(db()).catch(() => 0);
  const over = used >= limit;
  const rfxRows = (await db().from("rfx").select("id, code").order("created_at")).data ?? [];
  const rfxs = rfxRows.map((r) => r.code as string);
  // bell: open red exceptions across RFQs; it opens the RFQ with the most
  const reds = (await db().from("exceptions").select("rfx_id").eq("severity", "red").in("status", ["open", "sent_to_vendor"])).data ?? [];
  const perRfx = new Map<string, number>();
  for (const r of reds) perRfx.set(r.rfx_id, (perRfx.get(r.rfx_id) ?? 0) + 1);
  const top = [...perRfx.entries()].sort((a, b) => b[1] - a[1])[0];
  const topCode = top ? rfxRows.find((r) => r.id === top[0])?.code : undefined;
  const bell = { count: reds.length, code: topCode, href: topCode ? `/rfq/${topCode}/exceptions` : "/" };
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
              ...rfxs.map((c) => [`/rfq/${c}`, c]),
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
        <Link href="/items" aria-label="Search the item master" title="Search the item master" className="flex h-9 w-9 items-center justify-center rounded-full text-muted hover:bg-page">
          <Search className="h-[18px] w-[18px]" />
        </Link>
        <Link href={bell.href} aria-label={`${bell.count} open red exceptions`} title={`${bell.count} open red exception${bell.count === 1 ? "" : "s"}${bell.code ? `, most on ${bell.code}` : ""}`} className="relative flex h-9 w-9 items-center justify-center rounded-full text-muted hover:bg-page">
          <Bell className="h-[18px] w-[18px]" />
          {bell.count > 0 && (
            <span className="absolute right-0.5 top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-danger px-1 text-[10px] font-semibold text-white">
              {bell.count > 99 ? "99+" : bell.count}
            </span>
          )}
        </Link>
        <SettingsMenu budget={{ used, limit }} />
        {over ? (
          <span title="Today's Claude token budget is used up. Cached results still work; live calls resume after midnight IST." className="flex items-center gap-1.5 rounded-full bg-warning-soft px-2.5 py-1 text-xs font-medium text-warning">
            <span className="h-1.5 w-1.5 rounded-full bg-warning" /> Cached only
          </span>
        ) : (
          <span title={`${used.toLocaleString("en-IN")} of ${limit.toLocaleString("en-IN")} budget tokens used today`} className="flex items-center gap-1.5 rounded-full bg-success-soft px-2.5 py-1 text-xs font-medium text-success">
            <span className="h-1.5 w-1.5 rounded-full bg-success" /> Live
          </span>
        )}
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
