/**
 * Turns a vendor file into Claude content blocks. Pure functions of the bytes, so the same file always
 * yields the same prompt (and the same cache key upstream).
 *  - xlsx: compact grid with cell addresses and merged ranges, per sheet
 *  - docx: numbered paragraphs [P0], [P1], ...  (the source drawer uses the same splitter)
 *  - email / text: numbered lines [L1], [L2], ...
 *  - pdf: document block
 *  - image: downscaled to 1600 px on the long side, JPEG
 */
import * as XLSX from "xlsx";
import mammoth from "mammoth";
import sharp from "sharp";
import type Anthropic from "@anthropic-ai/sdk";

type Block = Anthropic.Beta.Messages.BetaContentBlockParam;
export type FileKind = "xlsx" | "pdf" | "docx" | "image" | "email";

export function kindOf(fileName: string, mime: string | null): FileKind {
  const n = fileName.toLowerCase();
  if (n.endsWith(".xlsx") || n.endsWith(".xls") || mime?.includes("spreadsheet")) return "xlsx";
  if (n.endsWith(".pdf") || mime === "application/pdf") return "pdf";
  if (n.endsWith(".docx") || mime?.includes("wordprocessingml")) return "docx";
  if (/\.(jpe?g|png|webp|heic)$/.test(n) || mime?.startsWith("image/")) return "image";
  return "email";
}

export function xlsxToGrid(bytes: Buffer): string {
  const wb = XLSX.read(bytes, { type: "buffer" });
  const out: string[] = [];
  for (const name of wb.SheetNames) {
    const ws = wb.Sheets[name];
    out.push(`=== Sheet "${name}" ===`);
    const merges = (ws["!merges"] ?? []).map((m) => XLSX.utils.encode_range(m));
    if (merges.length) out.push(`Merged: ${merges.join(", ")}`);
    const ref = ws["!ref"];
    if (!ref) continue;
    const range = XLSX.utils.decode_range(ref);
    for (let r = range.s.r; r <= range.e.r; r++) {
      const cells: string[] = [];
      for (let c = range.s.c; c <= range.e.c; c++) {
        const addr = XLSX.utils.encode_cell({ r, c });
        const cell = ws[addr];
        if (!cell || cell.v === undefined || cell.v === null || cell.v === "") continue;
        cells.push(`${addr}=${String(cell.w ?? cell.v).replace(/\s+/g, " ").trim()}`);
      }
      if (cells.length) out.push(`R${r + 1}: ${cells.join(" | ")}`);
    }
  }
  return out.join("\n");
}

/** Paragraph splitter shared with the source drawer: index i here is [P i] in the prompt. */
export async function docxParagraphs(bytes: Buffer): Promise<string[]> {
  const { value } = await mammoth.extractRawText({ buffer: bytes });
  return value
    .split(/\n+/)
    .map((p) => p.trim())
    .filter(Boolean);
}

export function emailLines(text: string): string[] {
  return text.replace(/\r\n/g, "\n").split("\n");
}

export async function downscaleImage(bytes: Buffer): Promise<Buffer> {
  return sharp(bytes).rotate().resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 85 }).toBuffer();
}

export async function toBlocks(bytes: Buffer, fileName: string, mime: string | null): Promise<{ kind: FileKind; blocks: Block[] }> {
  const kind = kindOf(fileName, mime);
  const label = `Vendor file: ${fileName} (${kind})`;
  switch (kind) {
    case "xlsx":
      return { kind, blocks: [{ type: "text", text: `${label}\nCells are listed as ADDRESS=value per row.\n\n${xlsxToGrid(bytes)}` }] };
    case "docx": {
      const paras = await docxParagraphs(bytes);
      return { kind, blocks: [{ type: "text", text: `${label}\n\n${paras.map((p, i) => `[P${i}] ${p}`).join("\n")}` }] };
    }
    case "email": {
      const lines = emailLines(bytes.toString("utf8"));
      return { kind, blocks: [{ type: "text", text: `${label}\n\n${lines.map((l, i) => `[L${i + 1}] ${l}`).join("\n")}` }] };
    }
    case "pdf":
      return {
        kind,
        blocks: [
          { type: "document", source: { type: "base64", media_type: "application/pdf", data: bytes.toString("base64") } },
          { type: "text", text: label },
        ],
      };
    case "image": {
      const small = await downscaleImage(bytes);
      return {
        kind,
        blocks: [
          { type: "image", source: { type: "base64", media_type: "image/jpeg", data: small.toString("base64") } },
          { type: "text", text: `${label}. This is a photo: apply the rules for unclear digits and handwritten corrections.` },
        ],
      };
    }
  }
}
