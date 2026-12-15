import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { notAQuote } from "@/lib/ingest/ingest";

/** Minimal stand-in for the two queries notAQuote makes. */
function fakeDb(itemIds: string[], mapped: number) {
  const q = (result: unknown) => {
    const chain: Record<string, unknown> = {};
    for (const m of ["select", "eq", "in", "neq"]) chain[m] = () => chain;
    chain.then = (res: (v: unknown) => unknown) => Promise.resolve(result).then(res);
    return chain;
  };
  return { from: (t: string) => (t === "extracted_items" ? q({ data: itemIds.map((id) => ({ id })) }) : q({ count: mapped })) } as unknown as SupabaseClient;
}

describe("not-a-quote check after reading", () => {
  it("flags a file with nothing quote-like", async () => {
    expect(await notAQuote(fakeDb([], 0), "f", 0, 0, 0)).toMatch(/Nothing quote-like/);
  });
  it("flags entries that match no RFx line when there are no terms or answers", async () => {
    expect(await notAQuote(fakeDb(["a", "b"], 0), "f", 2, 0, 0)).toMatch(/none matches a line/);
  });
  it("passes a normal quote", async () => {
    expect(await notAQuote(fakeDb(["a"], 1), "f", 1, 0, 0)).toBeNull();
    expect(await notAQuote(fakeDb([], 0), "f", 0, 2, 0)).toBeNull();
  });
});
