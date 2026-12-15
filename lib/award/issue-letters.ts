/**
 * Issues the letters for an approved award: one award letter per awarded vendor, one regret letter per invited
 * vendor that quoted and won nothing. Each PDF goes to the private award-letters bucket with a JSON copy of that
 * vendor's own letter data (AerSell reads it, so the vendor page never loads the award snapshot, which holds every
 * vendor). With notify, each letter is also logged in the outbox (stub: nothing is emailed) and marked sent.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { invitedFrom } from "@/lib/server/invited";
import { BUYER } from "@/lib/clarify/draft";
import { todayIST } from "@/lib/studio/studio";
import type { AwardContext } from "./load";
import { buildLetters, letterBody, letterSummary, type LetterData } from "./letters";
import { renderLetter } from "./letter-pdf";

export const LETTER_BUCKET = "award-letters";

export async function issueLetters(db: SupabaseClient, award: { id: string; code: string }, ctx: AwardContext, notify: boolean): Promise<{ award: number; regret: number }> {
  const rfx = (await db.from("rfx").select("id, code, title, buyer_org, plant, terms").eq("id", ctx.rfx.id).single()).data!;
  const terms = (rfx.terms ?? {}) as Record<string, unknown>;
  const invited = invitedFrom(terms);
  const [vR, lR, qR] = await Promise.all([
    db.from("vendors").select("id, short_code, name, contact_email").order("short_code"),
    db.from("rfx_lines").select("id, line_no, uom_requested, items(description, manufacturer, mpn)").eq("rfx_id", rfx.id),
    db.from("normalized_quotes").select("vendor_id, status, rfx_lines!inner(rfx_id)").eq("rfx_lines.rfx_id", rfx.id).neq("status", "missing"),
  ]);
  for (const r of [vR, lR, qR]) if (r.error) throw new Error(r.error.message);
  const vendors = (vR.data ?? []).filter((v) => !invited || invited.has(v.id));
  const quotedIds = new Set((qR.data ?? []).map((q) => q.vendor_id as string));
  type L = { line_no: number; uom_requested: string; items: { description: string; manufacturer: string | null; mpn: string | null } };
  const lineInfo = new Map(((lR.data ?? []) as unknown as L[]).map((l) => [l.line_no, { description: l.items.description, make: [l.items.manufacturer, l.items.mpn].filter(Boolean).join(" "), unit: l.uom_requested }]));

  const { award: awards, regret } = buildLetters({
    award_code: award.code,
    date: todayIST(),
    rfx: { code: rfx.code, title: rfx.title, buyer_org: rfx.buyer_org, plant: rfx.plant, terms },
    basis: ctx.award.basis,
    rows: ctx.award.rows,
    vendors: vendors.map((v) => ({ short_code: v.short_code, name: v.name })),
    quoted: vendors.filter((v) => quotedIds.has(v.id)).map((v) => v.short_code),
    lineInfo,
    spot: /spot/i.test(String(terms.contract_type ?? "")),
    signatory: { name: BUYER.name, title: BUYER.role },
  });

  const byCode = new Map(vendors.map((v) => [v.short_code, v]));
  const at = new Date().toISOString();
  for (const l of [...awards, ...regret] as LetterData[]) {
    const v = byCode.get(l.vendor.short_code)!;
    const path = `${rfx.code}/${award.code}/${v.short_code}_${l.kind}.pdf`;
    const pdf = await renderLetter(l);
    const up = await db.storage.from(LETTER_BUCKET).upload(path, pdf, { contentType: "application/pdf", upsert: true });
    if (up.error) throw new Error(`Letter upload failed for ${v.short_code}: ${up.error.message}`);
    const js = await db.storage.from(LETTER_BUCKET).upload(`${path}.json`, Buffer.from(JSON.stringify(l)), { contentType: "application/json", upsert: true });
    if (js.error) throw new Error(`Letter data upload failed for ${v.short_code}: ${js.error.message}`);
    const ins = await db.from("award_letters").insert({ award_id: award.id, vendor_id: v.id, kind: l.kind, storage_path: path, sent_at: notify ? at : null });
    if (ins.error) throw new Error(ins.error.message);
    if (notify)
      await db.from("outbox").insert({
        rfx_id: rfx.id,
        vendor_id: v.id,
        kind: l.kind === "award" ? "award_letter" : "regret_letter",
        to_email: v.contact_email,
        subject: letterSummary(l),
        body: letterBody(l),
        attachment_path: path,
      });
  }
  await db.from("audit_log").insert({ actor: "system", action: "award_letters_issued", entity: "awards", entity_id: award.id, after: { award: awards.length, regret: regret.length, sent: notify } });
  return { award: awards.length, regret: regret.length };
}

/** The letter data a vendor's own JSON copy holds, or null. */
export async function readLetterData(db: SupabaseClient, path: string): Promise<LetterData | null> {
  const r = await db.storage.from(LETTER_BUCKET).download(`${path}.json`);
  if (r.error || !r.data) return null;
  return JSON.parse(await r.data.text()) as LetterData;
}
