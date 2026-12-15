"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/server/db";
import { loadAwardContext, type AwardContext } from "@/lib/award/load";
import { OverrideError, type Override } from "@/lib/award/award";
import { issueLetters } from "@/lib/award/issue-letters";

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
  await db().from("audit_log").insert({
    actor: "buyer", action: "award_approved", entity: "awards", entity_id: ins.data.id,
    after: { code, scenario: ctx.scenario.name, total: ctx.award.total, savings: ctx.award.savings, overrides, notify, letters }, reason: remarks.trim() || null,
  });
  revalidatePath(`/rfq/${rfqCode}`, "layout");
  return { ok: true, data: { id: ins.data.id, code } };
}
