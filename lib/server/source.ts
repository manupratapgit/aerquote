import "server-only";
/**
 * Source context for the cell drawer: shows the exact place in the vendor's file that a value came from.
 * Reads the stored file; no LLM. Same splitters as ingestion, so indexes line up with what the model saw.
 */
import * as XLSX from "xlsx";
import { db } from "./db";
import { docxParagraphs, emailLines, kindOf } from "@/lib/ingest/parse";

export interface SourcePointer {
  kind: "xlsx" | "pdf" | "docx" | "image" | "email";
  quote: string | null;
  sheet?: string | null;
  cell?: string | null;
  page?: number | null;
  paragraph_index?: number | null;
  line_index?: number | null;
  region_hint?: string | null;
}

export type SourceView =
  | { kind: "xlsx"; file: string; sheet: string; cell: string; row: { addr: string; value: string; hit: boolean }[]; header: string[] }
  | { kind: "docx"; file: string; paragraphs: { index: number; text: string; hit: boolean }[]; quote: string | null }
  | { kind: "email"; file: string; lines: { n: number; text: string; hit: boolean }[]; quote: string | null }
  | { kind: "image"; file: string; url: string | null; quote: string | null; region: string | null }
  | { kind: "pdf"; file: string; url: string | null; page: number | null; quote: string | null }
  | { kind: "none"; file: string; quote: string | null };

const fileCache = new Map<string, Buffer>();
async function bytes(path: string): Promise<Buffer | null> {
  if (fileCache.has(path)) return fileCache.get(path)!;
  const dl = await db().storage.from("vendor-files").download(path);
  if (dl.error || !dl.data) return null;
  const b = Buffer.from(await dl.data.arrayBuffer());
  if (fileCache.size > 20) fileCache.clear();
  fileCache.set(path, b);
  return b;
}

async function signed(path: string) {
  const r = await db().storage.from("vendor-files").createSignedUrl(path, 600);
  return r.data?.signedUrl ?? null;
}

export async function sourceView(file: { file_name: string; mime: string | null; storage_path: string }, src: SourcePointer): Promise<SourceView> {
  const kind = src.kind ?? kindOf(file.file_name, file.mime);
  const f = file.file_name;
  try {
    if (kind === "image") return { kind, file: f, url: await signed(file.storage_path), quote: src.quote, region: src.region_hint ?? null };
    if (kind === "pdf") return { kind, file: f, url: await signed(file.storage_path), page: src.page ?? null, quote: src.quote };
    const b = await bytes(file.storage_path);
    if (!b) return { kind: "none", file: f, quote: src.quote };
    if (kind === "xlsx" && src.sheet && src.cell) {
      const wb = XLSX.read(b, { type: "buffer" });
      const ws = wb.Sheets[src.sheet];
      if (!ws?.["!ref"]) return { kind: "none", file: f, quote: src.quote };
      const range = XLSX.utils.decode_range(ws["!ref"]);
      const at = XLSX.utils.decode_cell(src.cell);
      const val = (r: number, c: number) => {
        const cell = ws[XLSX.utils.encode_cell({ r, c })];
        return cell ? String(cell.w ?? cell.v ?? "").trim() : "";
      };
      // nearest row above that looks like a header (mostly text, 3+ cells)
      let header: string[] = [];
      for (let r = at.r - 1; r >= range.s.r; r--) {
        const vals = Array.from({ length: range.e.c - range.s.c + 1 }, (_, i) => val(r, range.s.c + i));
        const filled = vals.filter(Boolean);
        if (filled.length >= 3 && filled.every((v) => isNaN(Number(v.replace(/,/g, ""))))) {
          header = vals;
          break;
        }
      }
      const row = Array.from({ length: range.e.c - range.s.c + 1 }, (_, i) => {
        const c = range.s.c + i;
        return { addr: XLSX.utils.encode_cell({ r: at.r, c }), value: val(at.r, c), hit: c === at.c };
      });
      return { kind, file: f, sheet: src.sheet, cell: src.cell, row, header };
    }
    if (kind === "docx") {
      const ps = await docxParagraphs(b);
      const i = src.paragraph_index ?? ps.findIndex((p) => src.quote && p.includes(src.quote));
      const lo = Math.max(0, (i ?? 0) - 1), hi = Math.min(ps.length, (i ?? 0) + 2);
      return { kind, file: f, quote: src.quote, paragraphs: ps.slice(lo, hi).map((t, k) => ({ index: lo + k, text: t, hit: lo + k === i })) };
    }
    if (kind === "email") {
      const ls = emailLines(b.toString("utf8"));
      let n = src.line_index ?? 0;
      if (src.quote && !(ls[n - 1] ?? "").includes(src.quote.slice(0, 20))) {
        const found = ls.findIndex((l) => l.includes(src.quote!.slice(0, 20)));
        if (found >= 0) n = found + 1;
      }
      const lo = Math.max(1, n - 2), hi = Math.min(ls.length, n + 2);
      const lines = [];
      for (let k = lo; k <= hi; k++) lines.push({ n: k, text: ls[k - 1], hit: k === n });
      return { kind, file: f, quote: src.quote, lines };
    }
  } catch {
    // fall through: show the quote alone
  }
  return { kind: "none", file: f, quote: src.quote };
}
