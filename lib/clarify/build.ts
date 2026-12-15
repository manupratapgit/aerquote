/**
 * Clarification emails. Pure TypeScript.
 *
 * Confidentiality by construction: the vendor-facing questions are written from fixed per-type wording, the RFx's own
 * line data (shared with every vendor anyway) and this vendor's own quoted values. Exception messages are never copied,
 * because they are buyer-internal (an outlier message names the median of other vendors' prices; a missing-line message
 * can name the incumbent). The model that polishes the email sees only this payload, and findLeaks() checks the result.
 */

export interface ClarifyVendor {
  id: string;
  name: string;
  short_code: string;
  contact_email: string | null;
}

export interface ClarifyLine {
  id: string;
  line_no: number;
  code: string;
  description: string;
  manufacturer: string | null;
  mpn: string | null;
  uom_requested: string;
}

export interface ClarifyException {
  id: string;
  vendor_id: string;
  rfx_line_id: string | null;
  type: string;
  severity: string;
  status: string;
  /** Buyer-internal. Used only to read question numbers for questionnaire_unanswered; never copied. */
  message: string;
}

/** This vendor's own quoted values for a line, as the vendor wrote them. */
export interface OwnQuote {
  rfx_line_id: string;
  raw_price: number | null;
  raw_currency: string | null;
  raw_uom: string | null;
  offered_brand: string | null;
}

export interface QuestionLine {
  line_no: number;
  item: string;
  you_quoted?: string;
  you_offered?: string;
}

export interface Question {
  type: string;
  topic: string;
  ask: string;
  lines: QuestionLine[];
}

export interface ClarifyPayload {
  rfx_code: string;
  rfx_title: string;
  vendor_name: string;
  buyer_name: string;
  buyer_role: string;
  reply_by: string;
  questions: Question[];
  exception_ids: string[];
}

/** Vendor-facing wording per exception type. Info types and buyer-only checks are not asked. */
export const ASK: Record<string, { topic: string; ask: string } | null> = {
  missing_line: { topic: "Lines not quoted", ask: "Please quote these lines, or confirm that you will not quote them." },
  unit_ambiguous: { topic: "Price per unit", ask: "Please give a separate price per unit, in the unit the RFQ asks for, for each of these lines." },
  pack_size_assumed: { topic: "Pack size", ask: "Your quote does not state the pack size behind the price. Please confirm the pack size for these lines." },
  gst_mismatch: { topic: "GST rate", ask: "Please confirm the GST rate and HSN code for these lines." },
  freight_excluded: { topic: "Freight", ask: "Your quote excludes freight. Please give a delivered price to our plant, or the freight charge per consignment." },
  duty_excluded: { topic: "Customs duty", ask: "Your quote excludes customs duty. Please confirm the delivered price including duty, or the duty rate and HS code you expect." },
  conditional_discount: { topic: "Discount condition", ask: "Your quote offers a discount with a minimum order condition. Please confirm whether the threshold applies per purchase order or to the annual contract value." },
  conflicting_values: { topic: "Values that differ between your documents", ask: "Your documents state different values. Please confirm which value is binding." },
  alternate_offered: null,
  alternate_not_approved: { topic: "Make offered", ask: "You offered a different make from the one specified. Please quote the specified make, or send the datasheet of the offered make for our engineering review." },
  price_outlier: { topic: "Unit price confirmation", ask: "Please confirm your unit price for these lines, so we can rule out a decimal or unit error." },
  low_confidence_read: { topic: "Unreadable price", ask: "We could not read the price clearly on your document for these lines. Please confirm the price." },
  inferred_from_baseline: { topic: "Rate in writing", ask: "You wrote \"same rate as last PO\" for these lines. Please confirm the unit price in writing." },
  list_price_unknown: { topic: "List price", ask: "Your price is a discount off list price, but the list price is not stated. Please share the list price or the net price for these lines." },
  validity_short: { topic: "Quote validity", ask: "Your quote validity is shorter than the 90 days the RFQ asks for. Please extend validity to 90 days." },
  escalation_clause: { topic: "Price escalation", ask: "Your quote allows prices to change during the contract. Please confirm firm prices for the contract period." },
  questionnaire_unanswered: { topic: "Questionnaire", ask: "Please answer these questions from the RFQ questionnaire." },
  currency_converted: null,
};

export const ORDER = Object.keys(ASK);

const money = (n: number) => n.toLocaleString("en-IN", { maximumFractionDigits: 2 });

export function ownQuoteText(q: OwnQuote | undefined): string | undefined {
  if (!q || q.raw_price == null) return undefined;
  return `${q.raw_currency ?? "INR"} ${money(q.raw_price)}${q.raw_uom ? ` per ${q.raw_uom}` : ""}`;
}

export const SHOW_OWN_PRICE = new Set(["price_outlier", "conflicting_values", "low_confidence_read", "unit_ambiguous", "pack_size_assumed", "gst_mismatch"]);

export function buildQuestions(
  vendor: ClarifyVendor,
  exceptions: ClarifyException[],
  lines: ClarifyLine[],
  own: OwnQuote[],
): { questions: Question[]; exception_ids: string[] } {
  const mine = exceptions.filter((e) => e.vendor_id === vendor.id && (e.status === "open" || e.status === "sent_to_vendor") && ASK[e.type]);
  const lineById = new Map(lines.map((l) => [l.id, l]));
  const ownByLine = new Map(own.map((o) => [o.rfx_line_id, o]));
  const byType = new Map<string, ClarifyException[]>();
  for (const e of mine) byType.set(e.type, [...(byType.get(e.type) ?? []), e]);

  const questions: Question[] = [];
  for (const type of ORDER) {
    const list = byType.get(type);
    if (!list) continue;
    const a = ASK[type]!;
    const qLines = list
      .filter((e) => e.rfx_line_id && lineById.has(e.rfx_line_id))
      .map((e) => lineById.get(e.rfx_line_id!)!)
      .sort((x, y) => x.line_no - y.line_no)
      .map((l): QuestionLine => {
        const o = ownByLine.get(l.id);
        const spec = [l.manufacturer, l.mpn].filter(Boolean).join(" ");
        const ql: QuestionLine = { line_no: l.line_no, item: `${l.description}${spec ? ` (${spec})` : ""}, per ${l.uom_requested}` };
        if (SHOW_OWN_PRICE.has(type)) ql.you_quoted = ownQuoteText(o);
        if (type === "alternate_not_approved" && o?.offered_brand) ql.you_offered = o.offered_brand;
        return ql;
      });
    let ask = a.ask;
    if (type === "conditional_discount") ask = discountAsk(list.every((e) => hasThreshold(e.message)));
    if (type === "questionnaire_unanswered") {
      const qs = [...new Set(list.flatMap((e) => e.message.match(/Q\d+/g) ?? []))];
      if (qs.length) ask = `Please answer these questions from the RFQ questionnaire: ${qs.join(", ")}.`;
    }
    if (type === "conflicting_values" && qLines.length === 0) ask = "Your documents state different values for lead time or questionnaire answers. Please confirm which values are binding.";
    questions.push({ type, topic: a.topic, ask, lines: qLines });
  }
  return { questions, exception_ids: mine.map((e) => e.id) };
}

/** Deterministic email. Used when the model is unavailable, over budget, or its draft fails the leak check. */
export function renderTemplate(p: ClarifyPayload): { subject: string; body: string } {
  const subject = `${p.rfx_code}: clarifications on your quotation`;
  const parts = [
    `Dear ${p.vendor_name} team,`,
    "",
    `Thank you for your quotation for ${p.rfx_code} (${p.rfx_title}). Before we can evaluate it fully, we need a few clarifications:`,
    "",
  ];
  p.questions.forEach((q, i) => {
    parts.push(`${i + 1}. ${q.topic}: ${q.ask}`);
    for (const l of q.lines) parts.push(`   - Line ${l.line_no}: ${l.item}${l.you_quoted ? `. You quoted ${l.you_quoted}.` : ""}${l.you_offered ? `. You offered ${l.you_offered}.` : ""}`);
    parts.push("");
  });
  parts.push(`Please reply by ${p.reply_by}. You can reply in any format: a revised sheet, a PDF or a short email is fine. Only the points above need an answer.`, "", "Regards,", p.buyer_name, p.buyer_role);
  return { subject, body: parts.join("\n") };
}

// ---------------------------------------------------------------- leak check

export interface LeakContext {
  /** Every other vendor on the RFx. */
  others: { name: string; short_code: string }[];
  own_short_code: string;
  /** Unit prices this vendor must not see: other vendors' quotes (raw and normalized) and PO history with other vendors. */
  forbidden_prices: number[];
  /** Prices this vendor quoted itself; allowed even if they coincide with a forbidden price. */
  own_prices: number[];
  /** Numbers in the RFx's own text (item specs, part numbers, sizes), which every vendor already has. */
  rfx_numbers?: number[];
}

/** Every number written in RFx text such as "Bearing 6305-2RS" or "230 V". */
export function numbersIn(texts: string[]): number[] {
  return texts.flatMap((t) => [...t.matchAll(/\d+(?:\.\d+)?/g)].map((m) => Number(m[0])));
}

export interface Leak {
  kind: "vendor_name" | "vendor_code" | "price" | "phrase";
  text: string;
}

const GENERIC = new Set(["pvt", "ltd", "private", "limited", "co", "company", "and", "&", "the", "india", "industrial", "industries", "traders", "trading", "supplies", "supply", "enterprises", "corporation", "corp", "llp", "inc", "solutions", "agencies", "sales", "services"]);

/** Distinctive name tokens: "Shree Ganesh Traders" -> ["shree ganesh traders", "shree ganesh"]. */
function nameForms(name: string): string[] {
  const full = name.toLowerCase().replace(/[^a-z0-9& ]/g, " ").replace(/\s+/g, " ").trim();
  const words = full.split(" ").filter((w) => !GENERIC.has(w));
  const forms = new Set([full]);
  if (words.length >= 2) forms.add(words.slice(0, 2).join(" "));
  else if (words.length === 1 && words[0].length >= 5) forms.add(words[0]);
  return [...forms];
}

const PHRASES = [
  /\bother (vendors?|suppliers?|bidders?|quotes?|quotations?|offers?)\b/i,
  /\bcompetit(or|ors|ive bids?|ion)\b/i,
  /\bmedian\b/i,
  /\blowest (quote|price|bid|offer)\b/i,
  /\bL1\b/,
  /\bmarket (rate|price)\b/i,
  /\blast PO (price|rate) (is|was|of)\b/i,
  /\bbenchmark\b/i,
];

const near = (a: number, b: number) => Math.abs(a - b) <= Math.max(0.005, Math.abs(b) * 0.005);

export function findLeaks(text: string, c: LeakContext): Leak[] {
  const leaks: Leak[] = [];
  const lower = ` ${text.toLowerCase().replace(/[^a-z0-9& ]/g, " ").replace(/\s+/g, " ")} `;
  for (const o of c.others) {
    for (const f of nameForms(o.name)) if (lower.includes(` ${f} `)) leaks.push({ kind: "vendor_name", text: o.name });
  }
  for (const m of text.matchAll(/\bV\d{1,2}\b/g)) if (m[0] !== c.own_short_code) leaks.push({ kind: "vendor_code", text: m[0] });
  for (const re of PHRASES) {
    const m = text.match(re);
    if (m) leaks.push({ kind: "phrase", text: m[0] });
  }
  // Any number in the text that equals a forbidden price and is not one of the vendor's own prices.
  for (const m of text.matchAll(/(?<![\w.])\d{1,3}(?:,\d{2,3})*(?:\.\d+)?(?![\w])|(?<![\w.,])\d+(?:\.\d+)?(?![\w,])/g)) {
    const n = Number(m[0].replace(/,/g, ""));
    if (!Number.isFinite(n) || n < 1) continue;
    const before = text.slice(Math.max(0, (m.index ?? 0) - 8), m.index).toLowerCase();
    const after = text.slice((m.index ?? 0) + m[0].length, (m.index ?? 0) + m[0].length + 6).toLowerCase();
    if (/(line|lines|q|no\.?)\s*$/.test(before) || /^\s*(days?|%)/.test(after)) continue;
    const moneyish = /(inr|rs\.?|₹|usd|\$)\s*$/.test(before) || m[0].includes(".") || n >= 100;
    if (!moneyish) continue;
    if (c.own_prices.some((p) => near(n, p))) continue;
    if (c.rfx_numbers?.some((p) => p === n)) continue;
    if (c.forbidden_prices.some((p) => near(n, p))) leaks.push({ kind: "price", text: m[0] });
  }
  const seen = new Set<string>();
  return leaks.filter((l) => (seen.has(l.kind + l.text) ? false : (seen.add(l.kind + l.text), true)));
}

/** A discount with a stated minimum order raises the per-PO or per-contract question; one without asks for net prices. */
export const hasThreshold = (message: string) => /threshold/i.test(message);
export function discountAsk(withThreshold: boolean): string {
  return withThreshold
    ? ASK.conditional_discount!.ask
    : "Your quote offers a discount on each order. Please confirm whether your unit prices already include it, or send your net prices after the discount.";
}
