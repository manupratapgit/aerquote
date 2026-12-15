/**
 * Loads one vendor's AerSell page. Every query is filtered to this vendor (or is the RFQ itself) and selects only
 * columns safe to show that vendor: no buyer-internal exception messages (they can name other vendors and prices),
 * no conversion details, no award snapshot (it holds every vendor). This matters beyond the page itself: in
 * development React sends the result of every query a server component awaits to the browser for debugging.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { ClarifyLine, OwnQuote } from "@/lib/clarify/build";
import { hasThreshold } from "@/lib/clarify/build";
import { isInvited } from "@/lib/server/invited";
import { buildSellerView, questionnaireKeys, type AwardRow, type SellerException, type SellerView } from "./view";
import { formProgress, formState, sellerQuestions, type SellerContext, type SellQuestion, type StoredAnswer, type StoredQuestion } from "./questionnaire";
import { vendorScope, type LibraryRef, type ProfileRow } from "./profile";
import { todayIST } from "@/lib/studio/studio";
import { readLetterData } from "@/lib/award/issue-letters";
import { vendorLetter } from "@/lib/award/vendor-letter";
import type { LetterData } from "@/lib/award/letters";

/** This vendor's own sent letter: its data comes from the vendor's JSON copy, never from the award snapshot. */
export interface SellerLetter {
  kind: "award" | "regret";
  data: LetterData | null;
  viewed_at: string | null;
  acknowledged_at: string | null;
  acknowledged_by_name: string | null;
}

export interface SellerPage {
  view: SellerView;
  lines: { line_no: number; description: string; make: string; uom: string; annual_qty: number }[];
  token: string;
  questionnaire: { questions: SellQuestion[]; editable: boolean; note: string; submitted_at: string | null; draft_at: string | null };
  letter: SellerLetter | null;
}

/**
 * The questionnaire as this vendor may see it: question text and type, never the gate rule or result (they are read
 * here only to decide which questions apply, and only the "only if alternates" part). Only questions that apply to what this vendor
 * quoted are shown; company questions are filled from this vendor's own profile while it is valid.
 */
export async function loadSellerQuestionnaire(db: SupabaseClient, rfx: { id: string; due_date: string | null; status: string }, vendorId: string, files: { id: string; received_at: string; channel: string }[]) {
  // of the gate rule only "only if alternates are offered" is read: never the expected answer
  const qRows = ((await db.from("questionnaire_questions").select("id, q_no, text, type, is_gate, applies_to_category, only_if:gate_rule->>only_if").eq("rfx_id", rfx.id).order("q_no")).data ?? []) as (StoredQuestion & { only_if: string | null })[];
  const qs: StoredQuestion[] = qRows.map(({ only_if, ...q }) => ({ ...q, gate_rule: only_if ? { only_if } : null }));
  const [ansR, askR, libR, profR, linesR] = await Promise.all([
    qs.length ? db.from("questionnaire_answers").select("question_id, answer_text, answer_value, evidence_file, status, source").eq("vendor_id", vendorId).in("question_id", qs.map((q) => q.id)) : Promise.resolve({ data: [] }),
    db.from("exceptions").select("id", { count: "exact", head: true }).eq("rfx_id", rfx.id).eq("vendor_id", vendorId).eq("type", "questionnaire_unanswered").in("status", ["open", "sent_to_vendor"]),
    db.from("question_library").select("id, key, text, scope").then((r) => (r.error ? db.from("question_library").select("id, key, text") : r)),
    db.from("vendor_profile_answers").select("vendor_id, library_question_id, answer_value, answer_text, evidence_path, valid_until, source").eq("vendor_id", vendorId),
    db.from("rfx_lines").select("id, items(category, manufacturer)").eq("rfx_id", rfx.id),
  ]);
  if (profR.error) console.warn(`AerSell profile answers: ${profR.error.message} (apply migration 20261222000000_vendor_profiles)`);
  type LR = { id: string; items: { category: string; manufacturer: string | null } };
  const lines = ((linesR.data ?? []) as unknown as LR[]).map((l) => ({ id: l.id, category: l.items.category, manufacturer: l.items.manufacturer }));
  const nq = lines.length
    ? ((await db.from("normalized_quotes").select("rfx_line_id, status, is_alternate, offered_brand:conversion->>offered_brand").eq("vendor_id", vendorId).in("rfx_line_id", lines.map((l) => l.id))).data ?? [])
    : [];
  const library: LibraryRef[] = ((libR.data ?? []) as { id: string; key: string; text: string; scope?: string }[]).map((l) => ({ id: l.id, key: l.key, text: l.text, scope: l.scope === "company" ? "company" : "rfq" }));
  const today = todayIST();
  const ctx: SellerContext = {
    vendorId,
    today,
    scope: vendorScope(lines, nq as { rfx_line_id: string; status: string; is_alternate: boolean; offered_brand: string | null }[]),
    library,
    profile: (profR.error ? [] : (profR.data ?? [])) as ProfileRow[],
  };
  const answers = (ansR.data ?? []) as StoredAnswer[];
  const fileMap = new Map(files.map((f) => [f.id, { received_at: f.received_at, channel: f.channel }]));
  const state = formState({ today, due_date: rfx.due_date, status: rfx.status, askedQuestionnaire: (askR.count ?? 0) > 0 });
  return { qs, answers, ctx, questions: sellerQuestions(qs, answers, fileMap, ctx), ...state, ...formProgress(answers) };
}

export async function loadSellerPage(db: SupabaseClient, token: string, rfqCode: string): Promise<SellerPage | null> {
  const vendor = (await db.from("vendors").select("id, name, short_code").eq("sell_token", token).maybeSingle()).data;
  if (!vendor) return null;
  const rfx = (await db.from("rfx").select("id, code, title, buyer_org, due_date, status").eq("code", rfqCode).maybeSingle()).data;
  if (!rfx) return null;
  if (!(await isInvited(rfx.id, vendor.id))) return null; // not sent to this vendor: the page does not exist for them

  const [linesR, exR, nqR, filesR, awardR] = await Promise.all([
    db.from("rfx_lines").select("id, line_no, uom_requested, annual_qty, items(buyer_item_code, description, manufacturer, mpn)").eq("rfx_id", rfx.id).order("line_no"),
    db.from("exceptions").select("id, vendor_id, rfx_line_id, type, status, created_at, resolution").eq("rfx_id", rfx.id).eq("vendor_id", vendor.id).in("status", ["open", "sent_to_vendor", "resolved"]),
    db.from("normalized_quotes").select("rfx_line_id, is_alternate, inputs:conversion->inputs, offered_brand:conversion->>offered_brand").eq("vendor_id", vendor.id),
    db.from("vendor_files").select("id, received_at, reply_to_draft, channel").eq("rfx_id", rfx.id).eq("vendor_id", vendor.id),
    db.from("award_outcomes").select("lines, value").eq("rfx_id", rfx.id).eq("status", "approved").eq("vendor", vendor.short_code).order("approved_at", { ascending: false }).limit(1).maybeSingle(),
  ]);
  // questionnaire numbers per reason ("Q3, Q5") are the only part of an exception message the vendor sees; those messages carry nothing else
  const qMsgs = (await db.from("exceptions").select("id, message").eq("rfx_id", rfx.id).eq("vendor_id", vendor.id).eq("type", "questionnaire_unanswered")).data ?? [];
  const qMsg = new Map(qMsgs.map((m) => [m.id, questionnaireKeys(m.message as string)]));
  // for a discount only whether a minimum order was stated, never the message
  const dMsgs = (await db.from("exceptions").select("id, message").eq("rfx_id", rfx.id).eq("vendor_id", vendor.id).eq("type", "conditional_discount")).data ?? [];
  for (const m of dMsgs) qMsg.set(m.id, hasThreshold(m.message as string) ? "threshold" : "");

  type L = { id: string; line_no: number; uom_requested: string; annual_qty: number; items: { buyer_item_code: string; description: string; manufacturer: string | null; mpn: string | null } };
  const rows = (linesR.data ?? []) as unknown as L[];
  const lines: ClarifyLine[] = rows.map((l) => ({ id: l.id, line_no: l.line_no, code: l.items.buyer_item_code, description: l.items.description, manufacturer: l.items.manufacturer, mpn: l.items.mpn, uom_requested: l.uom_requested }));
  const lineIds = new Set(lines.map((l) => l.id));

  // this vendor's own quoted values, as they wrote them
  type NQ = { rfx_line_id: string; is_alternate: boolean; inputs: { raw_price?: number | null; raw_currency?: string | null; raw_uom?: string | null } | null; offered_brand: string | null };
  const own = new Map<string, OwnQuote>();
  for (const q of ((nqR.data ?? []) as NQ[]).filter((q) => lineIds.has(q.rfx_line_id)).sort((a, b) => Number(a.is_alternate) - Number(b.is_alternate))) {
    const prev = own.get(q.rfx_line_id);
    const cur: OwnQuote = { rfx_line_id: q.rfx_line_id, raw_price: q.inputs?.raw_price ?? null, raw_currency: q.inputs?.raw_currency ?? null, raw_uom: q.inputs?.raw_uom ?? null, offered_brand: q.offered_brand ?? null };
    own.set(q.rfx_line_id, prev ? { ...prev, raw_price: prev.raw_price ?? cur.raw_price, offered_brand: cur.offered_brand ?? prev.offered_brand } : cur);
  }

  // what this vendor's replies contained
  const replies = (filesR.data ?? []).filter((f) => f.reply_to_draft || f.channel === "aersell");
  const replyIds = replies.map((f) => f.id);
  let termTypes: string[] = [];
  let replyLines: string[] = [];
  let answered: number[] = [];
  if (replyIds.length) {
    const [t, it, ans] = await Promise.all([
      db.from("vendor_terms").select("term_type").in("vendor_file_id", replyIds),
      db.from("extracted_items").select("line_mappings(rfx_line_id, status)").in("vendor_file_id", replyIds),
      db.from("questionnaire_answers").select("questionnaire_questions(q_no)").eq("vendor_id", vendor.id).neq("status", "unanswered").in("source->>vendor_file_id", replyIds),
    ]);
    termTypes = [...new Set((t.data ?? []).map((x) => x.term_type as string))];
    replyLines = [...new Set(((it.data ?? []) as { line_mappings: { rfx_line_id: string; status: string }[] }[]).flatMap((x) => x.line_mappings.filter((m) => m.status !== "rejected").map((m) => m.rfx_line_id)))];
    answered = ((ans.data ?? []) as unknown as { questionnaire_questions: { q_no: number } }[]).map((a) => a.questionnaire_questions.q_no);
  }
  const at = replies.map((f) => f.received_at as string).sort().at(-1) ?? null;

  // An awarded RFQ with no row for this vendor means "not awarded this time".
  if (awardR.error) console.warn(`AerSell award lookup: ${awardR.error.message} (apply migration 20261218000000_award_outcomes)`);
  const awardRows: AwardRow[] | null = awardR.data
    ? [{ vendor: vendor.short_code, lines: Number(awardR.data.lines), value: Number(awardR.data.value) }]
    : rfx.status === "awarded" && !awardR.error
      ? []
      : null;

  const view = buildSellerView({
    vendor,
    rfx,
    lines,
    exceptions: ((exR.data ?? []) as Omit<SellerException, "message">[]).map((e) => ({ ...e, message: qMsg.get(e.id) ?? "" })),
    own: [...own.values()],
    coverage: { termTypes, lineIds: replyLines, answeredQuestions: answered, at },
    awardRows,
  });
  const qn = await loadSellerQuestionnaire(db, rfx, vendor.id, (filesR.data ?? []) as { id: string; received_at: string; channel: string }[]);
  const lt = await vendorLetter(rfx.id, vendor.id);
  const letter: SellerLetter | null = lt?.sent_at
    ? { kind: lt.kind as "award" | "regret", data: await readLetterData(db, lt.storage_path), viewed_at: lt.viewed_at, acknowledged_at: lt.acknowledged_at, acknowledged_by_name: lt.acknowledged_by_name }
    : null;
  return {
    view,
    token,
    questionnaire: { questions: qn.questions, editable: qn.editable, note: qn.note, submitted_at: qn.submitted_at, draft_at: qn.draft_at },
    letter,
    lines: rows.map((l) => ({ line_no: l.line_no, description: l.items.description, make: [l.items.manufacturer, l.items.mpn].filter(Boolean).join(" ") || "Any make", uom: l.uom_requested, annual_qty: Number(l.annual_qty) })),
  };
}
