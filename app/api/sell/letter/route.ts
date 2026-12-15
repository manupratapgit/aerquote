/**
 * AerSell: a vendor downloads their own award or regret letter (?token=&rfq=). The token is the only credential and
 * selects this vendor's letter only. The first download records that the vendor viewed it.
 */
import { db } from "@/lib/server/db";
import { isInvited } from "@/lib/server/invited";
import { LETTER_BUCKET } from "@/lib/award/issue-letters";
import { vendorLetter } from "@/lib/award/vendor-letter";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const u = new URL(req.url);
  const vendor = (await db().from("vendors").select("id").eq("sell_token", u.searchParams.get("token") ?? "").maybeSingle()).data;
  const rfx = (await db().from("rfx").select("id").eq("code", u.searchParams.get("rfq") ?? "").maybeSingle()).data;
  if (!vendor || !rfx || !(await isInvited(rfx.id, vendor.id))) return new Response("Not found", { status: 404 });
  const letter = await vendorLetter(rfx.id, vendor.id);
  if (!letter) return new Response("No letter yet", { status: 404 });
  const f = await db().storage.from(LETTER_BUCKET).download(letter.storage_path);
  if (!f.data) return new Response("Letter file missing", { status: 404 });
  if (!letter.viewed_at) {
    await db().from("award_letters").update({ viewed_at: new Date().toISOString() }).eq("id", letter.id).is("viewed_at", null);
    await db().from("audit_log").insert({ actor: "vendor", action: "award_letter_viewed", entity: "award_letters", entity_id: letter.id });
  }
  return new Response(f.data, { headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${letter.storage_path.split("/").slice(-2).join("_")}"` } });
}

