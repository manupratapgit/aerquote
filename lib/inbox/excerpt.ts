/** Where in a file an entry was read: the line or paragraph holding the quoted words. Pure. */
import { tokens } from "@/lib/mapping/match";

/**
 * Index of the text that holds the quote: the one sharing the most of its words (ties go to the one nearest the
 * stored position). Falls back to the stored position when nothing shares a word.
 */
export function findHit(texts: string[], quote: string | null | undefined, hint: number | null | undefined): number {
  const h = hint != null && hint >= 0 && hint < texts.length ? hint : 0;
  const q = tokens(quote ?? "");
  if (!q.size) return h;
  let best = -1, bestScore = 0;
  texts.forEach((t, i) => {
    const tt = tokens(t);
    let n = 0;
    for (const w of q) if (tt.has(w)) n++;
    const score = n / q.size;
    if (score > bestScore || (score === bestScore && score > 0 && Math.abs(i - h) < Math.abs(best - h))) {
      best = i;
      bestScore = score;
    }
  });
  return best >= 0 && bestScore >= 0.5 ? best : h;
}

/** A window of `around` items either side of i, within bounds. */
export function windowAround(n: number, i: number, around: number): [number, number] {
  const from = Math.max(0, i - around);
  return [from, Math.min(n, i + around + 1)];
}

/** "C12" -> { r: 11, c: 2 } (zero-based). */
export function cellRef(a: string | null | undefined): { r: number; c: number } | null {
  const m = a?.trim().toUpperCase().match(/^([A-Z]{1,3})(\d+)$/);
  if (!m) return null;
  const c = [...m[1]].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;
  return { r: Number(m[2]) - 1, c };
}

export const colName = (c: number): string => (c < 0 ? "" : colName(Math.floor(c / 26) - 1) + String.fromCharCode(65 + (c % 26)));

/** What "View source" shows for one entry. */
export type Excerpt =
  | { kind: "grid"; sheet: string; cols: string[]; rows: { n: number; cells: string[] }[]; hit: { r: number; c: number } | null }
  | { kind: "lines"; label: string; rows: { n: number; text: string }[]; hit: number }
  | { kind: "none"; message: string };

/** Where an entry was read, for "View source". */
export interface SourceRef {
  fileId: string;
  fileName: string;
  kind: string;
  where: string;
  quote: string | null;
  sheet: string | null;
  cell: string | null;
  page: number | null;
  line: number | null;
  para: number | null;
  region: string | null;
}
