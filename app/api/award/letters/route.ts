/**
 * Buyer: one letter (?rfq=&vendor=V1, inline unless &download=1) or every letter of the approved award as a zip (?rfq=&all=1).
 */
import JSZip from "jszip";
import { db } from "@/lib/server/db";
import { LETTER_BUCKET } from "@/lib/award/issue-letters";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const u = new URL(req.url);
  const rfq = u.searchParams.get("rfq") ?? "";
  const rfx = (await db().from("rfx").select("id").eq("code", rfq).maybeSingle()).data;
  if (!rfx) return new Response("RFQ not found", { status: 404 });
  const award = (await db().from("awards").select("id, code").eq("rfx_id", rfx.id).eq("status", "approved").order("approved_at", { ascending: false }).limit(1).maybeSingle()).data;
  if (!award) return new Response("No approved award", { status: 404 });
  const rows = ((await db().from("award_letters").select("storage_path, kind, vendors(short_code)").eq("award_id", award.id)).data ?? []) as unknown as { storage_path: string; kind: string; vendors: { short_code: string } }[];

  if (u.searchParams.get("all")) {
    const zip = new JSZip();
    for (const r of rows) {
      const f = await db().storage.from(LETTER_BUCKET).download(r.storage_path);
      if (f.data) zip.file(r.storage_path.split("/").pop()!, Buffer.from(await f.data.arrayBuffer()));
    }
    const body = await zip.generateAsync({ type: "uint8array" });
    return new Response(body as BodyInit, { headers: { "Content-Type": "application/zip", "Content-Disposition": `attachment; filename="${award.code}_letters.zip"` } });
  }
  const r = rows.find((x) => x.vendors.short_code === u.searchParams.get("vendor"));
  if (!r) return new Response("Letter not found", { status: 404 });
  const f = await db().storage.from(LETTER_BUCKET).download(r.storage_path);
  if (!f.data) return new Response("Letter file missing", { status: 404 });
  const name = r.storage_path.split("/").pop()!;
  return new Response(f.data, { headers: { "Content-Type": "application/pdf", "Content-Disposition": `${u.searchParams.get("download") ? "attachment" : "inline"}; filename="${award.code}_${name}"` } });
}
