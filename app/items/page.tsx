import { Package } from "lucide-react";
import { EmptyState } from "@/components/ui/empty";

export default function ItemsPage() {
  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-bold">Item master</h1>
      <EmptyState
        icon={<Package className="h-5 w-5" />}
        title="No items yet"
        body="The 30-line buyer catalog (bearings, fasteners, electrical, lubricants) with specs, alternates and source links loads in Phase 1."
      />
    </div>
  );
}
