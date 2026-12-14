import { Workflow } from "lucide-react";
import { EmptyState } from "@/components/ui/empty";

export default function Page() {
  return <EmptyState icon={<Workflow className="h-5 w-5" />} title="Scenarios" body="Award strategies (L1 per line, single vendor, split with caps) and their sensitivity (Phase 4)." />;
}
