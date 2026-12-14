/**
 * map.v1: one batched call per vendor for the entries deterministic matching could not place:
 * group statements ("all fasteners"), bundles (one row, several parts) and unmatched descriptions.
 */
import { z } from "zod";

export const PROMPT_VERSION = "map.v1";

export const SYSTEM = `You map a vendor's quote entries to a buyer's RFx lines by calling record_mapping exactly once. Do not write any other reply.

Rules
- For each entry return the RFx line numbers it covers. A single item usually covers one line. A group statement covers every line its words name ("all fasteners" = every fastener line; "SKF bearings" = bearing lines whose make is SKF). A bundle covers one line per part.
- "Rest", "all other items", "remaining items" means every line NOT in the list of lines the vendor has already priced, which you are given.
- If nothing fits, return an empty list. Never force a match.
- confidence is 0 to 1 that the line numbers are exactly right. Use below 0.85 when the vendor's words are vague or the make or size differs; explain in reason.

The RFx lines follow.`;

export const TOOL = {
  name: "record_mapping",
  description: "Record which RFx line numbers each vendor entry covers.",
  input_schema: {
    type: "object",
    additionalProperties: false,
    required: ["mappings"],
    properties: {
      mappings: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["ref", "line_nos", "confidence", "reason"],
          properties: {
            ref: { type: "integer" },
            line_nos: { type: "array", items: { type: "integer" } },
            confidence: { type: "number" },
            reason: { type: ["string", "null"] },
          },
        },
      },
    },
  },
};

export const Mapping = z.object({
  mappings: z.array(
    z.object({
      ref: z.number().int(),
      line_nos: z.array(z.number().int()),
      confidence: z.number().transform((n) => Math.min(1, Math.max(0, n))),
      reason: z.string().nullable(),
    }),
  ),
});
export type Mapping = z.infer<typeof Mapping>;
