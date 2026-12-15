import * as XLSX from "xlsx";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";

/** Item master columns accepted in an import (CSV or the first Excel sheet). Extra columns are ignored. */
export const ItemRow = z.object({
  buyer_item_code: z.string().min(1),
  description: z.string().min(1),
  category: z.string().min(1),
  uom_base: z.string().min(1),
  manufacturer: z.string().optional(),
  mpn: z.string().optional(),
  hsn: z.string().optional(),
  gst_rate: z.coerce.number().min(0).max(28).optional(),
});
export type ItemRow = z.infer<typeof ItemRow>;
export const ITEM_REQUIRED = ["buyer_item_code", "description", "category", "uom_base"] as const;

/** Minimal RFC 4180 parser: quoted fields, escaped quotes, commas and newlines inside quotes. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const endField = () => {
    row.push(field);
    field = "";
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") endField();
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      endField();
      rows.push(row);
      row = [];
    } else field += c;
  }
  if (field || row.length) {
    endField();
    rows.push(row);
  }
  return rows.filter((r) => r.some((f) => f.trim() !== ""));
}

/** A table file as rows of text cells: CSV, or the first sheet of an Excel workbook. Blank rows dropped. */
export async function readTable(file: File): Promise<string[][]> {
  if (/\.xlsx?$/i.test(file.name)) {
    const wb = XLSX.read(Buffer.from(await file.arrayBuffer()));
    const rows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: false, defval: "" }) as unknown[][];
    return rows.map((r) => r.map((c) => String(c ?? ""))).filter((r) => r.some((f) => f.trim() !== ""));
  }
  return parseCsv(await file.text());
}

/** Header row to lower-case keys (spaces as _); each body row to an object keyed by them. */
export function asObjects(rows: string[][]): { cols: string[]; objs: Record<string, string | undefined>[] } {
  const [header = [], ...body] = rows;
  const cols = header.map((h) => h.trim().toLowerCase().replace(/\s+/g, "_"));
  return { cols, objs: body.map((r) => Object.fromEntries(cols.map((c, i) => [c, r[i]?.trim() || undefined]))) };
}

/** Validates item rows; returns the good ones and one message per bad row (row numbers as in the file). */
export function validateItems(objs: Record<string, string | undefined>[]): { good: ItemRow[]; errors: string[] } {
  const good: ItemRow[] = [];
  const errors: string[] = [];
  objs.forEach((obj, idx) => {
    const parsed = ItemRow.safeParse(obj);
    if (parsed.success) good.push(parsed.data);
    else errors.push(`Row ${idx + 2}: ${parsed.error.issues.map((i) => `${i.path.join(".")} ${obj[String(i.path[0])] === undefined ? "is required" : "is not valid"}`).join("; ")}.`);
  });
  return { good, errors };
}

/** A generic category icon (never a product photo); null when no icon fits the category. */
export function genericImage(category: string): string | null {
  const c = category.toLowerCase();
  if (/bearing|transmission|belt|pulley/.test(c)) return "/catalog/generic/bearing.svg";
  if (/electric|switchgear|cable/.test(c)) return "/catalog/generic/breaker.svg";
  if (/fastener|bolt|screw|nut/.test(c)) return "/catalog/generic/bolt.svg";
  if (/lubric|oil|grease/.test(c)) return "/catalog/generic/oilcan.svg";
  if (/safety|ppe/.test(c)) return "/catalog/generic/ppe.svg";
  return null;
}

/** Adds or updates items by buyer code. Imported MPNs are unverified until a buyer checks them against a public source. */
export async function upsertItems(db: SupabaseClient, good: ItemRow[]): Promise<string | null> {
  if (!good.length) return null;
  const res = await db.from("items").upsert(good.map((g) => ({ ...g, mpn_verified: false, image_source: "generic", image_path: genericImage(g.category) })), { onConflict: "buyer_item_code" });
  return res.error?.message ?? null;
}
