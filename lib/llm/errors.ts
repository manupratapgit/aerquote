/** Turns an Anthropic SDK or network error into a sentence a buyer can act on. */
import Anthropic from "@anthropic-ai/sdk";
import { BudgetExceededError } from "./client";

export function friendlyError(e: unknown): { message: string; kind: "budget" | "down" | "auth" | "rate" | "bad_request" | "other" } {
  if (e instanceof BudgetExceededError) return { message: e.message, kind: "budget" };
  const cached = "Cached results still work; try again in a few minutes.";
  if (e instanceof Anthropic.APIConnectionError) return { message: `Claude cannot be reached right now (network or timeout). ${cached}`, kind: "down" };
  if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) return { message: "The Anthropic API key was rejected. Check ANTHROPIC_API_KEY in .env.local.", kind: "auth" };
  if (e instanceof Anthropic.RateLimitError) return { message: `Claude is rate limiting requests. ${cached}`, kind: "rate" };
  if (e instanceof Anthropic.InternalServerError || (e instanceof Anthropic.APIError && (e.status ?? 0) >= 500)) return { message: `Claude is unavailable or overloaded right now. ${cached}`, kind: "down" };
  if (e instanceof Anthropic.BadRequestError) return { message: `Claude rejected the request: ${e.message}`, kind: "bad_request" };
  return { message: e instanceof Error ? e.message : String(e), kind: "other" };
}
