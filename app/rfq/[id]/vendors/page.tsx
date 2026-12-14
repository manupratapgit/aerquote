import { Users } from "lucide-react";
import { EmptyState } from "@/components/ui/empty";

export default function Page() {
  return <EmptyState icon={<Users className="h-5 w-5" />} title="Vendors" body="Five invited vendors with contact, channel and invite status appear here after the dataset is seeded (Phase 1)." />;
}
