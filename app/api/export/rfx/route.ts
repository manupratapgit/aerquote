import { getRfxByCode } from "@/lib/server/inbox";
import { loadRfxView } from "@/lib/server/rfx-view";
import { rfxWorkbook } from "@/lib/export/rfx-xlsx";
import { db } from "@/lib/server/db";

export const dynamic = "force-dynamic";

/** The RFx as sent, in the fixed template format. */
export async function GET(req: Request) {
  const code = new URL(req.url).searchParams.get("rfq") ?? "";
  const rfx = await getRfxByCode(code);
  if (!rfx) return new Response("RFx not found", { status: 404 });
  const v = await loadRfxView(rfx.id);
  if (!v) return new Response("RFx not found", { status: 404 });
  const org = (await db().from("rfx").select("buyer_org").eq("id", rfx.id).single()).data?.buyer_org ?? "";
  const buf = await rfxWorkbook(v, org);
  return new Response(new Uint8Array(buf), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${v.code}_RFx.xlsx"`,
    },
  });
}
