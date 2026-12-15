"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/server/db";
import { asObjects, ITEM_REQUIRED, readTable, upsertItems, validateItems } from "@/lib/items/import";

export interface ImportResult { ok: boolean; imported: number; errors: string[] }

export async function importItemsCsv(_: ImportResult | null, form: FormData): Promise<ImportResult> {
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) return { ok: false, imported: 0, errors: ["Choose a CSV or Excel file first."] };
  if (file.size > 1_000_000) return { ok: false, imported: 0, errors: ["File is over 1 MB."] };

  const rows = await readTable(file);
  if (!rows.length) return { ok: false, imported: 0, errors: ["The file is empty."] };
  const { cols, objs } = asObjects(rows);
  const missing = ITEM_REQUIRED.filter((c) => !cols.includes(c));
  if (missing.length) return { ok: false, imported: 0, errors: [`Missing columns: ${missing.join(", ")}`] };

  const { good, errors } = validateItems(objs);
  const dbErr = await upsertItems(db(), good);
  if (dbErr) return { ok: false, imported: 0, errors: [dbErr] };
  if (good.length) revalidatePath("/items");
  return { ok: errors.length === 0, imported: good.length, errors: errors.slice(0, 5) };
}
