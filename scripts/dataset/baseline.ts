/** 4 quarters of PO history per item. Prices drift up quarter over quarter; the latest PO equals catalog last_po_price. */
import { CATALOG, type CatalogItem } from "./catalog";
import { V5_LAST_PO_LINES, r2 } from "./quotes";

export interface BaselinePO {
  item_code: string;
  vendor_name: string;
  unit_price_inr: number; // per RFx UoM, ex-GST
  uom: string;
  qty: number; // in RFx UoM
  po_date: string;
  po_number: string;
  quarter: string; // e.g. "FY27 Q3"
}

export const QUARTERS = [
  { label: "FY26 Q4", date: "2026-02-12", drift: 1 / 1.045 },
  { label: "FY27 Q1", date: "2026-05-14", drift: 1 / 1.03 },
  { label: "FY27 Q2", date: "2026-08-11", drift: 1 / 1.015 },
  { label: "FY27 Q3", date: "2026-11-06", drift: 1 },
];

function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967295;
}

function vendorFor(item: CatalogItem, qi: number): string {
  if (V5_LAST_PO_LINES.includes(item.code)) return qi >= 2 ? "Shree Ganesh Hardware" : "Kaveri Industrial Supplies";
  if (["NAC-BRG-0103", "NAC-BRG-0104", "NAC-BRG-0106"].includes(item.code)) return qi % 2 === 0 ? "Kaveri Industrial Supplies" : "Prakash Bearings & Transmission";
  if (["NAC-LUB-0403", "NAC-LUB-0404"].includes(item.code)) return qi === 1 ? "Kaveri Industrial Supplies" : "Metro Industrial Traders";
  // older quarters only, so every line's last PO (price and vendor) is unchanged: V3 and V4 have some history too
  if (["NAC-ELE-0301", "NAC-ELE-0302", "NAC-ELE-0303"].includes(item.code) && qi === 0) return "Lionsgate Trading FZE";
  if (["NAC-BRG-0101", "NAC-BRG-0102", "NAC-ELE-0305"].includes(item.code) && qi === 1) return "Deccan Tools & Safety";
  return "Kaveri Industrial Supplies";
}

export function buildBaseline(): BaselinePO[] {
  const out: BaselinePO[] = [];
  let n = 4100;
  CATALOG.forEach((item) => {
    QUARTERS.forEach((q, qi) => {
      const perRfx = item.last_po_price * item.rfx_pack_qty * q.drift;
      const price = perRfx >= 100 ? Math.round(perRfx) : r2(perRfx);
      const qty = Math.max(1, Math.round((item.annual_qty / 4) * (0.85 + 0.3 * hash(`${item.code}:${qi}`))));
      out.push({
        item_code: item.code,
        vendor_name: vendorFor(item, qi),
        unit_price_inr: qi === 3 ? r2(item.last_po_price * item.rfx_pack_qty) : price,
        uom: item.rfx_uom,
        qty,
        po_date: q.date,
        po_number: `NAC/PO/${q.label.replace(" ", "-")}/${n++}`,
        quarter: q.label,
      });
    });
  });
  return out;
}
