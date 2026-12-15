/**
 * The only way the app talks to Claude. Every call:
 *  1. checks today's llm_usage against DAILY_TOKEN_BUDGET and refuses if it is spent,
 *  2. sends one strict tool (tool_choice auto: Sonnet 5.5 rejects forced tool choice) and asks for it in the prompt,
 *  3. logs tokens, including prompt-cache reads and writes, to llm_usage,
 *  4. returns the tool input, or a typed failure the caller turns into "needs review". It never throws on model output.
 */
import Anthropic from "@anthropic-ai/sdk";
import type { SupabaseClient } from "@supabase/supabase-js";

export type Role = "extract" | "chat" | "light";

export function modelFor(role: Role): string {
  const m = {
    extract: process.env.ANTHROPIC_MODEL_EXTRACT,
    chat: process.env.ANTHROPIC_MODEL_CHAT,
    light: process.env.ANTHROPIC_MODEL_LIGHT,
  }[role];
  if (!m) throw new Error(`ANTHROPIC_MODEL_${role.toUpperCase()} is not set`);
  return m;
}

export class BudgetExceededError extends Error {
  constructor(public used: number, public budget: number) {
    super(`Daily token budget reached (${used.toLocaleString("en-IN")} of ${budget.toLocaleString("en-IN")} tokens). Cached results still work; live calls resume after midnight IST or after raising DAILY_TOKEN_BUDGET.`);
  }
}

let anthropic: Anthropic | null = null;
function api() {
  if (!process.env.ANTHROPIC_API_KEY) throw new Error("ANTHROPIC_API_KEY is not set in .env.local");
  anthropic ??= new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, maxRetries: 2 });
  return anthropic;
}

const IST_OFFSET_MS = 5.5 * 3600 * 1000; // India has no daylight saving

/** Start of the current budget day: midnight Asia/Kolkata, whatever time zone the server runs in (Vercel is UTC). */
export function budgetDayStart(now: Date = new Date()): Date {
  const day = 24 * 3600 * 1000;
  return new Date(Math.floor((now.getTime() + IST_OFFSET_MS) / day) * day - IST_OFFSET_MS);
}

/** Daily cap in tokens. Defaults to the deployed demo's 300,000 when unset. */
export function dailyBudget(): number {
  const n = Number(process.env.DAILY_TOKEN_BUDGET);
  return Number.isFinite(n) && n > 0 ? n : 300000;
}

export async function tokensUsedToday(db: SupabaseClient): Promise<number> {
  const start = budgetDayStart();
  const res = await db.from("llm_usage").select("input_tokens, output_tokens, cache_write_tokens").gte("at", start.toISOString());
  if (res.error) throw new Error(`llm_usage: ${res.error.message}`);
  // cache reads are cheap and not counted against the budget; writes and fresh input are
  return (res.data ?? []).reduce((s, r) => s + r.input_tokens + r.output_tokens + r.cache_write_tokens, 0);
}

export async function assertBudget(db: SupabaseClient) {
  const budget = dailyBudget();
  const used = await tokensUsedToday(db);
  if (used >= budget) throw new BudgetExceededError(used, budget);
}

export interface ToolDef {
  name: string;
  description: string;
  input_schema: Record<string, unknown>;
}

export interface ToolCallArgs {
  db: SupabaseClient;
  route: string;
  role: Role;
  /** Stable system blocks first; the last one gets a cache breakpoint. */
  system: string[];
  tool: ToolDef;
  user: Anthropic.Beta.Messages.BetaContentBlockParam[];
  maxTokens: number;
  effort?: "low" | "medium" | "high";
  /** Strict schema enforcement. The API caps strict tools at 16 nullable fields, so large schemas rely on Zod instead. */
  strict?: boolean;
}

export type ToolCallResult =
  | { ok: true; input: unknown; model: string; usage: { input: number; output: number; cacheRead: number; cacheWrite: number } }
  | { ok: false; error: string; model: string; usage: { input: number; output: number; cacheRead: number; cacheWrite: number } };

export async function callTool(a: ToolCallArgs): Promise<ToolCallResult> {
  await assertBudget(a.db);
  const model = modelFor(a.role);
  const res = await api().beta.messages.create({
    model,
    max_tokens: a.maxTokens,
    // Sonnet: server-side refusal fallback (a declined request is re-run on a fallback model in the same call).
    // Haiku 5.5 has no server-side fallback, and light calls are simple lookups, so thinking is off there.
    ...(a.role === "light"
      ? { thinking: { type: "disabled" as const } }
      : { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const }),
    output_config: { effort: a.effort ?? "medium" },
    tools: [{ ...a.tool, strict: a.strict ?? true, cache_control: { type: "ephemeral" } } as Anthropic.Beta.Messages.BetaTool],
    system: a.system.map((text, i) => ({
      type: "text" as const,
      text,
      ...(i === a.system.length - 1 ? { cache_control: { type: "ephemeral" as const } } : {}),
    })),
    messages: [{ role: "user", content: a.user }],
  });

  const usage = {
    input: res.usage.input_tokens,
    output: res.usage.output_tokens,
    cacheRead: res.usage.cache_read_input_tokens ?? 0,
    cacheWrite: res.usage.cache_creation_input_tokens ?? 0,
  };
  await a.db.from("llm_usage").insert({
    route: a.route,
    model: res.model,
    input_tokens: usage.input,
    output_tokens: usage.output,
    cache_read_tokens: usage.cacheRead,
    cache_write_tokens: usage.cacheWrite,
  });

  if (res.stop_reason === "refusal") return { ok: false, error: "The model declined to read this file.", model: res.model, usage };
  if (res.stop_reason === "max_tokens") return { ok: false, error: "The reply was cut off at the token limit.", model: res.model, usage };
  const call = res.content.find((b) => b.type === "tool_use" && b.name === a.tool.name);
  if (!call || call.type !== "tool_use") return { ok: false, error: `The model did not call ${a.tool.name}.`, model: res.model, usage };
  return { ok: true, input: call.input, model: res.model, usage };
}

export type ChatParams = Omit<Anthropic.Beta.Messages.MessageCreateParamsNonStreaming, "model">;
export type ChatUsage = { input: number; output: number; cacheRead: number; cacheWrite: number };

/**
 * One turn of a multi-tool conversation (Analyst). Same guard and logging as callTool. Sonnet gets the server-side
 * refusal fallback. The caller runs the tool loop and keeps the history append-only.
 */
export async function callChat(db: SupabaseClient, route: string, role: Role, params: ChatParams): Promise<{ res: Anthropic.Beta.Messages.BetaMessage; usage: ChatUsage }> {
  await assertBudget(db);
  const model = modelFor(role);
  const res = await api().beta.messages.create({
    model,
    ...(role === "light" ? {} : { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const }),
    ...params,
  } as Anthropic.Beta.Messages.MessageCreateParamsNonStreaming);
  const usage = {
    input: res.usage.input_tokens,
    output: res.usage.output_tokens,
    cacheRead: res.usage.cache_read_input_tokens ?? 0,
    cacheWrite: res.usage.cache_creation_input_tokens ?? 0,
  };
  await db.from("llm_usage").insert({ route, model: res.model, input_tokens: usage.input, output_tokens: usage.output, cache_read_tokens: usage.cacheRead, cache_write_tokens: usage.cacheWrite });
  return { res, usage };
}
