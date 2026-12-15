/**
 * Buyer: the part of a vendor file an entry was read from, for "View source". Spreadsheets give the cells around the
 * one read; emails and text the lines around it; Word files the paragraphs around it. PDFs and images are shown by
 * the file route itself. Behind the demo password gate like every buyer route.
 */
import * as XLSX from "xlsx";
import mammoth from "mammoth";
import { db } from "@/lib/server/db";
import { cellRef, colName, findHit, windowAround, type Excerpt } from "@/lib/inbox/excerpt";

export const dynamic = "force-dynamic";

export async function GET(req: Request, { params }: { params: Promise<{ fileId: string }> }) {
  const { fileId } = await params;
  const u = new URL(req.url).searchParams;
  const f = (await db().from("vendor_files").select("file_name, storage_path").eq("id", fileId).maybeSingle()).data;
  if (!f) return Response.json({ kind: "none", message: "File not found." } satisfies Excerpt, { status: 404 });
  const dl = await db().storage.from("vendor-files").download(f.storage_path);
  if (dl.error || !dl.data) return Response.json({ kind: "none", message: "File not found in storage." } satisfies Excerpt, { status: 404 });
  const buf = Buffer.from(await dl.data.arrayBuffer());
  const ext = f.file_name.split(".").pop()?.toLowerCase() ?? "";
  const quote = u.get("quote");
  try {
    if (ext === "xlsx" || ext === "xls" || ext === "csv") {
      const wb = XLSX.read(buf, { type: "buffer" });
      const sheet = wb.SheetNames.includes(u.get("sheet") ?? "") ? u.get("sheet")! : wb.SheetNames[0];
      const ws = wb.Sheets[sheet];
      const range = XLSX.utils.decode_range(ws["!ref"] ?? "A1");
      const at = (r: number, c: number) => {
        const cell = ws[XLSX.utils.encode_cell({ r, c })] as XLSX.CellObject | undefined;
        return cell ? String(cell.w ?? cell.v ?? "") : "";
      };
      const hit = cellRef(u.get("cell"));
      const r0 = hit?.r ?? range.s.r, c0 = hit?.c ?? range.s.c;
      const [rf, rt] = windowAround(range.e.r + 1, r0, 5);
      const cf = Math.max(range.s.c, Math.min(c0 - 3, range.e.c - 7)), ct = Math.min(range.e.c, Math.max(cf + 7, c0 + 3));
      const cols = Array.from({ length: ct - cf + 1 }, (_, i) => colName(cf + i));
      const rows = Array.from({ length: rt - rf }, (_, i) => ({ n: rf + i + 1, cells: cols.map((_, j) => at(rf + i, cf + j)) }));
      return Response.json({ kind: "grid", sheet, cols, rows, hit: hit ? { r: hit.r - rf, c: hit.c - cf } : null } satisfies Excerpt);
    }
    let texts: string[] | null = null, hint: number | null = null, label = "";
    if (ext === "txt" || ext === "eml") {
      texts = buf.toString("utf8").split(/\r?\n/);
      hint = u.get("line") ? Number(u.get("line")) - 1 : null; // stored line numbers start at 1
      label = "line";
    } else if (ext === "docx") {
      texts = (await mammoth.extractRawText({ buffer: buf })).value.split(/\n+/).filter((t) => t.trim());
      hint = u.get("para") ? Number(u.get("para")) : null;
      label = "paragraph";
    }
    if (!texts) return Response.json({ kind: "none", message: "This file type is shown in the preview." } satisfies Excerpt);
    const hit = findHit(texts, quote, hint);
    const [from, to] = windowAround(texts.length, hit, 6);
    return Response.json({ kind: "lines", label, rows: texts.slice(from, to).map((text, i) => ({ n: from + i + 1, text })), hit: hit - from } satisfies Excerpt);
  } catch (e) {
    return Response.json({ kind: "none", message: `Could not open this file: ${e instanceof Error ? e.message : String(e)}` } satisfies Excerpt, { status: 500 });
  }
}
