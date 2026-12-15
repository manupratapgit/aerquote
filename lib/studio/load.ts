/** Server-side loading for RFx Studio: item master with last RFx quantities, the standard questionnaire and terms. */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { MasterItem, StudioQuestion } from "./studio";

export const TEMPLATE_RFX = "RFQ-MRO-26-0142";

export async function loadStudioData(db: SupabaseClient) {
  const [items, tpl] = await Promise.all([
    db.from("items").select("id, buyer_item_code, category, description, manufacturer, mpn, uom_base, pack_options, approved_alternates").order("buyer_item_code"),
    db.from("rfx").select("id, terms").eq("code", TEMPLATE_RFX).maybeSingle(),
  ]);
  const [lines, qs] = tpl.data
    ? await Promise.all([
        db.from("rfx_lines").select("item_id, annual_qty").eq("rfx_id", tpl.data.id),
        db.from("questionnaire_questions").select("q_no, text, type, is_gate, gate_rule, applies_to_category").eq("rfx_id", tpl.data.id).order("q_no"),
      ])
    : [{ data: [] }, { data: [] }];
  const qty = new Map((lines.data ?? []).map((l) => [l.item_id, Number(l.annual_qty)]));
  const master: MasterItem[] = (items.data ?? []).map((i) => ({
    id: i.id, code: i.buyer_item_code, category: i.category, description: i.description, manufacturer: i.manufacturer, mpn: i.mpn,
    uom_base: i.uom_base, pack_options: i.pack_options ?? [], approved_alternates: i.approved_alternates ?? [], last_qty: qty.get(i.id) ?? null,
  }));
  const terms = { ...((tpl.data?.terms as Record<string, unknown>) ?? {}) };
  delete terms.issued_on;
  delete terms.landed_estimates;
  // the template's dates belong to its own contract year; a new RFQ starts from award
  if (terms.contract_period) terms.contract_period = "12 months from award, call-off as needed";
  return { master, questionnaire: (qs.data ?? []) as StudioQuestion[], terms };
}

export function masterText(items: MasterItem[]): string {
  return items.map((i) => `${i.code} | ${i.category} | ${i.description} | ${[i.manufacturer, i.mpn].filter(Boolean).join(" ")} | ${i.uom_base} | ${i.pack_options.map((p) => p.label).join(", ") || "-"}`).join("\n");
}
