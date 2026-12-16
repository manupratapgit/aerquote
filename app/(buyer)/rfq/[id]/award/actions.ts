"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/server/db";
import { loadAwardContext, type AwardContext } from "@/lib/award/load";
import { OverrideError, type Override } from "@/lib/award/award";
import { issueLetters } from "@/lib/award/issue-letters";
import { closeAtAward } from "@/lib/award/close-at-award";
import { recomputeRfx } from "@/lib/pipeline/recompute";

type Res<T> = { ok: true; data: T } | { ok: false; error: string };

export async function previewAward(rfqCode: string, scenarioId: string, overrides: Override[]): Promise<Res<AwardContext>> {
  try {
    return { ok: true, data: await loadAwardContext(db(), rfqCode, scenarioId, overrides) };
  } catch (e) {
    return { ok: false, error: e instanceof OverrideError || e instanceof Error ? e.message : String(e) };
  }
}

/** Freezes the award as approved, sets the RFx to Awarded, and issues award and regret letters (stub: nothing is emailed). */
export async function approveAward(rfqCode: string, scenarioId: string, overrides: Override[], remarks: string, notify: boolean): Promise<Res<{ id: string; code: string }>> {
  let ctx: AwardContext;
  try {
    ctx = await loadAwardContext(db(), rfqCode, scenarioId, overrides);
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
  if (!ctx.award.rows.length) return { ok: false, error: "This scenario awards no lines." };
  const n = (await db().from("awards").select("id", { count: "exact", head: true })).count ?? 0;
  const code = `AWD-${rfqCode.split("-")[2] ?? "26"}-${String(1001 + n)}`;
  await db().from("awards").update({ status: "withdrawn" }).eq("rfx_id", ctx.rfx.id).eq("status", "approved");
  const ins = await db()
    .from("awards")
    .insert({ code, rfx_id: ctx.rfx.id, scenario_id: scenarioId, overrides, snapshot: ctx, remarks: remarks.trim() || null })
    .select("id")
    .single();
  if (ins.error) return { ok: false, error: ins.error.message };
  await db().from("rfx").update({ status: "awarded" }).eq("id", ctx.rfx.id);
  // letters are generated on every approval; with notify they are also sent (stub: logged in the outbox)
  let letters = { award: 0, regret: 0 };
  try {
    letters = await issueLetters(db(), { id: ins.data.id, code }, ctx, notify);
  } catch (e) {
    await db().from("audit_log").insert({ actor: "system", action: "award_letters_failed", entity: "awards", entity_id: ins.data.id, after: { error: e instanceof Error ? e.message : String(e) } });
  }
  // the RFQ is decided: what is still open or asked is closed as accepted at award (each with its own audit row)
  let closed = 0;
  try {
    closed = await closeAtAward(db(), ctx.rfx.id, code);
    if (closed) await recomputeRfx(db(), ctx.rfx.id);
  } catch (e) {
    await db().from("audit_log").insert({ actor: "system", action: "close_at_award_failed", entity: "awards", entity_id: ins.data.id, after: { error: e instanceof Error ? e.message : String(e) } });
  }
  await db().from("audit_log").insert({
    actor: "buyer", action: "award_approved", entity: "awards", entity_id: ins.data.id,
    after: { code, scenario: ctx.scenario.name, total: ctx.award.total, savings: ctx.award.savings, overrides, notify, letters, exceptions_closed: closed }, reason: remarks.trim() || null,
  });
  revalidatePath(`/rfq/${rfqCode}`, "layout");
  return { ok: true, data: { id: ins.data.id, code } };
}

/**
 * Creates the letters of the approved award when approval could not (the award stays approved even if letters fail).
 * Uses the award's frozen snapshot and the notify choice made at approval; refuses if letters already exist.
 */
export async function createMissingLetters(rfqCode: string): Promise<Res<{ award: number; regret: number }>> {
  const rfx = (await db().from("rfx").select("id").eq("code", rfqCode).maybeSingle()).data;
  if (!rfx) return { ok: false, error: "RFx not found" };
  const aw = (await db().from("awards").select("id, code, snapshot").eq("rfx_id", rfx.id).eq("status", "approved").order("approved_at", { ascending: false }).limit(1).maybeSingle()).data;
  if (!aw) return { ok: false, error: "No approved award" };
  const existing = (await db().from("award_letters").select("id", { count: "exact", head: true }).eq("award_id", aw.id)).count ?? 0;
  if (existing) return { ok: false, error: "Letters already exist for this award." };
  const approval = (await db().from("audit_log").select("after").eq("entity_id", aw.id).eq("action", "award_approved").limit(1).maybeSingle()).data;
  const notify = !!(approval?.after as { notify?: boolean } | null)?.notify;
  try {
    const letters = await issueLetters(db(), { id: aw.id, code: aw.code }, aw.snapshot as AwardContext, notify);
    revalidatePath(`/rfq/${rfqCode}`, "layout");
    return { ok: true, data: letters };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await db().from("audit_log").insert({ actor: "system", action: "award_letters_failed", entity: "awards", entity_id: aw.id, after: { error: msg } });
    return { ok: false, error: msg };
  }
}
