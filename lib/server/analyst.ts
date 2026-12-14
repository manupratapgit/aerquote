import "server-only";
import { db } from "./db";
import type { AnalystAnswer } from "@/lib/analyst/run";

export interface ChatPair {
  question: string;
  answer: AnalystAnswer | null;
}

/** One conversation, oldest first, as question/answer pairs. */
export async function loadConversation(rfxId: string, conversationId: string): Promise<ChatPair[]> {
  const r = await db().from("chat_messages").select("role, content, created_at").eq("rfx_id", rfxId).eq("content->>conversation_id", conversationId).order("created_at").order("role", { ascending: false });
  const out: ChatPair[] = [];
  for (const m of r.data ?? []) {
    const c = m.content as { text: string } & AnalystAnswer;
    if (m.role === "user") out.push({ question: c.text, answer: null });
    else if (out.length && !out[out.length - 1].answer) out[out.length - 1].answer = c;
  }
  return out;
}

/** The latest conversation for an RFx, if any. */
export async function latestConversationId(rfxId: string): Promise<string | null> {
  const r = await db().from("chat_messages").select("content").eq("rfx_id", rfxId).order("created_at", { ascending: false }).limit(1);
  return ((r.data?.[0]?.content as { conversation_id?: string } | undefined)?.conversation_id) ?? null;
}
