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

export interface ChatSummary {
  id: string;
  /** the first question, as the chat's title */
  title: string;
  /** when the latest question was asked */
  at: string;
  questions: number;
  /** the RFQ the chat was opened from, if any */
  focus: string | null;
}

/** Earlier chats across AerQuote, newest first, for the Analyst sidebar. Reads only the buyer's questions. */
export async function listConversations(limit = 50): Promise<ChatSummary[]> {
  const r = await db().from("chat_messages").select("content, created_at").is("rfx_id", null).eq("role", "user").order("created_at", { ascending: false }).limit(1000);
  const by = new Map<string, ChatSummary>();
  for (const m of r.data ?? []) {
    const c = m.content as { conversation_id?: string; text?: string; focus?: string | null };
    if (!c.conversation_id) continue;
    const cur = by.get(c.conversation_id);
    // rows come newest first: the first row seen is the latest question, the last one the chat's first question
    if (!cur) by.set(c.conversation_id, { id: c.conversation_id, title: c.text ?? "", at: m.created_at, questions: 1, focus: c.focus ?? null });
    else {
      cur.title = c.text ?? cur.title;
      cur.questions++;
      cur.focus = c.focus ?? cur.focus;
    }
  }
  return [...by.values()].slice(0, limit);
}
