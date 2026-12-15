/** npm run usage: today's tokens and estimated cost, by route and model, against DAILY_TOKEN_BUDGET. */
import { scriptDb } from "./db";
import { estimateUsd, type UsageRow } from "@/lib/llm/pricing";
import { tokensUsedToday, budgetDayStart, dailyBudget } from "@/lib/llm/client";

async function main() {
  const db = scriptDb();
  const start = budgetDayStart();
  const res = await db.from("llm_usage").select("route, model, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens").gte("at", start.toISOString());
  if (res.error) throw new Error(res.error.message);
  const rows = res.data as (UsageRow & { route: string })[];
  const groups = new Map<string, (UsageRow & { route: string })[]>();
  for (const r of rows) groups.set(`${r.route} · ${r.model}`, [...(groups.get(`${r.route} · ${r.model}`) ?? []), r]);
  console.log(`Today (since ${start.toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} IST): ${rows.length} calls`);
  for (const [k, g] of groups) {
    const sum = (f: keyof UsageRow) => g.reduce((s, r) => s + Number(r[f]), 0);
    console.log(`  ${k.padEnd(34)} calls=${g.length} in=${sum("input_tokens")} out=${sum("output_tokens")} cacheRead=${sum("cache_read_tokens")} cacheWrite=${sum("cache_write_tokens")} ~$${estimateUsd(g).toFixed(3)}`);
  }
  const budget = dailyBudget();
  console.log(`Total ~$${estimateUsd(rows).toFixed(3)} · budget used ${(await tokensUsedToday(db)).toLocaleString("en-IN")} of ${budget.toLocaleString("en-IN")} tokens`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
