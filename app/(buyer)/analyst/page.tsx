import { randomUUID } from "node:crypto";
import { notFound } from "next/navigation";
import { AnalystChat } from "@/components/analyst/chat";
import { getRfxByCode } from "@/lib/server/inbox";
import { listConversations, loadConversation } from "@/lib/server/analyst";

export const dynamic = "force-dynamic";

/**
 * One Analyst across all of AerQuote. It opens on a new chat; earlier chats are in the sidebar (?c=<id> opens one).
 * Opened from an RFQ (?rfq=), that RFQ is the default for questions naming none.
 */
export default async function AnalystPage({ searchParams }: { searchParams: Promise<{ rfq?: string; c?: string }> }) {
  const sp = await searchParams;
  const focus = sp.rfq ? await getRfxByCode(sp.rfq) : null;
  if (sp.rfq && !focus) notFound();
  const chats = await listConversations();
  const picked = sp.c ? chats.find((x) => x.id === sp.c) : undefined;
  const conversationId = picked?.id ?? randomUUID();
  const initial = picked ? await loadConversation(picked.id) : [];
  return <AnalystChat key={conversationId} rfqCode={focus?.code ?? picked?.focus ?? null} conversationId={conversationId} initial={initial} chats={chats} />;
}
