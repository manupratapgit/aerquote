/**
 * When an award is approved, every exception still open or asked of a vendor is closed as accepted, with the reason
 * "Closed at award <code>" and one audit_log row each. The resolution carries `closed_at_award`, so the memo and the
 * audit summary count these apart from exceptions the buyer decided one by one. Reset demo reopens them.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

export async function closeAtAward(db: SupabaseClient, rfxId: string, awardCode: string): Promise<number> {
  const rows = (await db.from("exceptions").select("id, type, status, resolution").eq("rfx_id", rfxId).in("status", ["open", "sent_to_vendor"])).data ?? [];
  if (!rows.length) return 0;
  const reason = `Closed at award ${awardCode}: the RFQ is awarded.`;
  const at = new Date().toISOString();
  for (const e of rows) {
    const resolution = { closed_at_award: awardCode, was: e.status, is_alternate: (e.type as string).startsWith("alternate_"), reason, at };
    const up = await db.from("exceptions").update({ status: "accepted", resolution }).eq("id", e.id).in("status", ["open", "sent_to_vendor"]);
    if (up.error) throw new Error(up.error.message);
    await db.from("audit_log").insert({ actor: "buyer", action: "exception_closed_at_award", entity: "exceptions", entity_id: e.id, before: { status: e.status, resolution: e.resolution }, after: { status: "accepted", resolution }, reason });
  }
  return rows.length;
}
