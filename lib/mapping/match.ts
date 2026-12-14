/**
 * Deterministic line matching, in the spec's order: buyer code, normalized MPN, alias, fuzzy description.
 * Group statements and bundles are never matched here; they go to the LLM leftovers call.
 * Pure functions, unit tested in tests/mapping.test.ts.
 */

export const REVIEW_THRESHOLD = 0.85;

export interface CatalogLine {
  rfx_line_id: string;
  line_no: number;
  item_id: string;
  buyer_item_code: string;
  manufacturer: string | null;
  mpn: string | null;
  description: string;
  category: string;
  approved_alternates: { manufacturer: string; mpn: string }[];
}

export interface MatchInput {
  scope: "line" | "group";
  raw_item_code: string | null;
  raw_mpn: string | null;
  raw_description: string;
  offered_brand: string | null;
  is_alternate: boolean;
  against_reference: string | null;
  bundle_components: string[];
}

export interface Alias {
  item_id: string;
  alias_code: string | null;
  alias_text: string | null;
}

export type Method = "buyer_code" | "mpn" | "alias" | "fuzzy";

export interface Match {
  rfx_line_id: string;
  method: Method;
  score: number;
  /** the offered part is one of the line's approved alternates */
  approved_alternate: boolean;
}

/** Strip spaces, slashes, dashes, dots, brackets and case: "6205-2RSH/C3" -> "62052RSHC3". */
export const normMpn = (s: string) => s.toUpperCase().replace(/[\s/\\\-._(),]+/g, "");

export function tokens(s: string): Set<string> {
  return new Set(
    s
      .toLowerCase()
      .replace(/(\d)\s*x\s*(\d)/g, "$1 $2") // 25x52x15 -> 25 52 15
      .split(/[^a-z0-9.]+/)
      .map((t) => t.replace(/^\.+|\.+$/g, ""))
      .filter((t) => t.length > 0 && !STOP.has(t)),
  );
}
const STOP = new Set(["and", "the", "of", "for", "with", "per", "pc", "pcs", "no", "nos", "a", "mm"]);

/** Dice coefficient of two token sets. */
export function dice(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) return 0;
  let inter = 0;
  for (const t of a) if (b.has(t)) inter++;
  return (2 * inter) / (a.size + b.size);
}

/** Text a vendor line is compared against: make, part number, description. */
const lineText = (l: CatalogLine) => [l.manufacturer, l.mpn, l.description].filter(Boolean).join(" ");

export function matchItem(item: MatchInput, lines: CatalogLine[], aliases: Alias[]): Match | null {
  if (item.scope === "group" || item.bundle_components.length > 1) return null;

  // 1. buyer code
  if (item.raw_item_code) {
    const code = normMpn(item.raw_item_code);
    const hit = lines.find((l) => normMpn(l.buyer_item_code) === code);
    if (hit) return { rfx_line_id: hit.rfx_line_id, method: "buyer_code", score: 1, approved_alternate: false };
  }

  // 2. normalized MPN. For an alternate, the reference it replaces identifies the line; the offered MPN may be an approved alternate.
  const haystacks = (item.is_alternate ? [item.against_reference, item.raw_mpn] : [item.raw_mpn, item.raw_description, item.against_reference])
    .filter((s): s is string => !!s)
    .map(normMpn);
  type Hit = { line: CatalogLine; keyLen: number; exact: boolean; alt: boolean };
  const hits: Hit[] = [];
  for (const l of lines) {
    const keys = [
      ...(l.mpn ? [{ k: normMpn(l.mpn), alt: false }] : []),
      ...l.approved_alternates.map((a) => ({ k: normMpn(a.mpn), alt: true })),
    ].filter((x) => x.k.length >= 5);
    for (const { k, alt } of keys) {
      const exact = haystacks.some((h) => h === k);
      if (exact || haystacks.some((h) => h.includes(k))) hits.push({ line: l, keyLen: k.length, exact, alt });
    }
  }
  if (hits.length) {
    hits.sort((a, b) => Number(b.exact) - Number(a.exact) || b.keyLen - a.keyLen);
    const best = hits[0];
    const rival = hits.find((h) => h.line.rfx_line_id !== best.line.rfx_line_id && h.keyLen === best.keyLen && h.exact === best.exact);
    const score = rival ? 0.6 : best.exact ? 1 : 0.95;
    // an approved alternate only counts when the vendor offered it, not when it is the reference being replaced
    // Approved alternate = a different make whose part number is on the line's approved list.
    // Same-make offers are the primary part even when an alternate's MPN normalizes identically (SKF vs FAG 6206-2Z/C3).
    const offered = item.raw_mpn ? normMpn(item.raw_mpn) : null;
    const otherMake = item.is_alternate || (!!item.offered_brand && !!best.line.manufacturer && !sameMake(item.offered_brand, best.line.manufacturer));
    const approvedAlt =
      otherMake &&
      !!offered &&
      best.line.approved_alternates.some((a) => offered.includes(normMpn(a.mpn)) && (!item.offered_brand || sameMake(item.offered_brand, a.manufacturer)));
    return { rfx_line_id: best.line.rfx_line_id, method: "mpn", score, approved_alternate: approvedAlt };
  }

  // 3. alias saved by a buyer (vendor code first, then exact description)
  const code = item.raw_item_code ? normMpn(item.raw_item_code) : null;
  const desc = normText(item.raw_description);
  const alias = aliases.find((a) => (code && a.alias_code && normMpn(a.alias_code) === code) || (a.alias_text && normText(a.alias_text) === desc));
  if (alias) {
    const l = lines.find((x) => x.item_id === alias.item_id);
    if (l) return { rfx_line_id: l.rfx_line_id, method: "alias", score: 1, approved_alternate: false };
  }

  // 4. fuzzy description; ambiguity (a close runner-up) caps the score below the review threshold
  if (item.is_alternate) return null; // a different make never auto-maps on words alone
  const q = tokens([item.offered_brand, item.raw_description].filter(Boolean).join(" "));
  const scored = lines.map((l) => ({ l, s: dice(q, tokens(lineText(l))) })).sort((a, b) => b.s - a.s);
  const [top, second] = scored;
  if (!top || top.s < 0.5) return null;
  const gap = top.s - (second?.s ?? 0);
  const score = gap < 0.1 ? Math.min(top.s, 0.7) : top.s;
  return { rfx_line_id: top.l.rfx_line_id, method: "fuzzy", score: Math.round(score * 1000) / 1000, approved_alternate: false };
}

/** "Schaeffler FAG" ~ "FAG", "L&T (Lauritz Knudsen)" ~ "L&T" */
export function sameMake(a: string, b: string): boolean {
  const x = normText(a), y = normText(b);
  return x === y || x.split(" ").some((t) => t.length >= 2 && y.split(" ").includes(t));
}

export const normText = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
