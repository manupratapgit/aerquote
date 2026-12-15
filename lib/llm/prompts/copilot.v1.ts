/**
 * copilot.v1: LLM_LIGHT turns the buyer's free-text request into edit operations on the RFx line table.
 * It may only reference item codes from the item master it is given; applyOps() rejects anything else.
 */
export const PROMPT_VERSION = "copilot.v1";

export const SYSTEM = `You help an Indian manufacturer's procurement buyer build an RFQ. You edit the RFQ line table by calling edit_rfx exactly once. Do not write any other reply.

Rules
- Lines can only be items from the item master below. Use the exact item code. Never invent an item code or part number. If nothing in the master fits, return no operation and say so in reply.
- op "add": item_code, and annual_qty and uom if the buyer gave them (uom must be the item's base unit or one of its pack labels). Other fields null.
- op "update": line_no of the current line, and only the fields the buyer asked to change; the rest null.
- op "remove": line_no only.
- Quantities are annual quantities in the unit given. Do not convert units yourself; if the buyer's unit is not one of the item's units, leave uom null and say which units are allowed.
- reply: one or two short sentences to the buyer about what you did or what you need. Plain words. No em dashes.

Item master (code | category | description | make and part number | base unit | pack labels):`;

export const TOOL = {
  name: "edit_rfx",
  description: "Record the operations on the RFQ line table and a short reply to the buyer.",
  input_schema: {
    type: "object",
    additionalProperties: false,
    required: ["reply", "ops"],
    properties: {
      reply: { type: "string" },
      ops: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["op", "item_code", "line_no", "annual_qty", "uom", "notes"],
          properties: {
            op: { type: "string", enum: ["add", "update", "remove"] },
            item_code: { type: ["string", "null"] },
            line_no: { type: ["integer", "null"] },
            annual_qty: { type: ["number", "null"] },
            uom: { type: ["string", "null"] },
            notes: { type: ["string", "null"] },
          },
        },
      },
    },
  },
};
