/** Rows for the vendor review page, built from the grouped entries. Pure; what the client list renders. */
import { compareFields, fileGst, groupItems, HARD_TO_READ, live, matchReason, primaryMapping, quoteDiffers, suggestLines, exactMatchIds, type CompareField, type RItem, type RLine, type RQuote } from "./review";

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

export interface LineRef {
  id: string;
  line_no: number;
  label: string;
  code: string;
  /** searched in "Pick another line", not shown */
  description?: string;
}

export interface ReviewRow {
  id: string;
  description: string;
  code: string | null;
  price: string | null;
  gst: string | null;
  condition: string | null;
  corrected_from: number | null;
  hard: boolean;
  alternate: boolean;
  against: string | null;
  group: string | null; // "Group statement" or "Bundle: a + b"
  reasons: string[];
  /** set for an entry mapped to one line */
  line: (LineRef & { reason: string; approved: boolean; note: string | null }) | null;
  /** set for a group statement or bundle: every line it covers */
  lines: (LineRef & { reason: string })[];
  compare: CompareField[];
  suggestions: LineRef[];
  showQuote: boolean;
  source: SourceRef;
}

export interface MatchedRow {
  id: string;
  line_no: number;
  label: string;
  more: number; // further lines a group statement covers
  description: string;
  price: string | null;
  reason: string;
  confirmed: boolean;
  exact: boolean;
  source: SourceRef;
}

export interface LooseRow {
  id: string;
  description: string;
  code: string | null;
  mpn: string | null;
  brand: string | null;
  uom: string | null;
  price: string | null;
  ignored: boolean;
  inMaster: string | null;
  showQuote: boolean;
  source: SourceRef;
}

type Item = RItem & {
  file_name: string;
  raw_mpn: string | null;
  against_reference: string | null;
  condition: string | null;
  printed_price_before_correction: number | null;
  source: RItem["source"] & { kind: string; sheet?: string | null; cell?: string | null; page?: number | null; paragraph_index?: number | null; line_index?: number | null; region_hint?: string | null };
};

export function where(s: Item["source"]): string {
  switch (s.kind) {
    case "xlsx":
      return `${s.sheet ?? "sheet"}${s.cell ? ` ${s.cell}` : ""}`;
    case "pdf":
      return `page ${s.page ?? "?"}`;
    case "docx":
      return `paragraph ${s.paragraph_index ?? "?"}`;
    case "email":
      return `line ${s.line_index ?? "?"}`;
    default:
      return s.region_hint ?? "photo";
  }
}

const num = (n: number) => n.toLocaleString("en-IN", { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 });
/** Price as the vendor wrote it, per the vendor's unit. */
export const priceText = (i: Pick<RItem, "raw_price" | "raw_currency" | "raw_uom">) =>
  i.raw_price == null ? null : `${`${i.raw_currency ?? ""} ${num(i.raw_price)}`.trim()}${i.raw_uom ? ` per ${i.raw_uom}` : ""}`;

const src = (i: Item): SourceRef => ({
  fileId: i.vendor_file_id, fileName: i.file_name, kind: i.source.kind, where: where(i.source), quote: i.source.quote ?? null,
  sheet: i.source.sheet ?? null, cell: i.source.cell ?? null, page: i.source.page ?? null, line: i.source.line_index ?? null, para: i.source.paragraph_index ?? null, region: i.source.region_hint ?? null,
});

export interface ReviewView {
  review: ReviewRow[];
  matched: MatchedRow[];
  loose: LooseRow[];
  exact: number;
  fileGst: Record<string, string>;
}

export function reviewView(items: Item[], lines: RLine[], quotes: RQuote[], o: { ignored: string[]; inMaster: { code: string | null; text: string | null; item_code: string }[] }): ReviewView {
  const g = groupItems(items, lines, quotes);
  const byId = new Map(lines.map((l) => [l.id, l]));
  const ref = (l: RLine): LineRef => ({ id: l.id, line_no: l.line_no, label: l.label, code: l.code, description: l.description });
  const gst: Record<string, string> = {};
  for (const f of new Set(items.map((i) => i.vendor_file_id))) {
    const t = fileGst(items, f);
    if (t) gst[f] = t;
  }
  const rowGst = (i: Item) => (i.raw_gst_text && gst[i.vendor_file_id] !== i.raw_gst_text ? i.raw_gst_text : null);
  const exactIds = new Set(exactMatchIds(g));

  const review: ReviewRow[] = g.review.map(({ item, reasons }) => {
    const i = item as Item;
    const group = i.scope === "group" ? "Group statement" : i.bundle_components.length > 1 ? `Bundle: ${i.bundle_components.join(" + ")}` : null;
    const p = primaryMapping(i);
    const line = p && !group ? byId.get(p.rfx_line_id) : undefined;
    return {
      id: i.id, description: i.raw_description, code: i.raw_item_code, price: priceText(i), gst: rowGst(i), condition: i.condition,
      corrected_from: i.printed_price_before_correction, hard: i.confidence < HARD_TO_READ, alternate: i.is_alternate, against: i.against_reference,
      group, reasons,
      line: line && p ? { ...ref(line), reason: matchReason(p), approved: p.approved_alternate, note: p.status === "needs_review" ? p.reason : null } : null,
      lines: group ? live(i).map((m) => byId.get(m.rfx_line_id) && { ...ref(byId.get(m.rfx_line_id)!), reason: matchReason(m) }).filter((x): x is LineRef & { reason: string } => !!x).sort((a, b) => a.line_no - b.line_no) : [],
      compare: line && p ? compareFields(i, line, p, quotes) : [],
      suggestions: suggestLines(i, lines).map(ref),
      showQuote: quoteDiffers(i),
      source: src(i),
    };
  });

  const matched: MatchedRow[] = g.matched.map((it) => {
    const i = it as Item;
    const l = live(i);
    const p = primaryMapping(i)!;
    const line = byId.get(p.rfx_line_id);
    return {
      id: i.id, line_no: line?.line_no ?? 0, label: line?.label ?? "", more: l.length - 1, description: i.raw_description, price: priceText(i),
      reason: matchReason(p), confirmed: l.every((m) => m.status === "confirmed"), exact: l.some((m) => exactIds.has(m.id)), source: src(i),
    };
  });

  const ignored = new Set(o.ignored);
  const master = (i: Item) => o.inMaster.find((a) => (i.raw_item_code && a.code === i.raw_item_code) || a.text === i.raw_description)?.item_code ?? null;
  const loose: LooseRow[] = g.notOnRfx.map((it) => {
    const i = it as Item;
    return { id: i.id, description: i.raw_description, code: i.raw_item_code, mpn: i.raw_mpn, brand: i.offered_brand, uom: i.raw_uom, price: priceText(i), ignored: ignored.has(i.id), inMaster: master(i), showQuote: quoteDiffers(i), source: src(i) };
  });

  return { review, matched, loose, exact: exactIds.size, fileGst: gst };
}
