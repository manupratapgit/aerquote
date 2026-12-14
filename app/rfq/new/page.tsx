import { FilePlus2 } from "lucide-react";
import { EmptyState } from "@/components/ui/empty";

export default function RfxStudio() {
  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-bold">RFx Studio</h1>
      <EmptyState
        icon={<FilePlus2 className="h-5 w-5" />}
        title="Co-pilot arrives in Phase 5"
        body="Chat on the left, fixed RFx template on the right: scope, lines from the item master, questionnaire and terms."
      />
    </div>
  );
}
