import { friendlyError } from "@/lib/llm/errors";
import { db } from "@/lib/server/db";
import { getRfxByCode } from "@/lib/server/inbox";
import { runAnalyst, toolsNote, type Turn } from "@/lib/analyst/run";
import { loadConversation } from "@/lib/server/analyst";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/** NDJSON stream: {type:"status"} lines while tools run, then one {type:"answer"} or {type:"error"}. */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as { rfqCode?: string; conversationId?: string; question?: string; live?: boolean } | null;
  const question = body?.question?.trim();
  if (!body?.conversationId || !question) return Response.json({ error: "conversationId and question are required" }, { status: 400 });
  if (question.length > 2000) return Response.json({ error: "Question is too long (2,000 characters max)." }, { status: 400 });
  // optional: the RFQ the chat was opened from, the default when a question names none
  const focus = body.rfqCode ? await getRfxByCode(body.rfqCode) : null;
  if (body.rfqCode && !focus) return Response.json({ error: "RFQ not found" }, { status: 404 });

  const enc = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (o: unknown) => controller.enqueue(enc.encode(JSON.stringify(o) + "\n"));
      try {
        const prior = await loadConversation(body.conversationId!);
        const history: Turn[] = prior.filter((m) => m.answer).map((m) => ({ question: m.question, answer: m.answer!.text, tools: toolsNote(m.answer!.trace) }));
        const answer = await runAnalyst({ db: db(), focus: focus?.code ?? null, question, history, live: body.live, onEvent: (e) => send(e) });
        const tokens = answer.usage.input + answer.usage.output + answer.usage.cacheWrite;
        await db().from("chat_messages").insert([
          { rfx_id: null, role: "user", content: { conversation_id: body.conversationId, text: question, focus: focus?.code ?? null } },
          { rfx_id: null, role: "assistant", content: { conversation_id: body.conversationId, ...answer }, tool_calls: answer.trace, tokens },
        ]);
        send({ type: "answer", answer });
      } catch (e) {
        const fe = friendlyError(e);
        const msg = fe.kind === "other" ? `Analyst could not answer: ${fe.message}` : fe.message;
        send({ type: "error", error: msg });
      } finally {
        controller.close();
      }
    },
  });
  return new Response(stream, { headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store" } });
}
