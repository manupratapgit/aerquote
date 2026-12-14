import { randomUUID } from "node:crypto";
import { notFound } from "next/navigation";
import { AnalystChat } from "@/components/analyst/chat";
import { getRfxByCode } from "@/lib/server/inbox";
import { latestConversationId, loadConversation } from "@/lib/server/analyst";

export const dynamic = "force-dynamic";

export default async function AnalystPage({ searchParams }: { searchParams: Promise<{ rfq?: string; new?: string }> }) {
  const sp = await searchParams;
  const code = sp.rfq ?? "RFQ-MRO-26-0142";
  const rfx = await getRfxByCode(code);
  if (!rfx) notFound();
  const latest = sp.new ? null : await latestConversationId(rfx.id);
  const conversationId = latest ?? randomUUID();
  const initial = latest ? await loadConversation(rfx.id, latest) : [];
  return <AnalystChat rfqCode={code} conversationId={conversationId} initial={initial} />;
}
