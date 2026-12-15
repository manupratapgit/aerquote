/**
 * Free checks on a file's bytes before any model call. A file that cannot be a readable quote is stopped here
 * with a message the buyer can act on, and costs no tokens. Thresholds for photos were set against the demo's
 * phone photo (sharpness 35.5) and degraded copies (blurred 3.0, dark mean 10.7, blank stdev 0).
 */
import sharp from "sharp";

export const MAX_BYTES = 20 * 1024 * 1024;
export const ACCEPTED = "PDF, Excel (.xlsx), Word (.docx), a photo (JPG, PNG, WEBP) or email text (.txt, .eml)";

export type Precheck = { ok: true; note?: string } | { ok: false; status: "failed" | "needs_review"; error: string };

const TEXT_EXT = /\.(txt|eml|csv|md)$/i;
const KNOWN = /\.(pdf|xlsx|xls|docx|jpe?g|png|webp|heic|txt|eml|csv|md)$/i;

/** Mostly printable characters: a text file and not a binary with a .txt name. */
export function looksLikeText(bytes: Buffer): boolean {
  const s = bytes.subarray(0, 4096);
  if (!s.length) return false;
  let bad = 0;
  for (const b of s) if (b === 0 || (b < 9) || (b > 13 && b < 32)) bad++;
  return bad / s.length < 0.02;
}

export interface PhotoStats { width: number; height: number; mean: number; sd: number; sharpness: number }

export async function photoStats(bytes: Buffer): Promise<PhotoStats> {
  const meta = await sharp(bytes).metadata();
  const g = await sharp(bytes).rotate().resize({ width: 1000, height: 1000, fit: "inside" }).greyscale().png().toBuffer();
  const st = (await sharp(g).stats()).channels[0];
  const lap = await sharp(g).convolve({ width: 3, height: 3, kernel: [0, 1, 0, 1, -4, 1, 0, 1, 0], offset: 128 }).png().toBuffer();
  const ls = (await sharp(lap).stats()).channels[0];
  return { width: meta.width ?? 0, height: meta.height ?? 0, mean: st.mean, sd: st.stdev, sharpness: ls.stdev };
}

export function judgePhoto(p: PhotoStats): Precheck {
  const ask = "Ask the vendor for a clearer photo or the original file.";
  if (Math.max(p.width, p.height) < 400) return { ok: false, status: "needs_review", error: `The photo is too small to read (${p.width} x ${p.height} px). ${ask}` };
  if (p.mean < 25) return { ok: false, status: "needs_review", error: `The photo is too dark to read. ${ask}` };
  if (p.sd < 6) return { ok: false, status: "needs_review", error: `The photo is blank or almost uniform: there is no readable text. ${ask}` };
  if (p.mean > 245 && p.sd < 15) return { ok: false, status: "needs_review", error: `The photo is overexposed: the text is washed out. ${ask}` };
  if (p.sharpness < 5) return { ok: false, status: "needs_review", error: `The photo is too blurred to read digits reliably. ${ask}` };
  return { ok: true };
}

export async function precheck(bytes: Buffer, fileName: string, mime: string | null): Promise<Precheck> {
  const n = fileName.toLowerCase();
  if (bytes.length === 0) return { ok: false, status: "failed", error: "The file is empty (0 bytes). Ask the vendor to send it again." };
  if (bytes.length > MAX_BYTES) return { ok: false, status: "failed", error: `The file is ${(bytes.length / 1048576).toFixed(1)} MB; the limit is 20 MB. Ask for a smaller export.` };
  if (n.endsWith(".xls")) return { ok: false, status: "failed", error: "Old Excel format (.xls) is not supported. Ask for .xlsx or PDF." };
  if (n.endsWith(".doc")) return { ok: false, status: "failed", error: "Old Word format (.doc) is not supported. Ask for .docx or PDF." };
  const isText = TEXT_EXT.test(n) || (!KNOWN.test(n) && (mime?.startsWith("text/") ?? false));
  if (!KNOWN.test(n) && !isText) return { ok: false, status: "failed", error: `This file type is not supported. Send ${ACCEPTED}.` };

  if (n.endsWith(".pdf") || mime === "application/pdf") {
    if (bytes.subarray(0, 1024).indexOf("%PDF") < 0) return { ok: false, status: "failed", error: "This is not a valid PDF (the file header is missing). It may be damaged or renamed." };
    const head = bytes.toString("latin1");
    if (/\/Encrypt\b/.test(head)) return { ok: false, status: "failed", error: "The PDF is password protected. Ask the vendor for an unprotected copy." };
    const pages = (head.match(/\/Type\s*\/Page(?!s)/g) ?? []).length;
    if (pages > 100) return { ok: false, status: "failed", error: `The PDF has about ${pages} pages; quotes above 100 pages are not read automatically. Ask for the price schedule only.` };
    return { ok: true };
  }
  if (/\.(xlsx|docx)$/.test(n)) {
    if (bytes.subarray(0, 2).toString("latin1") !== "PK") return { ok: false, status: "failed", error: `This is not a valid ${n.endsWith(".xlsx") ? "Excel" : "Word"} file. It may be damaged, password protected or renamed.` };
    return { ok: true };
  }
  if (/\.(jpe?g|png|webp|heic)$/.test(n) || mime?.startsWith("image/")) {
    let st: PhotoStats;
    try {
      st = await photoStats(bytes);
    } catch {
      return { ok: false, status: "failed", error: "The image could not be opened. It may be damaged or in an unsupported format." };
    }
    return judgePhoto(st);
  }
  if (!looksLikeText(bytes)) return { ok: false, status: "failed", error: `This file does not contain readable text. Send ${ACCEPTED}.` };
  if (bytes.toString("utf8").trim().length < 20) return { ok: false, status: "needs_review", error: "The message is too short to contain a quote." };
  return { ok: true };
}
