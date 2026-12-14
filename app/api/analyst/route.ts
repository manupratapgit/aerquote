import { db } from "@/lib/server/db";
import { getRfxByCode } from "@/lib/server/inbox";
import { runAnalyst, toolsNote, type Turn } from "@/lib/analyst/run";
import { BudgetExceededError } from "@/lib/llm/client";
import { loadConversation } from "@/lib/server/analyst";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/** NDJSON stream: {type:"status"} lines while tools run, then one {type:"answer"} or {type:"error"}. */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as { rfqCode?: string; conversationId?: string; question?: string; live?: boolean } | null;
  const question = body?.question?.trim();
  if (!body?.rfqCode || !body.conversationId || !question) return Response.json({ error: "rfqCode, conversationId and question are required" }, { status: 400 });
  if (question.length > 2000) return Response.json({ error: "Question is too long (2,000 characters max)." }, { status: 400 });
  const rfx = await getRfxByCode(body.rfqCode);
  if (!rfx) return Response.json({ error: "RFx not found" }, { status: 404 });

  const enc = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (o: unknown) => controller.enqueue(enc.encode(JSON.stringify(o) + "\n"));
      try {
        const prior = await loadConversation(rfx.id, body.conversationId!);
        const history: Turn[] = prior.filter((m) => m.answer).map((m) => ({ question: m.question, answer: m.answer!.text, tools: toolsNote(m.answer!.trace) }));
        const answer = await runAnalyst({ db: db(), rfxId: rfx.id, rfqCode: body.rfqCode!, question, history, live: body.live, onEvent: (e) => send(e) });
        const tokens = answer.usage.input + answer.usage.output + answer.usage.cacheWrite;
        await db().from("chat_messages").insert([
          { rfx_id: rfx.id, role: "user", content: { conversation_id: body.conversationId, text: question } },
          { rfx_id: rfx.id, role: "assistant", content: { conversation_id: body.conversationId, ...answer }, tool_calls: answer.trace, tokens },
        ]);
        send({ type: "answer", answer });
      } catch (e) {
        const msg = e instanceof BudgetExceededError ? e.message : e instanceof Error ? `Analyst could not answer: ${e.message}` : "Analyst could not answer.";
        send({ type: "error", error: msg });
      } finally {
        controller.close();
      }
    },
  });
  return new Response(stream, { headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store" } });
}
