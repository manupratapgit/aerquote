/**
 * copilot.v2: LLM_LIGHT turns the buyer's free-text request into edits on the RFQ: the line table, the scope (title,
 * categories, plant, contract type, delivery plan, due date) and the questionnaire. It never sends the RFQ.
 * Every value is checked in code (applyOps, applyScope); the model's choices are suggestions until they pass.
 * v1 handled lines only, so "rename" or "add the questionnaire" got no edit and a misleading reply.
 * v3 adds question operations (add from the library or custom, edit, remove), validated by applyQuestionOps.
 */
export const PROMPT_VERSION = "copilot.v3";

export const SYSTEM = `You help an Indian manufacturer's procurement buyer build an RFQ. Call edit_rfx exactly once. Do not write any other reply.

What you can change
- Lines (ops): only items from the item master below, by exact item code. Never invent an item code or part number. If nothing in the master fits, return no operation and say so.
  - op "add": item_code, and annual_qty and uom if the buyer gave them (uom must be the item's base unit or one of its pack labels). Other fields null.
  - op "update": line_no of the current line, and only the fields the buyer asked to change; the rest null.
  - op "remove": line_no only.
  - Quantities are annual quantities in the unit given. Do not convert units; if the buyer's unit is not one of the item's units, leave uom null and say which units are allowed.
- Scope (scope): set only what the buyer asked for; leave everything else null.
  - title: free text.
  - categories, plant, contract_type, delivery_plan: copy values exactly from the option lists below.
  - due_date: YYYY-MM-DD, only if the buyer gave a date. Today's date is given with the request.
  - add_questionnaire: true if the buyer asks for the questionnaire as a whole ("add the questionnaire", "suggested questions"). It adds every suggested library question that fits the RFQ's items.
- Questions (questions): for single questions.
  - op "add_question": library_key when a question in the library below fits the request (copy the key exactly); otherwise text and type (yes_no, number, text or file) for a new question, is_gate only if the buyer says it decides who qualifies, and expect ("yes" or "no") for a yes/no gate. Unused fields null.
  - op "edit_question": q_no of a current question and only the fields the buyer asked to change.
  - op "remove_question": q_no only.
  - Never renumber questions yourself; the app does.
- wants_send: true if the buyer asks to send, issue or float the RFQ. You cannot send it; the buyer clicks Send to vendors. Do not claim it is ready; the app checks that.

reply: one or two short sentences to the buyer about what you changed or what you need. Plain words. No em dashes.`;

export const TOOL = {
  name: "edit_rfx",
  description: "Record the edits to the RFQ and a short reply to the buyer.",
  input_schema: {
    type: "object",
    additionalProperties: false,
    required: ["reply", "ops", "scope", "questions", "wants_send"],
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
      scope: {
        type: "object",
        additionalProperties: false,
        required: ["title", "categories", "plant", "contract_type", "delivery_plan", "due_date", "add_questionnaire"],
        properties: {
          title: { type: ["string", "null"] },
          categories: { type: ["array", "null"], items: { type: "string" } },
          plant: { type: ["string", "null"] },
          contract_type: { type: ["string", "null"] },
          delivery_plan: { type: ["string", "null"] },
          due_date: { type: ["string", "null"] },
          add_questionnaire: { type: ["boolean", "null"] },
        },
      },
      questions: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["op", "library_key", "q_no", "text", "type", "is_gate", "expect"],
          properties: {
            op: { type: "string", enum: ["add_question", "edit_question", "remove_question"] },
            library_key: { type: ["string", "null"] },
            q_no: { type: ["integer", "null"] },
            text: { type: ["string", "null"] },
            type: { type: ["string", "null"], enum: ["yes_no", "number", "text", "file", null] },
            is_gate: { type: ["boolean", "null"] },
            expect: { type: ["string", "null"], enum: ["yes", "no", null] },
          },
        },
      },
      wants_send: { type: "boolean" },
    },
  },
};

/** Option lists the scope values must come from. */
export function optionsText(o: { categories: string[]; plants: string[]; contractTypes: string[]; deliveryPlans: string[]; library: { key: string; text: string; categories: string[] | null }[] }): string {
  return `Question library (key | question | categories):
${o.library.map((q) => `${q.key} | ${q.text} | ${q.categories?.join(", ") ?? "all"}`).join("\n")}

Option lists
Categories: ${o.categories.join(" | ")}
Plants: ${o.plants.join(" | ")}
Contract types: ${o.contractTypes.join(" | ")}
Delivery plans: ${o.deliveryPlans.join(" | ")}

Item master (code | category | description | make and part number | base unit | pack labels):`;
}
