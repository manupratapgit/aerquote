"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/server/db";
import { loadAwardContext, type AwardContext } from "@/lib/award/load";
import { OverrideError, type Override } from "@/lib/award/award";
import { formatINRCompact } from "@/lib/format";

type Res<T> = { ok: true; data: T } | { ok: false; error: string };

export async function previewAward(rfqCode: string, scenarioId: string, overrides: Override[]): Promise<Res<AwardContext>> {
  try {
    return { ok: true, data: await loadAwardContext(db(), rfqCode, scenarioId, overrides) };
  } catch (e) {
    return { ok: false, error: e instanceof OverrideError || e instanceof Error ? e.message : String(e) };
  }
}

/** Freezes the award as approved, sets the RFx to Awarded, and logs stubbed award letters. Nothing is sent. */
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
  if (notify) {
    const letters = ctx.award.by_vendor.map((v) => {
      const vend = ctx.vendors.find((x) => x.short_code === v.vendor)!;
      const lines = ctx.award.rows.filter((r) => r.vendor === v.vendor).map((r) => r.line_no);
      return {
        rfx_id: ctx.rfx.id,
        vendor_id: null as string | null,
        short: v.vendor,
        kind: "award_letter",
        to_email: vend.email,
        subject: `${rfqCode}: award of ${v.lines} lines (${code})`,
        body: `Dear ${v.name} team,\n\nWe are pleased to award you lines ${lines.join(", ")} of ${rfqCode} (${ctx.rfx.title}), about ${formatINRCompact(v.value)} of annual business at the prices in your quotation. Purchase orders will follow.\n\nRegards,\nAnanya Rao\nCategory Buyer`,
      };
    });
    const ids = new Map(((await db().from("vendors").select("id, short_code")).data ?? []).map((v) => [v.short_code, v.id]));
    await db().from("outbox").insert(letters.map(({ short, ...l }) => ({ ...l, vendor_id: ids.get(short) ?? null })));
  }
  await db().from("audit_log").insert({
    actor: "buyer", action: "award_approved", entity: "awards", entity_id: ins.data.id,
    after: { code, scenario: ctx.scenario.name, total: ctx.award.total, savings: ctx.award.savings, overrides, notify }, reason: remarks.trim() || null,
  });
  revalidatePath(`/rfq/${rfqCode}`, "layout");
  return { ok: true, data: { id: ins.data.id, code } };
}
