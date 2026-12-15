/**
 * AerSell: what one vendor sees for one RFQ. Pure, so the confidentiality test can check the whole output.
 *
 * Built only from: the RFQ header and lines (sent to every vendor anyway), this vendor's own exceptions (type, line,
 * status; the buyer-internal message is never read), this vendor's own quoted values, what this vendor's own replies
 * contained, and this vendor's own row of an approved award. Other vendors' names, prices and ranks are not inputs to
 * any field, and the questions use the same fixed wording as the clarification emails.
 */
import { GENERIC_UNIT } from "@/lib/normalize/normalize";
import { ASK, ORDER, SHOW_OWN_PRICE, ownQuoteText, type ClarifyLine, type OwnQuote, discountAsk } from "@/lib/clarify/build";

export interface SellerException {
  id: string;
  vendor_id: string | null;
  rfx_line_id: string | null;
  type: string;
  status: string;
  created_at: string;
  resolution: { reason?: string; by?: string; version?: number } | null;
  /** Buyer-internal; read only for questionnaire numbers ("Q3, Q5"), never copied. */
  message: string;
}

export interface ReplyCoverage {
  /** term types stated in this vendor's replies (freight, duty, lead_time...) */
  termTypes: string[];
  /** RFx lines this vendor's replies gave a value for */
  lineIds: string[];
  /** question numbers the vendor answered in replies after the RFQ was sent */
  answeredQuestions: number[];
  /** newest reply received */
  at: string | null;
}

export interface AwardRow {
  vendor: string; // short code
  lines: number;
  value: number;
}

export type QuestionState = "open" | "answered" | "resolved";

export interface SellerQuestionItem {
  id: string;
  line_no: number | null;
  text: string;
  state: QuestionState;
}

export interface SellerQuestionGroup {
  topic: string;
  ask: string;
  items: SellerQuestionItem[];
}

export interface SellerView {
  vendor_name: string;
  rfx_code: string;
  rfx_title: string;
  buyer_org: string;
  due_date: string | null;
  closed: boolean;
  groups: SellerQuestionGroup[];
  counts: { open: number; answered: number; resolved: number };
  award: { kind: "awarded"; lines: number; value: number } | { kind: "not_awarded" } | null;
}

/** Per-line wording: "Line 12 (Unbrako 119351): please confirm your price per piece; you quoted INR 4.2 per box". */
const LINE_ASK: Record<string, (uom: string) => string> = {
  missing_line: () => "please quote this line, or confirm you will not quote it",
  unit_ambiguous: (u) => `please give a separate price per ${u}`,
  pack_size_assumed: (u) => `please confirm the pack size behind your price per ${u}`,
  gst_mismatch: () => "please confirm the GST rate and HSN code",
  freight_excluded: () => "please give the freight charge, or a delivered price",
  alternate_not_approved: () => "please quote the specified make, or send the datasheet of the make you offered",
  price_outlier: (u) => `please confirm your price per ${u}`,
  low_confidence_read: () => "we could not read your price clearly; please confirm it",
  inferred_from_baseline: (u) => `you wrote "same rate as last PO"; please confirm the price per ${u} in writing`,
  list_price_unknown: (u) => `please share the list price, or your net price per ${u}`,
  conflicting_values: () => "your documents give different prices; please confirm which is binding",
};

/** What kind of reply content answers a vendor-level question. */
const ANSWERED_BY: Record<string, { terms?: string[]; answers?: boolean }> = {
  freight_excluded: { terms: ["freight"] },
  duty_excluded: { terms: ["duty", "freight"] },
  validity_short: { terms: ["validity"] },
  escalation_clause: { terms: ["escalation"] },
  conditional_discount: { terms: ["discount"] },
  conflicting_values: { terms: ["lead_time"], answers: true },
  questionnaire_unanswered: { answers: true },
};

const OPEN = new Set(["open", "sent_to_vendor"]);

/**
 * The vendor-safe form of a questionnaire exception message: question numbers per reason, in fixed wording.
 * Nothing from the buyer's message survives except "Q<n>" tokens.
 */
export function questionnaireKeys(message: string): string {
  const nums = (re: RegExp) => [...new Set(message.match(re)?.[1]?.match(/Q\d+/g) ?? [])];
  const unanswered = nums(/not answered: ([^.]*)/i), blanket = nums(/does not cover ([^.]*)/i), noDoc = nums(/given for ([^.]*)/i);
  const parts = [
    unanswered.length && `Gate questions not answered: ${unanswered.join(", ")}.`,
    blanket.length && `A blanket answer does not cover ${blanket.join(", ")}.`,
    noDoc.length && `No document or reference given for ${noDoc.join(", ")}.`,
  ].filter(Boolean);
  return parts.length ? parts.join(" ") : (message.match(/Q\d+/g) ?? []).join(", ");
}

export function buildSellerView(input: {
  vendor: { id: string; name: string; short_code: string };
  rfx: { code: string; title: string; buyer_org: string; due_date: string | null; status: string };
  lines: ClarifyLine[];
  exceptions: SellerException[];
  own: OwnQuote[];
  coverage: ReplyCoverage;
  awardRows: AwardRow[] | null;
}): SellerView {
  const { vendor, rfx, coverage } = input;
  const lineById = new Map(input.lines.map((l) => [l.id, l]));
  const ownByLine = new Map(input.own.map((o) => [o.rfx_line_id, o]));
  const terms = new Set(coverage.termTypes);
  const replyLines = new Set(coverage.lineIds);

  // Only this vendor's questions that the email builder would ask. Buyer decisions (accepted, edited, ignored) are
  // the buyer's business and are not shown; questions resolved by the vendor's own reply are.
  const mine = input.exceptions.filter(
    (e) => e.vendor_id === vendor.id && ASK[e.type] && (OPEN.has(e.status) || (e.status === "resolved" && e.resolution?.by === "vendor_reply")),
  );

  const stateOf = (e: SellerException): QuestionState => {
    if (e.status === "resolved") return "resolved";
    if (!coverage.at || coverage.at < e.created_at) return "open";
    if (e.rfx_line_id) return replyLines.has(e.rfx_line_id) ? "answered" : "open";
    const by = ANSWERED_BY[e.type];
    if (e.type === "questionnaire_unanswered") {
      // answered only when every question it names was answered, not when any answer arrived
      const asked = (e.message.match(/Q\d+/g) ?? []).map((q) => Number(q.slice(1)));
      return asked.length && asked.every((n) => coverage.answeredQuestions.includes(n)) ? "answered" : "open";
    }
    return by && ((by.terms ?? []).some((t) => terms.has(t)) || (by.answers && coverage.answeredQuestions.length > 0)) ? "answered" : "open";
  };

  const groups: SellerQuestionGroup[] = [];
  for (const type of ORDER) {
    const list = mine.filter((e) => e.type === type);
    if (!list.length) continue;
    const a = ASK[type]!;
    const items: SellerQuestionItem[] = list.map((e) => {
      const l = e.rfx_line_id ? lineById.get(e.rfx_line_id) : undefined;
      if (!l) {
        let text = a.ask;
        if (type === "questionnaire_unanswered") {
          // the buyer-internal message is read only for question numbers per reason, never copied
          const nums = (re: RegExp) => [...new Set(e.message.match(re)?.[1]?.match(/Q\d+/g) ?? [])];
          const unanswered = nums(/not answered: ([^.]*)/i), blanket = nums(/does not cover ([^.]*)/i), noDoc = nums(/given for ([^.]*)/i);
          const any = [...new Set(e.message.match(/Q\d+/g) ?? [])];
          const asks = [
            unanswered.length && `Please answer these questions from the RFQ questionnaire: ${unanswered.join(", ")}.`,
            blanket.length && `Please answer ${blanket.join(", ")} on its own with a yes or no. A "yes to all" reply cannot cover ${blanket.length === 1 ? "it" : "them"}, because ${blanket.length === 1 ? "it is" : "they are"} asked the other way round.`,
            noDoc.length && `For ${noDoc.join(", ")}, please attach the certificate or letter the question asks for, or give its number and date.`,
          ].filter(Boolean);
          if (asks.length) text = asks.join(" ");
          else if (any.length) text = `Please answer these questions from the RFQ questionnaire: ${any.join(", ")}.`;
        }
        if (type === "conditional_discount") text = discountAsk(e.message === "threshold");
        if (type === "conflicting_values") text = "Your documents state different values for lead time or questionnaire answers. Please confirm which values are binding.";
        return { id: e.id, line_no: null, text, state: stateOf(e) };
      }
      const o = ownByLine.get(l.id);
      const spec = [l.manufacturer, l.mpn].filter(Boolean).join(" ") || l.description;
      const ask = (LINE_ASK[type] ?? (() => a.ask))(l.uom_requested);
      let tail = "";
      if (type === "unit_ambiguous" && o?.raw_uom && GENERIC_UNIT.test(o.raw_uom.trim()) && ownQuoteText(o))
        return { id: e.id, line_no: l.line_no, text: `Line ${l.line_no} (${spec}): please confirm that your price of ${ownQuoteText(o)} is per ${l.uom_requested}, or give the price per ${l.uom_requested}`, state: stateOf(e) };
      if (type === "unit_ambiguous" && o?.raw_uom) tail = `; you quoted per ${o.raw_uom}`;
      else if (SHOW_OWN_PRICE.has(type) && ownQuoteText(o)) tail = `; you quoted ${ownQuoteText(o)}`;
      if (type === "alternate_not_approved" && o?.offered_brand) tail = `; you offered ${o.offered_brand}`;
      return { id: e.id, line_no: l.line_no, text: `Line ${l.line_no} (${spec}): ${ask}${tail}`, state: stateOf(e) };
    });
    const rank = { open: 0, answered: 1, resolved: 2 };
    items.sort((x, y) => rank[x.state] - rank[y.state] || (x.line_no ?? 0) - (y.line_no ?? 0));
    groups.push({ topic: a.topic, ask: a.ask, items });
  }
  const all = groups.flatMap((g) => g.items);
  const count = (s: QuestionState) => all.filter((i) => i.state === s).length;

  let award: SellerView["award"] = null;
  if (input.awardRows) {
    const row = input.awardRows.find((r) => r.vendor === vendor.short_code);
    award = row && row.lines > 0 ? { kind: "awarded", lines: row.lines, value: row.value } : { kind: "not_awarded" };
  }

  return {
    vendor_name: vendor.name,
    rfx_code: rfx.code,
    rfx_title: rfx.title,
    buyer_org: rfx.buyer_org,
    due_date: rfx.due_date,
    closed: rfx.status === "awarded",
    groups,
    counts: { open: count("open"), answered: count("answered"), resolved: count("resolved") },
    award,
  };
}
