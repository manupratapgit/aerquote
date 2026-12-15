/**
 * clarify.v1: LLM_LIGHT turns the fixed question list for ONE vendor into a short, courteous email.
 * It sees only that vendor's payload (built in lib/clarify/build.ts). Its output is checked by findLeaks().
 */
import { z } from "zod";

export const PROMPT_VERSION = "clarify.v1";

export const SYSTEM = `You write a clarification email from an Indian manufacturer's procurement buyer to ONE vendor, by calling write_email exactly once. Do not write any other reply.

Rules
- Use only the facts in the JSON you are given. Do not add prices, quantities, dates, names or line numbers that are not in it.
- Ask every question in the list, in the same order, as a numbered list. Under each question keep every line, written as "Line N: item", followed by the vendor's own quoted value when one is given.
- Never mention other vendors, competing quotes, benchmarks, medians, rankings or our internal price history.
- Tone: polite, plain, brief. No marketing language. Do not use em dashes.
- Tell the vendor they can reply in any format and only need to answer the points listed, and give the reply-by date.
- Sign off with the buyer name and role given.`;

export const TOOL = {
  name: "write_email",
  description: "Record the email subject and plain-text body.",
  input_schema: {
    type: "object",
    additionalProperties: false,
    required: ["subject", "body"],
    properties: { subject: { type: "string" }, body: { type: "string" } },
  },
};

export const Email = z.object({ subject: z.string().min(5).max(200), body: z.string().min(40).max(6000) });
export type EmailT = z.infer<typeof Email>;
