"use server";

import { z } from "zod";
import { db } from "@/lib/server/db";
import { callTool, modelFor } from "@/lib/llm/client";
import { getCached, putCached, sha256 } from "@/lib/llm/cache";
import * as CP from "@/lib/llm/prompts/copilot.v3";
import { searchDirectory, type DirectoryQuery } from "@/lib/server/vendor-directory";
import { friendlyError } from "@/lib/llm/errors";
import { loadStudioData, masterText } from "@/lib/studio/load";
import { asObjects, readTable, upsertItems, validateItems } from "@/lib/items/import";
import { applyOps, applyQuestionOps, applyScope, linesFromTable, type QuestionOp, blockers, CONTRACT_TYPES, DELIVERY_PLANS, missingFields, PLANTS, type MasterItem, type Op, type StudioState } from "@/lib/studio/studio";

const OpZ = z.object({
  op: z.enum(["add", "update", "remove"]),
  item_code: z.string().nullable(),
  line_no: z.number().int().nullable(),
  annual_qty: z.number().nullable(),
  uom: z.string().nullable(),
  notes: z.string().nullable(),
});
const ScopeZ = z.object({
  title: z.string().nullable(),
  categories: z.array(z.string()).nullable(),
  plant: z.string().nullable(),
  contract_type: z.string().nullable(),
  delivery_plan: z.string().nullable(),
  due_date: z.string().nullable(),
  add_questionnaire: z.boolean().nullable(),
});
const QOpZ = z.object({
  op: z.enum(["add_question", "edit_question", "remove_question"]),
  library_key: z.string().nullable(),
  q_no: z.number().int().nullable(),
  text: z.string().nullable(),
  type: z.enum(["yes_no", "number", "text", "file"]).nullable(),
  is_gate: z.boolean().nullable(),
  expect: z.enum(["yes", "no"]).nullable(),
});
const ReplyZ = z.object({ reply: z.string(), ops: z.array(OpZ).max(40), scope: ScopeZ, questions: z.array(QOpZ).max(30), wants_send: z.boolean() });

type CopilotResult = { ok: true; state: StudioState; reply: string; applied: string[]; rejected: string[]; cached: boolean; blockers: string[] | null } | { ok: false; error: string };

/**
 * Free-text edits to the lines, scope and questionnaire: one LLM_LIGHT call (cached by RFQ state + message), then every
 * value is validated in code. When the buyer asks to send, the answer comes from blockers(), not from the model.
 */
export async function copilotEdit(state: StudioState, message: string): Promise<CopilotResult> {
  if (!message.trim()) return { ok: false, error: "Type what to change." };
  const { master, library } = await loadStudioData(db());
  const categories = [...new Set(master.map((m) => m.category))];
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  const scopeNow = `Title: ${state.title} | Categories: ${state.categories.join(", ") || "not set"} | Plant: ${state.plant ?? "not set"} | Contract type: ${state.contract_type ?? "not set"} | Delivery plan: ${state.delivery_plan ?? "not set"} | Quote due: ${state.due_date ?? "not set"} | Questionnaire: ${state.questionnaire.length ? `${state.questionnaire.length} questions` : "none"}`;
  const questionsNow = state.questionnaire.map((q) => `Q${q.q_no} | ${q.type}${q.is_gate ? " | gate" : ""} | ${q.text}`).join("\n") || "(no questions)";
  const current = state.lines.map((l, i) => `${i + 1} | ${l.item_code} | qty ${l.annual_qty ?? "missing"} | ${l.uom ?? "unit missing"}${l.notes ? ` | note: ${l.notes}` : ""}`).join("\n") || "(no lines yet)";
  const user = `Today: ${today}\nCurrent scope: ${scopeNow}\nCurrent RFQ lines (line | item code | annual qty | unit):\n${current}\nCurrent questions (q | type | text):\n${questionsNow}\n\nBuyer: ${message.trim()}`;
  const model = modelFor("light");
  const key = sha256(user);
  let out: z.infer<typeof ReplyZ> | null = null, cached = false;
  const hit = await getCached(db(), key, CP.PROMPT_VERSION, model);
  const parsedHit = hit ? ReplyZ.safeParse(hit) : null;
  if (parsedHit?.success) {
    out = parsedHit.data;
    cached = true;
  } else {
    try {
      const res = await callTool({ db: db(), route: "copilot", role: "light", system: [CP.SYSTEM, CP.optionsText({ categories, plants: PLANTS, contractTypes: CONTRACT_TYPES, deliveryPlans: DELIVERY_PLANS, library }) + "\n" + masterText(master)], tool: CP.TOOL, user: [{ type: "text", text: user }], maxTokens: 1000, effort: "low" });
      if (!res.ok) return { ok: false, error: `The co-pilot could not answer: ${res.error} Edit the table directly instead.` };
      const p = ReplyZ.safeParse(res.input);
      if (!p.success) return { ok: false, error: "The co-pilot's answer did not validate. Edit the table directly instead." };
      out = p.data;
      await putCached(db(), key, CP.PROMPT_VERSION, model, out);
    } catch (e) {
      return { ok: false, error: `${friendlyError(e).message} You can still add and edit lines in the table on the right.` };
    }
  }
  const ops: Op[] = [];
  const rejected: string[] = [];
  for (const o of out.ops) {
    if (o.op === "add" && o.item_code) ops.push({ op: "add", item_code: o.item_code, annual_qty: o.annual_qty, uom: o.uom, notes: o.notes });
    else if (o.op === "update" && o.line_no != null) ops.push({ op: "update", line_no: o.line_no, annual_qty: o.annual_qty, uom: o.uom, notes: o.notes });
    else if (o.op === "remove" && o.line_no != null) ops.push({ op: "remove", line_no: o.line_no });
    else rejected.push(`Skipped an incomplete "${o.op}" operation.`);
  }
  const r = applyOps(state, ops, master);
  const sc = applyScope(r.state, out.scope, { categories, library, master, today });
  const qops: QuestionOp[] = out.questions.flatMap((o): QuestionOp[] => {
    if (o.op === "add_question") return [{ op: "add_question", library_key: o.library_key, text: o.text, type: o.type, is_gate: o.is_gate, expect: o.expect }];
    if (o.q_no == null) { rejected.push(`Skipped an incomplete "${o.op}" operation.`); return []; }
    return o.op === "edit_question" ? [{ op: "edit_question", q_no: o.q_no, text: o.text, type: o.type, is_gate: o.is_gate, expect: o.expect }] : [{ op: "remove_question", q_no: o.q_no }];
  });
  const qr = applyQuestionOps(sc.state, qops, library);
  const changed = r.applied.length + sc.applied.length + qr.applied.length + r.rejected.length + sc.rejected.length + qr.rejected.length + rejected.length > 0;
  return {
    // a bare "send" gets only the app's own readiness check; the model cannot know what the server will accept
    ok: true, state: qr.state, reply: out.wants_send && !changed ? "" : out.reply, cached,
    applied: [...r.applied, ...sc.applied, ...qr.applied], rejected: [...rejected, ...r.rejected, ...sc.rejected, ...qr.rejected],
    blockers: out.wants_send ? blockers(qr.state) : null,
  };
}

export type AttachResult =
  | { ok: true; state: StudioState; master: MasterItem[]; created: string[]; applied: string[]; rejected: string[] }
  | { ok: false; error: string };

/**
 * A line list attached in the co-pilot chat (Excel or CSV): rows with an item code and a quantity become RFQ lines.
 * Rows for codes not in the item master, that carry the item master columns, are added to it first. No model call.
 */
export async function attachLines(state: StudioState, form: FormData): Promise<AttachResult> {
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) return { ok: false, error: "Choose a file first." };
  if (!/\.(xlsx|xls|csv)$/i.test(file.name)) return { ok: false, error: "Attach an Excel or CSV line list (item code and quantity per row). For a PDF or Word file, paste the lines into the chat as text instead." };
  if (file.size > 1_000_000) return { ok: false, error: "The file is over 1 MB." };
  const { objs } = asObjects(await readTable(file));
  if (!objs.length) return { ok: false, error: "The file has no rows under the header." };

  let { master } = await loadStudioData(db());
  const known = new Set(master.map((m) => m.code.toUpperCase()));
  const parsed = linesFromTable(objs);
  if (!parsed.ok) return { ok: false, error: parsed.error };
  // codes the master does not have yet, from rows that describe the item fully
  const fresh = validateItems(objs.filter((o) => o.buyer_item_code && !known.has(o.buyer_item_code.toUpperCase()))).good;
  const dbErr = await upsertItems(db(), fresh);
  if (dbErr) return { ok: false, error: `Could not add the new items: ${dbErr}` };
  if (fresh.length) master = (await loadStudioData(db())).master;

  const r = applyOps(state, parsed.ops, master);
  const added = r.state.lines.slice(state.lines.length).map((l) => master.find((m) => m.code === l.item_code)?.category).filter((c): c is string => !!c);
  const categories = [...new Set([...r.state.categories, ...added])];
  const intake_done = added.length ? [...new Set([...r.state.intake_done, "category", "lines"])] : r.state.intake_done;
  return {
    ok: true, master, created: fresh.map((f) => f.buyer_item_code),
    state: { ...r.state, categories, intake_done },
    applied: r.applied, rejected: [...parsed.skipped, ...r.rejected],
  };
}

/** Buyer edits from the table go through the same validation. */
export async function tableEdit(state: StudioState, ops: Op[]) {
  const { master } = await loadStudioData(db());
  return applyOps(state, ops, master);
}

/** Creates the RFx, its lines and questionnaire, sets status Sent, and logs one invite per vendor with its AerSell link. Nothing is emailed. */
export async function sendToVendors(state: StudioState, vendorIds: string[]): Promise<{ ok: true; code: string; title: string; invites: { vendor: string; link: string }[] } | { ok: false; error: string }> {
  if (!state.lines.length) return { ok: false, error: "Add at least one line." };
  const miss = missingFields(state);
  if (miss.length) return { ok: false, error: `Fill in ${miss.map((m) => `line ${m.line_no} ${m.fields.join(" and ")}`).join("; ")} first.` };
  const block = blockers(state);
  if (block.length) return { ok: false, error: block.join(" ") };
  const all = (await db().from("vendors").select("id, short_code, name, contact_email, sell_token, active, blacklisted, status_note").order("short_code")).data ?? [];
  const vendors = all.filter((v) => vendorIds.includes(v.id));
  if (!vendors.length) return { ok: false, error: "Pick at least one vendor to send the RFQ to." };
  const barred = vendors.filter((v) => v.blacklisted || !v.active);
  if (barred.length) return { ok: false, error: `${barred.map((v) => `${v.short_code} ${v.name}: ${v.status_note ?? (v.blacklisted ? "blacklisted" : "inactive")}`).join("; ")}. Remove ${barred.length === 1 ? "it" : "them"} to send.` };
  // what the directory suggested for these lines, recorded next to what the buyer chose
  const dir = await searchDirectory({ lineCodes: state.lines.map((x) => x.item_code), suggestedOnly: true });
  const { master } = await loadStudioData(db());
  const idOf = new Map(master.map((i) => [i.code, i.id]));
  const codes = ((await db().from("rfx").select("code").like("code", "RFQ-MRO-26-%")).data ?? []).map((r) => Number(r.code.split("-").pop()));
  const code = `RFQ-MRO-26-${String(Math.max(142, ...codes) + 1).padStart(4, "0")}`;
  const due = state.due_date!; // blockers() above requires it; no default
  const terms = { ...state.terms, contract_type: state.contract_type, delivery_plan: state.delivery_plan, issued_on: new Date().toISOString().slice(0, 10), invited_vendor_ids: vendors.map((v) => v.id) };
  const ins = await db()
    .from("rfx")
    .insert({ code, title: state.title, category: state.categories.join(", ") || null, buyer_org: "Narmada Auto Components Pvt Ltd", plant: state.plant, status: "sent", terms, due_date: due })
    .select("id")
    .single();
  if (ins.error) return { ok: false, error: ins.error.message };
  const rfxId = ins.data.id;
  const l = await db().from("rfx_lines").insert(state.lines.map((x, i) => ({ rfx_id: rfxId, line_no: i + 1, item_id: idOf.get(x.item_code), uom_requested: x.uom, annual_qty: x.annual_qty, notes: x.notes })));
  if (l.error) return { ok: false, error: l.error.message };
  if (state.questionnaire.length) {
    // only the stored columns; the library key and origin are Studio-only
    const q = await db().from("questionnaire_questions").insert(state.questionnaire.map((x) => ({ rfx_id: rfxId, q_no: x.q_no, text: x.text, type: x.type, is_gate: x.is_gate, gate_rule: x.gate_rule, applies_to_category: x.applies_to_category })));
    if (q.error) return { ok: false, error: q.error.message };
  }
  const invites = vendors.map((v) => ({ vendor: `${v.short_code} ${v.name}`, link: `/sell/${v.sell_token}?rfq=${code}` }));
  await db().from("outbox").insert(vendors.map((v, i) => ({
    rfx_id: rfxId, vendor_id: v.id, kind: "rfx_invite", to_email: v.contact_email,
    subject: `${code}: request for quotation, ${state.title}`,
    body: `Dear ${v.name} team,\n\nPlease quote for ${code} (${state.title}), ${state.lines.length} lines, by ${due}. Reply in your own format: a sheet, a PDF or an email is fine. Your link: ${invites[i].link}\n\nRegards,\nAnanya Rao\nCategory Buyer`,
  })));
  await db().from("audit_log").insert([
    { actor: "system", action: "vendors_suggested", entity: "rfx", entity_id: rfxId, after: { suggested: dir.top.map((v) => ({ vendor: v.short_code, score: v.suggestion.score, reasons: v.suggestion.reasons })) } },
    {
      actor: "buyer", action: "vendors_selected", entity: "rfx", entity_id: rfxId,
      after: { selected: vendors.map((v) => v.short_code), from_suggestions: vendors.filter((v) => dir.top.some((t) => t.id === v.id)).map((v) => v.short_code), not_suggested: vendors.filter((v) => !dir.top.some((t) => t.id === v.id)).map((v) => v.short_code) },
    },
    { actor: "buyer", action: "rfx_sent", entity: "rfx", entity_id: rfxId, after: { code, title: state.title, lines: state.lines.length, questions: state.questionnaire.length, vendors: vendors.map((v) => v.short_code) } },
  ]);
  return { ok: true, code, title: state.title, invites };
}

/** Vendor search for the Send step: scored and filtered on the server, one page at a time. */
export async function searchVendors(query: DirectoryQuery) {
  try {
    return { ok: true as const, ...(await searchDirectory(query)) };
  } catch (e) {
    return { ok: false as const, error: e instanceof Error ? e.message : String(e) };
  }
}
