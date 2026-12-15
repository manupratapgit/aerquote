/**
 * Analyst loop: Sonnet with tools. The model plans and explains; tools (lib/analyst/tools.ts) produce every number.
 * Cost controls: daily budget guard and usage log on every call (callChat), prompt caching on tools and system,
 * compact tool results, at most MAX_ROUNDS calls per question, and an answer cache (DEMO_MODE=cache_first) keyed on
 * the prompt version, model, conversation so far and a hash of the data. A cached answer re-runs its recorded tool
 * calls, so tables, charts and saved scenarios are rebuilt from the database, not replayed from storage.
 */
import type Anthropic from "@anthropic-ai/sdk";
import type { SupabaseClient } from "@supabase/supabase-js";
import { callChat, modelFor } from "@/lib/llm/client";
import { getCached, putCached, sha256, demoMode } from "@/lib/llm/cache";
import * as P from "@/lib/llm/prompts/analyst.v3";
import { TOOL_DEFS, allRfqs, executeTool, dataVersion, switchRfq, type Artifact, type ToolCtx, type ToolTrace } from "./tools";
import { fyQuarter } from "@/lib/scenarios/spend";

export const MAX_ROUNDS = 8;
/** Spec says 2,000; the award note in demo question 10 plus thinking needs more. Billed only for tokens used. */
export const MAX_TOKENS = 4000;

export interface Turn {
  question: string;
  answer: string;
  tools: string; // compact record of tool calls, so follow-ups can reuse scenario ids
}

export interface AnalystAnswer {
  text: string;
  artifacts: Artifact[];
  trace: ToolTrace[];
  cached: boolean;
  usage: { input: number; output: number; cacheRead: number; cacheWrite: number; calls: number };
  model: string;
  stopped?: string;
}

export function toolsNote(trace: ToolTrace[]) {
  return trace
    .filter((t) => t.ok && !["show_table", "make_chart"].includes(t.name))
    .map((t) => `${t.name}(${JSON.stringify(t.input)}) -> ${t.summary}`)
    .join("; ");
}

async function context(db: SupabaseClient, focus: string | null) {
  const [rfqs, vendors] = await Promise.all([allRfqs(db), db.from("vendors").select("short_code, name, city, is_incumbent").order("short_code")]);
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  return P.contextBlock({
    focus,
    rfqs: rfqs.map((r) => `${r.code} ${r.title} (${r.status.replace(/_/g, " ")})`),
    buyer: "Ananya Rao, Category Buyer",
    approver: "Vikram Shetty, VP Procurement",
    vendors: (vendors.data ?? []).map((v) => `${v.short_code} ${v.name} (${v.city}${v.is_incumbent ? ", incumbent" : ""})`),
    today,
    quarter: fyQuarter(today),
    fx: `Current FX assumption ${process.env.FX_USD_INR ?? "84.5"} INR/USD as of ${process.env.FX_RATE_DATE ?? ""}.`,
  });
}

/** Data version across every RFQ: a cached answer is reused only while no RFQ's data has changed. */
async function allVersion(ctx: ToolCtx, focus: string | null) {
  const parts: string[] = [];
  for (const r of await allRfqs(ctx.db)) {
    await switchRfq(ctx, r.code);
    parts.push(`${r.code}:${await dataVersion(ctx)}`);
  }
  if (focus) await switchRfq(ctx, focus);
  return sha256(parts.join("|")).slice(0, 16);
}

export async function runAnalyst(a: {
  db: SupabaseClient;
  /** the RFQ the buyer opened chat from, if any: the default for RFQ tools */
  focus?: string | null;
  question: string;
  history: Turn[];
  live?: boolean;
  onEvent?: (e: { type: "status"; text: string }) => void;
}): Promise<AnalystAnswer> {
  const focus = a.focus ?? null;
  const ctx: ToolCtx = { db: a.db, rfxId: "", rfqCode: "", focus, states: new Map(), refs: new Map(), artifacts: [], n: 0 };
  if (focus) ctx.focus = (await switchRfq(ctx, focus)).code;
  const model = modelFor("chat");
  const version = await allVersion(ctx, ctx.focus ?? null);
  const key = sha256(JSON.stringify({ v: P.PROMPT_VERSION, model, version, focus: ctx.focus ?? null, history: a.history.map((h) => [h.question, h.answer]), q: a.question.trim() }));

  if (!a.live && demoMode() === "cache_first") {
    const hit = (await getCached(a.db, key, P.PROMPT_VERSION, model)) as { text: string; trace: ToolTrace[] } | null;
    if (hit) {
      a.onEvent?.({ type: "status", text: "Replaying a cached answer; re-running its tool calls on current data" });
      const trace: ToolTrace[] = [];
      for (const t of hit.trace) trace.push((await executeTool(ctx, t.name, t.input as Record<string, unknown>)).trace);
      return { text: hit.text, artifacts: ctx.artifacts, trace, cached: true, usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, calls: 0 }, model };
    }
  }

  const system = [P.SYSTEM, await context(a.db, ctx.focus ?? null)];
  const messages: Anthropic.Beta.Messages.BetaMessageParam[] = [];
  for (const h of a.history) {
    messages.push({ role: "user", content: h.question });
    messages.push({ role: "assistant", content: h.tools ? `${h.answer}\n\n[Tools used: ${h.tools}]` : h.answer });
  }
  messages.push({ role: "user", content: a.question });

  const tools = TOOL_DEFS.map((t, i) => ({ ...t, ...(i === TOOL_DEFS.length - 1 ? { cache_control: { type: "ephemeral" as const } } : {}) }));
  const usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, calls: 0 };
  const trace: ToolTrace[] = [];
  let text = "";
  let stopped: string | undefined;

  for (let round = 0; round < MAX_ROUNDS; round++) {
    a.onEvent?.({ type: "status", text: round === 0 ? "Reading the question" : "Reading tool results" });
    const { res, usage: u } = await callChat(a.db, "analyst", "chat", {
      max_tokens: MAX_TOKENS,
      output_config: { effort: "medium" },
      system: system.map((t, i) => ({ type: "text" as const, text: t, ...(i === system.length - 1 ? { cache_control: { type: "ephemeral" as const } } : {}) })),
      tools: tools as Anthropic.Beta.Messages.BetaToolUnion[],
      messages,
    });
    usage.input += u.input;
    usage.output += u.output;
    usage.cacheRead += u.cacheRead;
    usage.cacheWrite += u.cacheWrite;
    usage.calls++;

    if (res.stop_reason === "refusal") {
      stopped = "The model declined this request.";
      break;
    }
    const texts = res.content.filter((b) => b.type === "text").map((b) => (b as { text: string }).text);
    const calls = res.content.filter((b) => b.type === "tool_use") as Anthropic.Beta.Messages.BetaToolUseBlock[];
    if (!calls.length) {
      text = texts.join("\n\n").trim();
      if (res.stop_reason === "max_tokens") stopped = "The answer was cut off at the token limit.";
      break;
    }
    // append-only history: the assistant turn goes back exactly as received, thinking blocks included
    messages.push({ role: "assistant", content: res.content as Anthropic.Beta.Messages.BetaContentBlockParam[] });
    const results: Anthropic.Beta.Messages.BetaToolResultBlockParam[] = [];
    for (const c of calls) {
      a.onEvent?.({ type: "status", text: `Running ${c.name.replace(/_/g, " ")}` });
      const r = await executeTool(ctx, c.name, c.input as Record<string, unknown>);
      trace.push(r.trace);
      results.push({ type: "tool_result", tool_use_id: c.id, content: r.content, is_error: !r.trace.ok });
    }
    messages.push({ role: "user", content: results });
    if (round === MAX_ROUNDS - 1) stopped = `Stopped after ${MAX_ROUNDS} tool rounds.`;
  }

  if (!text && !stopped) stopped = "No answer was produced.";
  if (text && !stopped) await putCached(a.db, key, P.PROMPT_VERSION, model, { text, trace });
  return { text: text || stopped || "", artifacts: ctx.artifacts, trace, cached: false, usage, model, stopped };
}
