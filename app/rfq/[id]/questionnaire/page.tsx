import { ListChecks } from "lucide-react";
import { EmptyState } from "@/components/ui/empty";

export default function Page() {
  return <EmptyState icon={<ListChecks className="h-5 w-5" />} title="Questionnaire" body="Vendors by questions, with answers, evidence and quality gate results (Phase 3)." />;
}
