import { Award } from "lucide-react";
import { EmptyState } from "@/components/ui/empty";

export default function Page() {
  return <EmptyState icon={<Award className="h-5 w-5" />} title="Award" body="Pick a scenario, review risks, approve the award and export the memo (Phase 5)." />;
}
