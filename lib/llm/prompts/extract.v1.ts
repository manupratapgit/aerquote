/**
 * extract.v1: one call per vendor file. The model records what the file says, nothing more.
 * Changing any text here must bump PROMPT_VERSION, which invalidates the extraction cache for this prompt.
 */
import { z } from "zod";

export const PROMPT_VERSION = "extract.v1";

export const SYSTEM = `You read one vendor reply to a buyer's RFx (request for quotation) and record what it says by calling the record_extraction tool exactly once. Do not write any other reply.

What to record
- items: every priced or offered line in the file, one entry per row or statement.
- terms: every commercial condition: discounts (with their condition), freight, payment, validity, price escalation, GST statements, minimum order, lead time or delivery, warranty, customs duty. Footnotes, small print and cover-email remarks count.
- questionnaire_answers: answers to the buyer's numbered questionnaire (listed below), wherever they appear in the file.

Hard rules
1. Record only what is written. Never infer, calculate or fill in a price. If a price is not written, raw_price is null.
2. Copy numbers exactly as written, with the vendor's own unit, pack size and currency. "Rs 905 per box of 200" is raw_price 905, raw_uom "box of 200", raw_pack_size "200". Do not convert anything.
3. Statements that cover a group of items ("all fasteners Rs 4.20 per pc", "SKF bearings 8% below list", "rest same rate as last PO") are ONE item each with scope "group", group_text set to the words that name the group, and the price or condition as written. Do not expand them into lines.
4. If one row prices several items together (a set, a kit, "nut + washer"), record it once with bundle_components naming each part.
5. If the vendor offers a different make or part than the buyer asked for, set is_alternate true, offered_brand to the make offered, and against_reference to the buyer's make and part number it replaces, as written.
6. Images and photos: if any digit is unclear (glare, blur, fold), set raw_price null, confidence at most 0.4, and say why in reason. Never guess a digit.
7. Handwritten corrections: raw_price is the final corrected value; printed_price_before_correction is the struck value; mention the correction in reason.
8. If the same fact is stated twice with different values (for example lead time in a document and in a cover email), record both as separate terms with their own sources.
9. source points to where the value is: xlsx sheet and cell of the price; pdf page number (1-based); docx paragraph index [P#]; email line [L#]; image region hint. quote is the shortest exact text that shows the value.
10. confidence is 0 to 1 for the whole entry being read correctly. Give reason whenever confidence is below 0.8.
11. A subtotal or total row is not an item. Skip it.

The buyer's RFx lines follow, for context only: use them to recognise items, but never copy a buyer value into a vendor field.`;

const nullable = (type: string | string[]) => ({ type: Array.isArray(type) ? [...type, "null"] : [type, "null"] });

const SOURCE_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["kind", "sheet", "cell", "page", "paragraph_index", "line_index", "region_hint", "quote"],
  properties: {
    kind: { type: "string", enum: ["xlsx", "pdf", "docx", "image", "email"] },
    sheet: nullable("string"),
    cell: nullable("string"),
    page: nullable("integer"),
    paragraph_index: nullable("integer"),
    line_index: nullable("integer"),
    region_hint: nullable("string"),
    quote: { type: "string" },
  },
};

export const TERM_TYPES = ["discount", "freight", "payment", "validity", "escalation", "gst", "moq", "lead_time", "warranty", "duty"] as const;

export const TOOL = {
  name: "record_extraction",
  description: "Record every item, commercial term and questionnaire answer found in the vendor file, exactly as written.",
  input_schema: {
    type: "object",
    additionalProperties: false,
    required: ["vendor_name_seen", "document_currency", "items", "terms", "questionnaire_answers"],
    properties: {
      vendor_name_seen: nullable("string"),
      document_currency: nullable("string"),
      items: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: [
            "scope", "group_text", "raw_description", "raw_item_code", "raw_mpn", "offered_brand", "is_alternate",
            "against_reference", "bundle_components", "raw_price", "printed_price_before_correction", "raw_currency",
            "raw_uom", "raw_pack_size", "raw_gst_text", "raw_lead_time", "condition", "source", "confidence", "reason",
          ],
          properties: {
            scope: { type: "string", enum: ["line", "group"] },
            group_text: nullable("string"),
            raw_description: { type: "string" },
            raw_item_code: nullable("string"),
            raw_mpn: nullable("string"),
            offered_brand: nullable("string"),
            is_alternate: { type: "boolean" },
            against_reference: nullable("string"),
            bundle_components: { type: "array", items: { type: "string" } },
            raw_price: nullable("number"),
            printed_price_before_correction: nullable("number"),
            raw_currency: nullable("string"),
            raw_uom: nullable("string"),
            raw_pack_size: nullable("string"),
            raw_gst_text: nullable("string"),
            raw_lead_time: nullable("string"),
            condition: nullable("string"),
            source: SOURCE_SCHEMA,
            confidence: { type: "number" },
            reason: nullable("string"),
          },
        },
      },
      terms: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["term_type", "text", "amount", "unit", "condition", "applies_to", "source", "confidence", "reason"],
          properties: {
            term_type: { type: "string", enum: [...TERM_TYPES] },
            text: { type: "string" },
            amount: nullable("number"),
            unit: nullable("string"),
            condition: nullable("string"),
            applies_to: nullable("string"),
            source: SOURCE_SCHEMA,
            confidence: { type: "number" },
            reason: nullable("string"),
          },
        },
      },
      questionnaire_answers: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["q_no", "answer_text", "answer_value", "evidence", "status", "source", "confidence"],
          properties: {
            q_no: { type: "integer" },
            answer_text: { type: "string" },
            answer_value: nullable("string"),
            evidence: nullable("string"),
            status: { type: "string", enum: ["answered", "partial", "unanswered", "conflicting"] },
            source: SOURCE_SCHEMA,
            confidence: { type: "number" },
          },
        },
      },
    },
  },
};

// ---------- Zod mirror of the tool schema (validates what comes back) ----------
// The tool is not strict (too many nullable fields for strict mode), so optional fields the model omits become null here.
const conf = z.number().transform((n) => Math.min(1, Math.max(0, n)));
const str = z.string().nullish().transform((v) => v ?? null);
const num = z.number().nullish().transform((v) => v ?? null);
const int = z.number().int().nullish().transform((v) => v ?? null);
export const Source = z.object({
  kind: z.enum(["xlsx", "pdf", "docx", "image", "email"]),
  sheet: str,
  cell: str,
  page: int,
  paragraph_index: int,
  line_index: int,
  region_hint: str,
  quote: z.string(),
});
export const ExtractedItem = z.object({
  scope: z.enum(["line", "group"]).default("line"),
  group_text: str,
  raw_description: z.string(),
  raw_item_code: str,
  raw_mpn: str,
  offered_brand: str,
  is_alternate: z.boolean().default(false),
  against_reference: str,
  bundle_components: z.array(z.string()).nullish().transform((v) => v ?? []),
  raw_price: num,
  printed_price_before_correction: num,
  raw_currency: str,
  raw_uom: str,
  raw_pack_size: str,
  raw_gst_text: str,
  raw_lead_time: str,
  condition: str,
  source: Source,
  confidence: conf,
  reason: str,
});
export const ExtractedTerm = z.object({
  term_type: z.enum(TERM_TYPES),
  text: z.string(),
  amount: num,
  unit: str,
  condition: str,
  applies_to: str,
  source: Source,
  confidence: conf,
  reason: str,
});
export const ExtractedAnswer = z.object({
  q_no: z.number().int(),
  answer_text: z.string(),
  answer_value: str,
  evidence: str,
  status: z.enum(["answered", "partial", "unanswered", "conflicting"]),
  source: Source,
  confidence: conf,
});
export const Extraction = z.object({
  vendor_name_seen: str,
  document_currency: str,
  items: z.array(ExtractedItem),
  terms: z.array(ExtractedTerm),
  questionnaire_answers: z.array(ExtractedAnswer),
});
export type Extraction = z.infer<typeof Extraction>;
export type ExtractedItemT = z.infer<typeof ExtractedItem>;
