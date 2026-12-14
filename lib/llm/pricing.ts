/** USD per million tokens. Used only for the cost estimate in `npm run usage` and the inbox footer. */
const PRICES: Record<string, { input: number; output: number; cacheRead: number; cacheWrite: number }> = {
  "claude-sonnet-5-5": { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 },
  "claude-haiku-5-5": { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125 },
};

export interface UsageRow {
  model: string;
  input_tokens: number;
  output_tokens: number;
  cache_read_tokens: number;
  cache_write_tokens: number;
}

export function estimateUsd(rows: UsageRow[]): number {
  return rows.reduce((sum, r) => {
    const p = PRICES[r.model];
    if (!p) return sum;
    return (
      sum +
      (r.input_tokens * p.input + r.output_tokens * p.output + r.cache_read_tokens * p.cacheRead + r.cache_write_tokens * p.cacheWrite) /
        1_000_000
    );
  }, 0);
}
