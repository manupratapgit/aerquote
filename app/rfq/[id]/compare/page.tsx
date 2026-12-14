import { Columns3 } from "lucide-react";
import { EmptyState } from "@/components/ui/empty";

export default function Page() {
  return <EmptyState icon={<Columns3 className="h-5 w-5" />} title="Compare" body="The side-by-side grid of normalized prices, with source and confidence for every number (Phase 3)." />;
}
