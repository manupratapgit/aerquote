/** The RFx line list and questionnaire, rendered once per RFx as a stable (prompt-cached) text block. */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { CatalogLine } from "@/lib/mapping/match";

export interface RfxContext {
  rfx: { id: string; code: string; title: string };
  lines: (CatalogLine & { uom_requested: string; annual_qty: number; pack_options: { label: string; qty: number }[]; uom_base: string })[];
  questions: { id: string; q_no: number; text: string }[];
  text: string;
}

export async function loadRfxContext(db: SupabaseClient, rfxId: string): Promise<RfxContext> {
  const [rfx, lines, qs] = await Promise.all([
    db.from("rfx").select("id, code, title").eq("id", rfxId).single(),
    db
      .from("rfx_lines")
      .select("id, line_no, uom_requested, annual_qty, items(id, buyer_item_code, manufacturer, mpn, description, category, approved_alternates, pack_options, uom_base)")
      .eq("rfx_id", rfxId)
      .order("line_no"),
    db.from("questionnaire_questions").select("id, q_no, text").eq("rfx_id", rfxId).order("q_no"),
  ]);
  if (rfx.error) throw new Error(`rfx: ${rfx.error.message}`);
  if (lines.error) throw new Error(`rfx_lines: ${lines.error.message}`);
  type ItemJoin = { id: string; buyer_item_code: string; manufacturer: string | null; mpn: string | null; description: string; category: string; approved_alternates: { manufacturer: string; mpn: string }[]; pack_options: { label: string; qty: number }[]; uom_base: string };
  const ls = (lines.data ?? []).map((l) => {
    const it = l.items as unknown as ItemJoin;
    return {
      rfx_line_id: l.id,
      line_no: l.line_no,
      uom_requested: l.uom_requested,
      annual_qty: Number(l.annual_qty),
      item_id: it.id,
      buyer_item_code: it.buyer_item_code,
      manufacturer: it.manufacturer,
      mpn: it.mpn,
      description: it.description,
      category: it.category,
      approved_alternates: it.approved_alternates ?? [],
      pack_options: it.pack_options ?? [],
      uom_base: it.uom_base,
    };
  });
  const questions = qs.data ?? [];
  const text = [
    `RFx ${rfx.data.code}: ${rfx.data.title}`,
    "",
    "RFx lines (line | buyer code | make | part number | description | unit requested | approved alternates):",
    ...ls.map(
      (l) =>
        `${l.line_no} | ${l.buyer_item_code} | ${l.manufacturer ?? "generic"} | ${l.mpn ?? "none"} | ${l.description} | ${l.uom_requested} | ${
          l.approved_alternates.map((a) => `${a.manufacturer} ${a.mpn}`).join("; ") || "none"
        }`,
    ),
    "",
    "Vendor questionnaire:",
    ...questions.map((q) => `Q${q.q_no}. ${q.text}`),
  ].join("\n");
  return { rfx: rfx.data, lines: ls, questions, text };
}
