"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import * as XLSX from "xlsx";
import { db } from "@/lib/server/db";

const Row = z.object({
  buyer_item_code: z.string().min(1),
  description: z.string().min(1),
  category: z.string().min(1),
  uom_base: z.string().min(1),
  manufacturer: z.string().optional(),
  mpn: z.string().optional(),
  hsn: z.string().optional(),
  gst_rate: z.coerce.number().min(0).max(28).optional(),
});

/** Minimal RFC 4180 parser: quoted fields, escaped quotes, commas and newlines inside quotes. */
function parseCsv(text: string): string[][] {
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

export interface ImportResult { ok: boolean; imported: number; errors: string[] }

export async function importItemsCsv(_: ImportResult | null, form: FormData): Promise<ImportResult> {
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) return { ok: false, imported: 0, errors: ["Choose a CSV or Excel file first."] };
  if (file.size > 1_000_000) return { ok: false, imported: 0, errors: ["File is over 1 MB."] };

  // Excel: the first sheet, read as text cells; CSV otherwise
  const rows = /\.xlsx?$/i.test(file.name)
    ? ((wb) => XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: false, defval: "" }) as unknown[][])(XLSX.read(Buffer.from(await file.arrayBuffer())))
        .map((r) => r.map((c) => String(c ?? ""))).filter((r) => r.some((f) => f.trim() !== ""))
    : parseCsv(await file.text());
  const [header, ...body] = rows;
  if (!header) return { ok: false, imported: 0, errors: ["The file is empty."] };
  const cols = header.map((h) => h.trim().toLowerCase());
  const missing = ["buyer_item_code", "description", "category", "uom_base"].filter((c) => !cols.includes(c));
  if (missing.length) return { ok: false, imported: 0, errors: [`Missing columns: ${missing.join(", ")}`] };

  const good: z.infer<typeof Row>[] = [];
  const errors: string[] = [];
  body.forEach((r, idx) => {
    const obj = Object.fromEntries(cols.map((c, i) => [c, r[i]?.trim() || undefined]));
    const parsed = Row.safeParse(obj);
    if (parsed.success) good.push(parsed.data);
    else
      errors.push(
        `Row ${idx + 2}: ${parsed.error.issues
          .map((i) => `${i.path.join(".")} ${obj[String(i.path[0])] === undefined ? "is required" : "is not valid"}`)
          .join("; ")}.`,
      );
  });
  if (good.length) {
    const res = await db()
      .from("items")
      .upsert(
        // imported MPNs are unverified until a buyer checks them against a public source
        good.map((g) => ({ ...g, mpn_verified: false, image_source: "generic" })),
        { onConflict: "buyer_item_code" },
      );
    if (res.error) return { ok: false, imported: 0, errors: [res.error.message] };
    revalidatePath("/items");
  }
  return { ok: errors.length === 0, imported: good.length, errors: errors.slice(0, 5) };
}
