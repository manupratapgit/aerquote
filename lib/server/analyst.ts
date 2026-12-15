import "server-only";
import { db } from "./db";
import type { AnalystAnswer } from "@/lib/analyst/run";

export interface ChatPair {
  question: string;
  answer: AnalystAnswer | null;
}

/**
 * One conversation, oldest first, as question/answer pairs. Conversations span all of AerQuote, so they are stored
 * without an RFQ (rfx_id null); the RFQ the chat was opened from is kept in the message as `focus`.
 */
export async function loadConversation(conversationId: string): Promise<ChatPair[]> {
  const r = await db().from("chat_messages").select("role, content, created_at").is("rfx_id", null).eq("content->>conversation_id", conversationId).order("created_at").order("role", { ascending: false });
  const out: ChatPair[] = [];
  for (const m of r.data ?? []) {
    const c = m.content as { text: string } & AnalystAnswer;
    if (m.role === "user") out.push({ question: c.text, answer: null });
    else if (out.length && !out[out.length - 1].answer) out[out.length - 1].answer = c;
  }
  return out;
}

/** The latest conversation, if any. */
export async function latestConversationId(): Promise<string | null> {
  const r = await db().from("chat_messages").select("content").is("rfx_id", null).order("created_at", { ascending: false }).limit(1);
  return ((r.data?.[0]?.content as { conversation_id?: string } | undefined)?.conversation_id) ?? null;
}
