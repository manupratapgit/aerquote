"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/server/db";
import { generateDraft, checkText } from "@/lib/clarify/draft";
import { replySummary, submitVendorReply, type ReplyPart } from "@/lib/clarify/reply";
import { listSampleReplies, readSampleReply } from "@/lib/demo/replies";

type Result = { ok: true; note?: string } | { ok: false; error: string };

async function rfxId(code: string) {
  const r = (await db().from("rfx").select("id").eq("code", code).single()).data;
  if (!r) throw new Error("RFx not found");
  return r.id as string;
}

const done = (code: string, note?: string): Result => {
  revalidatePath(`/rfq/${code}`, "layout");
  return { ok: true, note };
};

export async function draftClarification(rfqCode: string, vendorId: string, useLlm: boolean): Promise<Result> {
  try {
    const d = await generateDraft(db(), await rfxId(rfqCode), vendorId, { useLlm });
    if (!d) return { ok: false, error: "This vendor has no open questions." };
    return done(rfqCode, d.guard.fallback_reason ?? (d.guard.from_cache ? "Draft written by Claude (cached)." : "Draft written by Claude."));
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

async function loadDraft(id: string) {
  return (await db().from("clarification_drafts").select("id, rfx_id, vendor_id, subject, body, status, exception_ids").eq("id", id).single()).data;
}

const leakError = (leaks: { kind: string; text: string }[]) =>
  `This text mentions something the vendor must not see (${leaks.map((l) => `${l.kind.replace("_", " ")} "${l.text}"`).join(", ")}). Remove it before saving.`;

export async function saveDraft(rfqCode: string, id: string, subject: string, body: string): Promise<Result> {
  const d = await loadDraft(id);
  if (!d) return { ok: false, error: "Draft not found" };
  if (d.status === "sent_stub") return { ok: false, error: "Already sent." };
  if (!subject.trim() || !body.trim()) return { ok: false, error: "Subject and body are required." };
  const leaks = await checkText(db(), d.rfx_id, d.vendor_id, subject, body);
  if (leaks.length) return { ok: false, error: leakError(leaks) };
  const changed = subject !== d.subject || body !== d.body;
  await db().from("clarification_drafts").update({ subject, body, status: "draft", approved_at: null, updated_at: new Date().toISOString(), ...(changed ? { generated_by: "buyer" } : {}) }).eq("id", id);
  if (changed) await db().from("audit_log").insert({ actor: "buyer", action: "clarification_edited", entity: "clarification_drafts", entity_id: id, before: { subject: d.subject, body: d.body }, after: { subject, body } });
  return done(rfqCode);
}

export async function approveDraft(rfqCode: string, id: string): Promise<Result> {
  const d = await loadDraft(id);
  if (!d) return { ok: false, error: "Draft not found" };
  const leaks = await checkText(db(), d.rfx_id, d.vendor_id, d.subject, d.body);
  if (leaks.length) return { ok: false, error: leakError(leaks) };
  await db().from("clarification_drafts").update({ status: "approved", approved_at: new Date().toISOString() }).eq("id", id);
  await db().from("audit_log").insert({ actor: "buyer", action: "clarification_approved", entity: "clarification_drafts", entity_id: id });
  return done(rfqCode);
}

/** Stub: nothing leaves the app. Logs the email to the outbox and marks the questions as asked. */
export async function sendDraft(rfqCode: string, id: string): Promise<Result> {
  const d = await loadDraft(id);
  if (!d) return { ok: false, error: "Draft not found" };
  if (d.status !== "approved") return { ok: false, error: "Approve the draft before sending." };
  const v = (await db().from("vendors").select("contact_email").eq("id", d.vendor_id).single()).data;
  await db().from("outbox").insert({ rfx_id: d.rfx_id, vendor_id: d.vendor_id, kind: "clarification", to_email: v?.contact_email ?? null, subject: d.subject, body: d.body });
  await db().from("clarification_drafts").update({ status: "sent_stub", sent_at: new Date().toISOString() }).eq("id", id);
  if (d.exception_ids.length) await db().from("exceptions").update({ status: "sent_to_vendor" }).in("id", d.exception_ids).eq("status", "open");
  await db().from("audit_log").insert({ actor: "buyer", action: "clarification_sent_stub", entity: "clarification_drafts", entity_id: id, after: { exception_ids: d.exception_ids, to: v?.contact_email ?? null } });
  return done(rfqCode, "Logged as sent (stub). No email left the app.");
}

/** "Simulate vendor reply": the pasted text runs through the same ingestion as any file, as the next version. */
/** "Use sample reply": the pre-written answer for this vendor, if there is one. Text fills the box; a file is attached. */
export async function sampleReply(vendorShort: string): Promise<{ kind: "text"; file: string; text: string } | { kind: "file"; file: string } | null> {
  const s = listSampleReplies().find((x) => x.vendor === vendorShort);
  if (!s) return null;
  if (s.kind === "file") return { kind: "file", file: s.file };
  const r = readSampleReply(s.file);
  return r ? { kind: "text", file: s.file, text: r.bytes.toString("utf8") } : null;
}

/** Simulate vendor reply: text, a dropped file or a sample, from email or WhatsApp. Saved as version N+1 and read. */
export async function simulateReply(rfqCode: string, draftId: string, form: FormData): Promise<Result> {
  const d = await loadDraft(draftId);
  if (!d) return { ok: false, error: "Draft not found" };
  const vendorId = String(form.get("vendor_id") || d.vendor_id);
  const channel = form.get("channel") === "whatsapp" ? "whatsapp" : "email";
  const text = String(form.get("text") ?? "").trim();
  const file = form.get("file");
  const sample = String(form.get("sample") ?? "");
  const vendor = (await db().from("vendors").select("short_code").eq("id", vendorId).single()).data;
  if (!vendor) return { ok: false, error: "Vendor not found" };
  const parts: ReplyPart[] = [];
  if (sample) {
    const s = readSampleReply(sample);
    if (!s) return { ok: false, error: "Sample reply not found." };
    parts.push({ bytes: s.bytes, fileName: sample, mime: s.mime });
  }
  if (file instanceof File && file.size > 0) parts.push({ bytes: Buffer.from(await file.arrayBuffer()), fileName: file.name, mime: file.type || null });
  if (text) parts.push({ bytes: Buffer.from(text + "\n", "utf8"), fileName: `${vendor.short_code}_${channel}_reply.txt`, mime: "text/plain" });
  if (!parts.length) return { ok: false, error: "Paste the vendor's reply or attach a file first." };
  const out = await submitVendorReply(db(), { rfxId: d.rfx_id, vendorId, channel, parts, draftId: vendorId === d.vendor_id ? draftId : null, actor: "vendor" });
  revalidatePath(`/rfq/${rfqCode}`, "layout");
  if (!out.ok) return { ok: false, error: replySummary(out) + " Files not read are in the Quote Inbox for review." };
  return done(rfqCode, replySummary(out));
}
