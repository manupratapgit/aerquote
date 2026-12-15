import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, BadgeCheck, CircleHelp, ExternalLink } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Pill } from "@/components/ui/pill";
import { getItem } from "@/lib/server/items";
import { formatINR, formatNumberIN } from "@/lib/format";

export const dynamic = "force-dynamic";

function Row({ k, v }: { k: string; v: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-4 border-b border-line py-2.5 text-sm last:border-0">
      <span className="text-muted">{k}</span>
      <span className="text-right font-medium text-ink">{v}</span>
    </div>
  );
}

export default async function ItemDetail({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const data = await getItem(decodeURIComponent(code));
  if (!data) notFound();
  const { item, history } = data;
  const first = history[0]?.unit_price_inr;
  const last = history.at(-1)?.unit_price_inr;
  const drift = first && last ? ((last - first) / first) * 100 : null;

  return (
    <div className="space-y-5">
      <Link href="/items" className="inline-flex items-center gap-1 text-sm text-muted hover:text-ink">
        <ArrowLeft className="h-4 w-4" /> Item master
      </Link>

      <Card className="flex flex-wrap items-center gap-5 p-5">
        {item.image_path && (
          // generic category icon, never a product photo
          // eslint-disable-next-line @next/next/no-img-element
          <img src={item.image_path} alt="" className="h-16 w-16 rounded-card bg-brand-soft p-3" />
        )}
        <div className="min-w-0 flex-1">
          <div className="text-xs font-medium text-muted">{item.buyer_item_code}</div>
          <h1 className="text-xl font-bold">{[item.manufacturer, item.mpn].filter(Boolean).join(" ") || "Generic, bought by spec"}</h1>
          <p className="mt-0.5 text-sm text-muted">{item.description}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Pill tone="neutral">{item.category}</Pill>
          {item.mpn_verified ? (
            <Pill tone="success">
              <BadgeCheck className="h-3.5 w-3.5" /> Part number verified
            </Pill>
          ) : item.mpn ? (
            <Pill tone="warning">
              <CircleHelp className="h-3.5 w-3.5" /> Part number not verified
            </Pill>
          ) : (
            <Pill tone="warning">
              <CircleHelp className="h-3.5 w-3.5" /> No public part number
            </Pill>
          )}
        </div>
      </Card>

      <div className="grid gap-5 lg:grid-cols-3">
        <Card className="p-5">
          <div className="mb-2 text-[15px] font-semibold">Specification</div>
          {Object.entries(item.specs).map(([k, v]) => (
            <Row key={k} k={k.replace(/_/g, " ")} v={v} />
          ))}
          <Row k="HSN" v={item.hsn ?? "n/a"} />
          <Row k="GST" v={item.gst_rate != null ? `${item.gst_rate}%` : "n/a"} />
        </Card>

        <Card className="p-5">
          <div className="mb-2 text-[15px] font-semibold">Units and packs</div>
          <Row k="Base unit" v={item.uom_base} />
          <Row k="RFx unit" v={item.rfx_uom ?? "n/a"} />
          <Row k="Annual quantity" v={item.annual_qty != null ? `${formatNumberIN(item.annual_qty)} ${item.rfx_uom ?? ""}` : "n/a"} />
          {item.pack_options.map((p) => (
            <Row key={p.label} k={`Pack: ${p.label}`} v={`${formatNumberIN(p.qty)} ${item.uom_base}`} />
          ))}
          <div className="mt-4 mb-2 text-[15px] font-semibold">Approved alternates</div>
          {item.approved_alternates.length ? (
            item.approved_alternates.map((a) => <Row key={a.mpn} k={a.manufacturer} v={a.mpn} />)
          ) : (
            <p className="text-sm text-muted">None. Any other make is a non-approved alternate.</p>
          )}
          {item.source_url && (
            <a href={item.source_url} target="_blank" rel="noopener noreferrer" className="mt-4 inline-flex items-center gap-1 text-sm text-brand hover:underline">
              Public reference for this part <ExternalLink className="h-3.5 w-3.5" />
            </a>
          )}
        </Card>

        <Card className="p-5">
          <div className="mb-2 flex items-baseline justify-between">
            <div className="text-[15px] font-semibold">PO history</div>
            {drift != null && <span className="text-xs text-muted">{drift >= 0 ? "+" : ""}{drift.toFixed(1)}% over 4 quarters</span>}
          </div>
          {history.length === 0 && <p className="text-sm text-muted">No purchase history.</p>}
          {[...history].reverse().map((p) => (
            <div key={p.po_number ?? p.po_date} className="flex justify-between gap-3 border-b border-line py-2.5 text-sm last:border-0">
              <div>
                <div className="font-medium">{p.vendor_name}</div>
                <div className="text-xs text-muted">
                  {p.po_number} · {new Date(p.po_date).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })}
                </div>
              </div>
              <div className="text-right">
                <div className="num font-medium">{formatINR(p.unit_price_inr)}</div>
                <div className="whitespace-nowrap text-xs text-muted">per {p.uom}</div>
              </div>
            </div>
          ))}
        </Card>
      </div>
    </div>
  );
}
