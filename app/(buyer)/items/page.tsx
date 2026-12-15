import { Package } from "lucide-react";
import { EmptyState } from "@/components/ui/empty";
import { ItemsTable } from "@/components/items/items-table";
import { CsvImport } from "@/components/items/csv-import";
import { listItems } from "@/lib/server/items";

export const dynamic = "force-dynamic";

export default async function ItemsPage() {
  const items = await listItems();
  const bySpec = items.filter((i) => !i.mpn).length;
  const unchecked = items.filter((i) => i.mpn && !i.mpn_verified).length;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Item master</h1>
          <p className="mt-1 text-sm text-muted">
            {items.length} items for Narmada Auto Components. {bySpec} have no manufacturer part number and are bought by spec.{unchecked > 0 && ` ${unchecked} imported part ${unchecked === 1 ? "number is" : "numbers are"} not verified yet.`}
          </p>
        </div>
        <CsvImport />
      </div>
      {items.length === 0 ? (
        <EmptyState
          icon={<Package className="h-5 w-5" />}
          title="No items yet"
          body="Run npm run db:seed to load the 30-line demo catalog, or import a CSV."
        />
      ) : (
        <ItemsTable items={items} />
      )}
    </div>
  );
}
