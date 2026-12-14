import { Inbox } from "lucide-react";
import { EmptyState } from "@/components/ui/empty";

export default function Page() {
  return <EmptyState icon={<Inbox className="h-5 w-5" />} title="Quote Inbox" body="Every vendor reply, whatever the format, lands here with its read status, version and a Cached badge (Phase 2)." />;
}
