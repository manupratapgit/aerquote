import { notFound } from "next/navigation";
import { Columns3 } from "lucide-react";
import { EmptyState } from "@/components/ui/empty";
import { CompareGrid } from "@/components/compare/compare-grid";
import { getRfxByCode } from "@/lib/server/inbox";
import { loadCompare } from "@/lib/server/compare";

export const dynamic = "force-dynamic";

export default async function ComparePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const rfx = await getRfxByCode(id);
  if (!rfx) notFound();
  const c = await loadCompare(rfx.id);
  if (!c.quotes.length)
    return <EmptyState icon={<Columns3 className="h-5 w-5" />} title="No quotes read yet" body="Read the vendor replies in the Quote Inbox first. Normalized prices appear here." />;
  return <CompareGrid rfqCode={id} lines={c.lines} quotes={c.quotes} vendors={c.vendors} params={c.params} />;
}
