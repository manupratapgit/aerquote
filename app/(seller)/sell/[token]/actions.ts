"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/server/db";
import { isInvited } from "@/lib/server/invited";
import crypto from "node:crypto";
import { submitVendorReply, type ReplyPart } from "@/lib/clarify/reply";
import { loadSellerQuestionnaire } from "@/lib/sell/load";
import { EMPTY_ANSWER, requiredBlank, toAnswerRow, validateAnswers, type SellAnswer } from "@/lib/sell/questionnaire";
import { recomputeRfx } from "@/lib/pipeline/recompute";
import { libraryFor, neededBrands, profileFor, profileUpdate, sameAnswer } from "@/lib/sell/profile";
import { vendorLetter } from "@/lib/award/vendor-letter";

/** Pre-check messages are written for the buyer ("ask the vendor..."); say it to the vendor directly. */
const forVendor = (m: string) =>
  m.replace(/Ask the vendor for /gi, "Please send ").replace(/Ask the vendor to /gi, "Please ").replace(/Ask for /g, "Please send ").replace(/Check the file, or ask the vendor\./gi, "").trim();

/** A file problem the vendor can fix (format, blank photo...). Anything else (budget, mapping) stays with the buyer. */
const VENDOR_FIXABLE = /photo|empty|not supported|password|not a valid|readable text|too short|limit is|pages/i;

/**
 * A vendor replies through their link. The token is the only credential: it identifies one vendor, and the reply is
 * filed under that vendor only. The answer tells them what was received and how many of their questions are now
 * resolved; never anything about other vendors or the buyer's analysis.
 */
export async function sellerReply(token: string, rfqCode: string, form: FormData): Promise<{ ok: boolean; message: string }> {
  const vendor = (await db().from("vendors").select("id").eq("sell_token", token).maybeSingle()).data;
  const rfx = (await db().from("rfx").select("id, status").eq("code", rfqCode).maybeSingle()).data;
  if (!vendor || !rfx || !(await isInvited(rfx.id, vendor.id))) return { ok: false, message: "This link is not valid any more. Ask the buyer for a new one." };
  if (rfx.status === "awarded") return { ok: false, message: "This RFQ has been awarded; replies are closed." };
  const text = String(form.get("text") ?? "").trim();
  const file = form.get("file");
  const parts: ReplyPart[] = [];
  if (file instanceof File && file.size > 0) parts.push({ bytes: Buffer.from(await file.arrayBuffer()), fileName: file.name, mime: file.type || null });
  if (text) parts.push({ bytes: Buffer.from(text + "\n", "utf8"), fileName: "aersell_reply.txt", mime: "text/plain" });
  if (!parts.length) return { ok: false, message: "Type a reply or attach a file." };

  const out = await submitVendorReply(db(), { rfxId: rfx.id, vendorId: vendor.id, channel: "aersell", parts, actor: "vendor" });
  revalidatePath(`/rfq/${rfqCode}`, "layout");
  revalidatePath(`/sell/${token}`);
  const problems = out.parts.filter((p) => p.status !== "extracted" && VENDOR_FIXABLE.test(p.error ?? "")).map((p) => `${p.fileName}: ${forVendor(p.error!)}`);
  if (problems.length) return { ok: false, message: `Received, but there is a problem: ${problems.join(" ")}` };
  const versions = out.parts.map((p) => p.version).filter(Boolean);
  const resolved = out.resolved ? ` ${out.resolved} question${out.resolved === 1 ? " is" : "s are"} now resolved.` : "";
  const left = out.stillOpen ? ` ${out.stillOpen} still need${out.stillOpen === 1 ? "s" : ""} an answer.` : " Nothing else is needed from you right now.";
  return { ok: true, message: `Thank you. Your reply was received${versions.length ? ` as version ${versions.join(" and ")}` : ""}.${resolved}${left}` };
}

const SAFE_NAME = (n: string) => n.replace(/[^\w.\- ]+/g, "_").slice(-100) || "evidence";

/**
 * The vendor's questionnaire form. "save" keeps their progress as a draft that the buyer's gates do not read;
 * "submit" writes the answers (newest answer wins; the one it replaces goes to the audit log) and recomputes gates and
 * exceptions without any model call. Uploaded documents are stored as AerSell files for the buyer to look at.
 * With `only` in the form (question ids), submit writes just those: the one-click confirm of profile answers or of an
 * answer read from the vendor's quote. A company answer typed here also updates the vendor's profile.
 */
export async function saveQuestionnaire(token: string, rfqCode: string, mode: "save" | "submit", form: FormData): Promise<{ ok: boolean; message: string; errors?: Record<string, string>; written?: number }> {
  const d = db();
  const vendor = (await d.from("vendors").select("id, short_code").eq("sell_token", token).maybeSingle()).data;
  const rfx = (await d.from("rfx").select("id, code, status, due_date").eq("code", rfqCode).maybeSingle()).data;
  if (!vendor || !rfx || !(await isInvited(rfx.id, vendor.id))) return { ok: false, message: "This link is not valid any more. Ask the buyer for a new one." };
  const files = ((await d.from("vendor_files").select("id, received_at, channel, version").eq("rfx_id", rfx.id).eq("vendor_id", vendor.id)).data ?? []) as { id: string; received_at: string; channel: string; version: number }[];
  const qn = await loadSellerQuestionnaire(d, rfx, vendor.id, files);
  if (!qn.editable) return { ok: false, message: qn.note };

  let input: Record<string, SellAnswer>;
  try {
    input = JSON.parse(String(form.get("answers") ?? "{}"));
  } catch {
    return { ok: false, message: "The form could not be read. Reload the page and try again." };
  }
  const known = new Map(qn.questions.map((q) => [q.id, q]));
  let only: Set<string> | null = null;
  try {
    const o = JSON.parse(String(form.get("only") ?? "null"));
    if (Array.isArray(o)) only = new Set(o.map(String).filter((id) => known.has(id)));
  } catch {
    only = null;
  }
  const answers: Record<string, SellAnswer> = {};
  for (const [id, a] of Object.entries(input)) if (known.has(id)) answers[id] = { ...EMPTY_ANSWER, ...a, file_name: known.get(id)!.answer.file_name };

  // documents first, so the answer can name the file
  const uploaded = new Map<string, string>();
  let version = files.length ? Math.max(...files.map((f) => f.version)) : 0;
  for (const q of qn.questions.filter((x) => x.type === "file")) {
    const f = form.get(`file_${q.id}`);
    if (!(f instanceof File) || f.size === 0) continue;
    if (f.size > 10 * 1024 * 1024) return { ok: false, message: `Q${q.q_no}: the file is larger than 10 MB.`, errors: { [q.id]: "The file is larger than 10 MB." } };
    const bytes = Buffer.from(await f.arrayBuffer());
    const name = SAFE_NAME(f.name);
    version += 1;
    const storage_path = `${rfx.code}/${vendor.short_code}/aersell_evidence_q${q.q_no}_v${version}_${name}`;
    const up = await d.storage.from("vendor-files").upload(storage_path, bytes, { contentType: f.type || "application/octet-stream", upsert: true });
    if (up.error) return { ok: false, message: `Q${q.q_no}: upload failed (${up.error.message}).` };
    // a certificate for the buyer to look at, not a quote: it is not sent for reading
    const ins = await d.from("vendor_files").insert({ vendor_id: vendor.id, rfx_id: rfx.id, storage_path, file_name: name, mime: f.type || null, sha256: crypto.createHash("sha256").update(bytes).digest("hex"), version, channel: "aersell", status: "needs_review" }).select("id").single();
    if (ins.error) return { ok: false, message: ins.error.message };
    await d.from("audit_log").insert({ actor: "vendor", action: "questionnaire_evidence_uploaded", entity: "vendor_files", entity_id: ins.data.id, after: { q_no: q.q_no, file: name, bytes: bytes.length } });
    answers[q.id] = { ...(answers[q.id] ?? EMPTY_ANSWER), file_name: name };
    uploaded.set(q.id, storage_path);
  }

  const errors = validateAnswers(qn.questions, answers);
  if (Object.keys(errors).length) return { ok: false, message: "Some answers need attention.", errors };

  const at = new Date().toISOString();
  const rowOf = new Map(qn.answers.map((a) => [a.question_id, a]));
  const stripDraft = (s: Record<string, unknown> | null) => {
    if (!s) return s;
    const { aersell_draft: _drop, ...rest } = s;
    void _drop;
    return rest;
  };

  if (mode === "save") {
    for (const [qid, a] of Object.entries(answers)) {
      const row = rowOf.get(qid);
      const draft = { at, answer: a };
      const res = row
        ? await d.from("questionnaire_answers").update({ source: { ...(row.source ?? {}), aersell_draft: draft } }).eq("vendor_id", vendor.id).eq("question_id", qid)
        : await d.from("questionnaire_answers").insert({ vendor_id: vendor.id, question_id: qid, status: "unanswered", answer_text: null, answer_value: null, evidence_file: null, source: { kind: "aersell_draft", aersell_draft: draft } });
      if (res.error) return { ok: false, message: res.error.message };
    }
    await d.from("audit_log").insert({ actor: "vendor", action: "questionnaire_saved_aersell", entity: "vendors", entity_id: vendor.id, after: { rfx: rfx.code, questions: Object.keys(answers).length } });
    revalidatePath(`/sell/${token}`);
    return { ok: true, message: "Saved. Your answers are kept here; the buyer sees them once you submit." };
  }

  // submit: write every filled answer; a blank one leaves what the buyer already has
  const openBefore = (await d.from("exceptions").select("id", { count: "exact", head: true }).eq("rfx_id", rfx.id).eq("vendor_id", vendor.id).eq("type", "questionnaire_unanswered").in("status", ["open", "sent_to_vendor"])).count ?? 0;
  let written = 0;
  const profileRows = [];
  const today = qn.ctx.today;
  for (const q of qn.questions) {
    if (only && !only.has(q.id)) continue;
    const a = answers[q.id] ?? q.answer;
    // unchanged from the vendor profile: sent as the profile answer; the profile itself is not touched
    const fromProfile = q.origin === "profile" && q.profile && sameAnswer(a, q.answer) ? q.profile : null;
    const next = toAnswerRow(q, a);
    if (fromProfile && next.evidence_file) next.evidence_file = next.evidence_file.replace(" (uploaded on AerSell)", " (on vendor profile)");
    const row = rowOf.get(q.id);
    if (next.status === "unanswered") {
      if (row?.source?.aersell_draft) await d.from("questionnaire_answers").update({ source: stripDraft(row.source) }).eq("vendor_id", vendor.id).eq("question_id", q.id);
      continue;
    }
    const sent = row?.source?.kind === "aersell" && row.source.submitted ? (row.source.form as SellAnswer | undefined) : undefined;
    if (sent && sameAnswer(a, { ...EMPTY_ANSWER, ...sent })) {
      if (row?.source?.aersell_draft) await d.from("questionnaire_answers").update({ source: stripDraft(row.source) }).eq("vendor_id", vendor.id).eq("question_id", q.id);
      continue;
    }
    const prev = row && row.status !== "unanswered" ? { answer_text: row.answer_text, answer_value: row.answer_value, evidence_file: row.evidence_file, status: row.status, source: stripDraft(row.source) } : null;
    const res = await d.from("questionnaire_answers").upsert(
      {
        vendor_id: vendor.id, question_id: q.id, ...next, gate_result: "unknown",
        source: {
          kind: "aersell", channel: "aersell", at, submitted: true, form: a,
          ...(fromProfile ? { from_profile: { valid_until: fromProfile.valid_until } } : {}),
          ...(q.confirmable && sameAnswer(a, q.answer) ? { confirmed_from: row?.source ?? null } : {}),
          ...(prev ? { supersedes: prev } : {}),
        },
      },
      { onConflict: "vendor_id,question_id" },
    );
    if (res.error) return { ok: false, message: res.error.message };
    written++;
    if (prev) await d.from("audit_log").insert({ actor: "vendor", action: "questionnaire_answer_replaced", entity: "questionnaire_answers", entity_id: q.id, before: prev, after: { ...next, source: "aersell" } });
    // a company answer typed on AerSell becomes this vendor's profile answer
    const lib = q.scope === "company" && !fromProfile ? libraryFor(q.text, qn.ctx.library) : null;
    if (lib) {
      const stored = qn.qs.find((x) => x.id === q.id);
      const upd = profileUpdate({
        vendorId: vendor.id, libraryId: lib.id, answer: a, answerText: next.answer_text, prev: profileFor(qn.ctx.profile, vendor.id, lib.id),
        needBrands: lib.key === "authorized_dealer" ? neededBrands(stored?.applies_to_category ?? null, qn.ctx.scope) : [],
        isDealer: lib.key === "authorized_dealer", evidencePath: uploaded.get(q.id) ?? null, today, rfqCode: rfx.code,
      });
      if (upd) profileRows.push({ ...upd, updated_at: at });
    }
  }
  if (profileRows.length) {
    const pr = await d.from("vendor_profile_answers").upsert(profileRows, { onConflict: "vendor_id,library_question_id" });
    if (pr.error) console.warn(`AerSell profile update: ${pr.error.message}`);
    else await d.from("audit_log").insert({ actor: "vendor", action: "vendor_profile_updated", entity: "vendors", entity_id: vendor.id, after: { rfx: rfx.code, questions: profileRows.length } });
  }
  if (written) {
    await d.from("audit_log").insert({ actor: "vendor", action: "questionnaire_submitted_aersell", entity: "vendors", entity_id: vendor.id, after: { rfx: rfx.code, answers: written, ...(only ? { confirmed_only: only.size } : {}) } });
    // deterministic: gates and exceptions only, no model call
    await recomputeRfx(d, rfx.id, { reply: { vendorId: vendor.id, label: "vendor reply (AerSell form)" } });
  }
  const openAfter = (await d.from("exceptions").select("id", { count: "exact", head: true }).eq("rfx_id", rfx.id).eq("vendor_id", vendor.id).eq("type", "questionnaire_unanswered").in("status", ["open", "sent_to_vendor"])).count ?? 0;
  revalidatePath(`/rfq/${rfqCode}`, "layout");
  revalidatePath(`/sell/${token}`);
  if (only) return { ok: true, written, message: `Thank you. ${written} answer${written === 1 ? "" : "s"} confirmed and sent to the buyer.` };
  const full = Object.fromEntries(qn.questions.map((q) => [q.id, answers[q.id] ?? q.answer]));
  const blank = requiredBlank(qn.questions, full);
  const tail = blank.length
    ? ` Left blank: ${blank.map((n) => `Q${n}`).join(", ")} (required to qualify, if it applies to what you quoted).`
    : openAfter ? " Some answers still need a document or a clearer answer; the buyer may ask you about them." : openBefore ? " Nothing else is needed on the questionnaire." : "";
  return { ok: true, written, message: written ? `${written} answer${written === 1 ? "" : "s"} sent.${tail}` : `No answer changed.${tail}` };
}

/**
 * The one send on AerSell: the questionnaire answers and the quotation (a file and/or a message) together.
 * Answers go first; if one cannot be stored (a number that is not a number), nothing is sent and the form says which.
 */
export async function sendQuotation(token: string, rfqCode: string, form: FormData): Promise<{ ok: boolean; message: string; errors?: Record<string, string> }> {
  const hasAnswers = form.has("answers");
  const text = String(form.get("text") ?? "").trim();
  const file = form.get("file");
  const hasReply = !!text || (file instanceof File && file.size > 0);
  if (!hasAnswers && !hasReply) return { ok: false, message: "Attach your quotation or type a message first." };
  const said: string[] = [];
  if (hasAnswers) {
    const q = await saveQuestionnaire(token, rfqCode, "submit", form);
    if (!q.ok) return q;
    if (q.written || !hasReply) said.push(q.message);
  }
  if (hasReply) {
    const r = await sellerReply(token, rfqCode, form);
    if (!r.ok) return { ok: false, message: said.length ? `${said.join(" ")} Your quotation: ${r.message}` : r.message };
    said.unshift(r.message);
  }
  return { ok: true, message: said.join(" ") };
}

/** The awarded vendor acknowledges their award letter, by name. Once only; regret letters need no acknowledgement. */
export async function acknowledgeAward(token: string, rfqCode: string, name: string): Promise<{ ok: boolean; message: string }> {
  const d = db();
  const who = name.trim().replace(/\s+/g, " ");
  if (who.length < 3) return { ok: false, message: "Type the name of the person acknowledging." };
  const vendor = (await d.from("vendors").select("id").eq("sell_token", token).maybeSingle()).data;
  const rfx = (await d.from("rfx").select("id").eq("code", rfqCode).maybeSingle()).data;
  if (!vendor || !rfx || !(await isInvited(rfx.id, vendor.id))) return { ok: false, message: "This link is not valid any more." };
  const letter = await vendorLetter(rfx.id, vendor.id);
  if (!letter?.sent_at || letter.kind !== "award") return { ok: false, message: "There is no award letter to acknowledge." };
  if (letter.acknowledged_at) return { ok: true, message: `Already acknowledged by ${letter.acknowledged_by_name}.` };
  const at = new Date().toISOString();
  const up = await d.from("award_letters").update({ acknowledged_at: at, acknowledged_by_name: who.slice(0, 80), viewed_at: letter.viewed_at ?? at }).eq("id", letter.id).is("acknowledged_at", null);
  if (up.error) return { ok: false, message: up.error.message };
  await d.from("audit_log").insert({ actor: "vendor", action: "award_acknowledged", entity: "award_letters", entity_id: letter.id, after: { by: who.slice(0, 80) } });
  revalidatePath(`/sell/${token}`);
  revalidatePath(`/rfq/${rfqCode}`, "layout");
  return { ok: true, message: "Thank you. Your acknowledgement is recorded; the buyer can see it." };
}
