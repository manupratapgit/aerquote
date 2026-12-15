"use client";

import Link from "next/link";
import { RowLink } from "@/components/ui/row-link";
import { useMemo, useState } from "react";
import { Search, BadgeCheck, CircleHelp } from "lucide-react";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { formatINR, formatNumberIN } from "@/lib/format";

/** Subset of the server ItemRow the table needs (kept local so no server module reaches the client). */
export interface ItemListRow {
  id: string;
  buyer_item_code: string;
  manufacturer: string | null;
  mpn: string | null;
  mpn_verified: boolean;
  description: string;
  category: string;
  image_path: string | null;
  rfx_uom: string | null;
  annual_qty: number | null;
  last_po: { unit_price_inr: number; vendor_name: string; po_date: string } | null;
}

export function ItemsTable({ items }: { items: ItemListRow[] }) {
  const [q, setQ] = useState("");
  const [cat, setCat] = useState<string>("All");
  const categories = useMemo(() => ["All", ...Array.from(new Set(items.map((i) => i.category)))], [items]);

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return items.filter(
      (i) =>
        (cat === "All" || i.category === cat) &&
        (!needle ||
          [i.buyer_item_code, i.manufacturer, i.mpn, i.description].some((f) => f?.toLowerCase().includes(needle))),
    );
  }, [items, q, cat]);

  return (
    <Card className="overflow-hidden">
      <div className="flex flex-wrap items-center gap-3 border-b border-line px-5 py-3">
        <div className="relative w-full max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search code, make, part number"
            className="h-9 w-full rounded-input border border-line bg-white pl-9 pr-3 text-sm outline-none focus:border-brand"
          />
        </div>
        <div className="flex flex-wrap gap-2">
          {categories.map((c) => (
            <button
              key={c}
              onClick={() => setCat(c)}
              className={cn(
                "rounded-full px-3 py-1 text-xs font-medium transition-colors",
                cat === c ? "bg-brand text-white" : "bg-neutral-soft text-muted hover:text-ink",
              )}
            >
              {c} {c !== "All" && <span className="opacity-70">({items.filter((i) => i.category === c).length})</span>}
            </button>
          ))}
        </div>
        <div className="ml-auto text-xs text-muted">
          {shown.length} of {items.length}
        </div>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[820px] text-sm">
          <thead>
            <tr className="border-b border-line">
              {["", "Item code", "Item", "Category", "RFx unit", "Annual qty", "Last PO price", "Part number"].map((h, i) => (
                <th
                  key={i}
                  className={cn(
                    "th whitespace-nowrap px-4 py-3 text-left",
                    (h === "Annual qty" || h === "Last PO price") && "text-right",
                    h === "Category" && "hidden 2xl:table-cell",
                  )}
                >
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.map((i) => (
              <RowLink key={i.id} href={`/items/${i.buyer_item_code}`} className="h-row border-b border-line last:border-0 hover:bg-page">
                <td className="w-14 min-w-14 px-4">
                  {i.image_path && (
                    // generic category icon, never a product photo
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={i.image_path} alt="" className="h-9 w-9 min-w-9 max-w-none rounded-[8px] bg-brand-soft p-1.5" />
                  )}
                </td>
                <td className="whitespace-nowrap px-4 font-medium">
                  <Link href={`/items/${i.buyer_item_code}`} className="text-brand hover:underline">
                    {i.buyer_item_code}
                  </Link>
                </td>
                <td className="min-w-[260px] px-4 py-2">
                  <div className="font-medium text-ink">
                    {[i.manufacturer, i.mpn].filter(Boolean).join(" ") || "Generic"}
                  </div>
                  <div className="line-clamp-1 text-xs text-muted">{i.description}</div>
                </td>
                <td className="hidden whitespace-nowrap px-4 text-muted 2xl:table-cell">{i.category}</td>
                <td className="whitespace-nowrap px-4">{i.rfx_uom ?? "n/a"}</td>
                <td className="num px-4 text-right">{i.annual_qty != null ? formatNumberIN(i.annual_qty) : "n/a"}</td>
                <td className="num whitespace-nowrap px-4 text-right">
                  {i.last_po ? formatINR(i.last_po.unit_price_inr) : "n/a"}
                </td>
                <td className="whitespace-nowrap px-4">
                  {i.mpn_verified ? (
                    <span className="inline-flex items-center gap-1 text-xs text-success">
                      <BadgeCheck className="h-3.5 w-3.5" /> Verified
                    </span>
                  ) : i.mpn ? (
                    <span className="inline-flex items-center gap-1 text-xs text-warning" title="Imported part number, not yet checked against a public source">
                      <CircleHelp className="h-3.5 w-3.5" /> Not verified
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-xs text-muted">
                      <CircleHelp className="h-3.5 w-3.5" /> Bought by spec
                    </span>
                  )}
                </td>
              </RowLink>
            ))}
            {shown.length === 0 && (
              <tr>
                <td colSpan={8} className="px-5 py-10 text-center text-sm text-muted">
                  No items match that search.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
