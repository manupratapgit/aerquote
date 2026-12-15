import { db } from "@/lib/server/db";
import { getRfxByCode } from "@/lib/server/inbox";
import { loadAwardContext, sourceRefs, auditSummary, type AwardContext } from "@/lib/award/load";
import { renderMemo } from "@/lib/award/memo";
import type { Override } from "@/lib/award/award";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * ?rfq=CODE&award=ID   the approved award, frozen as approved
 * ?rfq=CODE&scenario=ID[&o=<json overrides>]   a draft memo on current data
 * ?rfq=CODE   the latest approved award, else 404
 */
export async function GET(req: Request) {
  const u = new URL(req.url);
  const rfqCode = u.searchParams.get("rfq") ?? "";
  const rfx = await getRfxByCode(rfqCode);
  if (!rfx) return new Response("RFx not found", { status: 404 });
  let ctx: AwardContext, status: "approved" | "draft" = "draft", code: string | null = null, at: string | null = null, remarks: string | null = null;
  const scenarioId = u.searchParams.get("scenario");
  if (scenarioId) {
    let overrides: Override[] = [];
    try {
      overrides = JSON.parse(u.searchParams.get("o") ?? "[]");
    } catch {
      return new Response("Bad overrides", { status: 400 });
    }
    try {
      ctx = await loadAwardContext(db(), rfqCode, scenarioId, overrides);
    } catch (e) {
      return new Response(e instanceof Error ? e.message : "Award failed", { status: 400 });
    }
  } else {
    const q = db().from("awards").select("code, snapshot, approved_at, remarks").eq("rfx_id", rfx.id).eq("status", "approved");
    const aw = (u.searchParams.get("award") ? await q.eq("id", u.searchParams.get("award")!).maybeSingle() : await q.order("approved_at", { ascending: false }).limit(1).maybeSingle()).data;
    if (!aw) return new Response("No approved award yet. Approve one on the Award tab, or pass scenario= for a draft memo.", { status: 404 });
    ctx = aw.snapshot as AwardContext;
    status = "approved";
    code = aw.code;
    at = aw.approved_at;
    remarks = aw.remarks;
  }
  const [sources, audit] = await Promise.all([sourceRefs(db(), rfx.id, ctx.award), auditSummary(db(), rfx.id)]);
  const pdf = await renderMemo({ ctx, status, awardCode: code, approvedAt: at, remarks, buyer: "Ananya Rao, Category Buyer", sources, audit });
  return new Response(new Uint8Array(pdf), {
    headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="Award_memo_${rfqCode}${code ? `_${code}` : "_draft"}.pdf"` },
  });
}
