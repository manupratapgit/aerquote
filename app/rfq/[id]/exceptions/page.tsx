import { TriangleAlert } from "lucide-react";
import { EmptyState } from "@/components/ui/empty";

export default function Page() {
  return <EmptyState icon={<TriangleAlert className="h-5 w-5" />} title="Exceptions" body="Everything AerQuote is unsure about, grouped by vendor and severity, with Accept, Edit, Ask vendor and Ignore (Phase 3)." />;
}
