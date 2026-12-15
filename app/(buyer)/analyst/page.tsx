import { randomUUID } from "node:crypto";
import { notFound } from "next/navigation";
import { AnalystChat } from "@/components/analyst/chat";
import { getRfxByCode } from "@/lib/server/inbox";
import { latestConversationId, loadConversation } from "@/lib/server/analyst";

export const dynamic = "force-dynamic";

/** One Analyst across all of AerQuote. Opened from an RFQ (?rfq=), that RFQ is the default for questions naming none. */
export default async function AnalystPage({ searchParams }: { searchParams: Promise<{ rfq?: string; new?: string }> }) {
  const sp = await searchParams;
  const focus = sp.rfq ? await getRfxByCode(sp.rfq) : null;
  if (sp.rfq && !focus) notFound();
  const latest = sp.new ? null : await latestConversationId();
  const conversationId = latest ?? randomUUID();
  const initial = latest ? await loadConversation(latest) : [];
  return <AnalystChat rfqCode={focus?.code ?? null} conversationId={conversationId} initial={initial} />;
}
