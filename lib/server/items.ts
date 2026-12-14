import "server-only";
import { db } from "./db";

export interface PackOption { label: string; unit: string; qty: number }
export interface Item {
  id: string;
  buyer_item_code: string;
  manufacturer: string | null;
  mpn: string | null;
  mpn_verified: boolean;
  description: string;
  category: string;
  specs: Record<string, string>;
  uom_base: string;
  pack_options: PackOption[];
  approved_alternates: { manufacturer: string; mpn: string }[];
  hsn: string | null;
  gst_rate: number | null;
  image_path: string | null;
  image_source: string;
  source_url: string | null;
}
export interface PoRow { vendor_name: string; unit_price_inr: number; uom: string; qty: number | null; po_date: string; po_number: string | null }
export interface ItemRow extends Item { rfx_uom: string | null; annual_qty: number | null; last_po: PoRow | null }

export async function listItems(): Promise<ItemRow[]> {
  const [items, lines, pos] = await Promise.all([
    db().from("items").select("*").order("buyer_item_code"),
    db().from("rfx_lines").select("item_id, line_no, uom_requested, annual_qty"),
    db().from("baseline_prices").select("item_id, vendor_name, unit_price_inr, uom, qty, po_date, po_number").order("po_date", { ascending: false }),
  ]);
  if (items.error) throw new Error(items.error.message);
  const lineBy = new Map((lines.data ?? []).map((l) => [l.item_id, l]));
  const lastPo = new Map<string, PoRow>();
  for (const p of pos.data ?? []) if (!lastPo.has(p.item_id)) lastPo.set(p.item_id, p);
  const order = (id: string) => lineBy.get(id)?.line_no ?? Number.MAX_SAFE_INTEGER;
  return (items.data as Item[]).sort((a, b) => order(a.id) - order(b.id)).map((i) => ({
    ...i,
    rfx_uom: lineBy.get(i.id)?.uom_requested ?? null,
    annual_qty: lineBy.get(i.id)?.annual_qty ?? null,
    last_po: lastPo.get(i.id) ?? null,
  }));
}

export async function getItem(code: string): Promise<{ item: ItemRow; history: PoRow[] } | null> {
  const res = await db().from("items").select("*").eq("buyer_item_code", code).maybeSingle();
  if (res.error) throw new Error(res.error.message);
  if (!res.data) return null;
  const item = res.data as Item;
  const [line, pos] = await Promise.all([
    db().from("rfx_lines").select("uom_requested, annual_qty").eq("item_id", item.id).maybeSingle(),
    db().from("baseline_prices").select("vendor_name, unit_price_inr, uom, qty, po_date, po_number").eq("item_id", item.id).order("po_date"),
  ]);
  const history = (pos.data ?? []) as PoRow[];
  return {
    item: { ...item, rfx_uom: line.data?.uom_requested ?? null, annual_qty: line.data?.annual_qty ?? null, last_po: history.at(-1) ?? null },
    history,
  };
}
