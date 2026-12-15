/**
 * Pre-written vendor answers in data/demo/replies/ (npm run dataset:replies). Read only when the buyer asks for a
 * sample in "Simulate vendor reply"; never loaded into the inbox on their own.
 */
import fs from "node:fs";
import path from "node:path";

const DIR = path.join(process.cwd(), "data/demo/replies");
const MIME: Record<string, string> = { ".txt": "text/plain", ".pdf": "application/pdf", ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", ".jpg": "image/jpeg", ".png": "image/png" };

export interface SampleReply {
  file: string;
  vendor: string; // short code
  kind: "text" | "file";
}

export function listSampleReplies(): SampleReply[] {
  if (!fs.existsSync(DIR)) return [];
  return fs
    .readdirSync(DIR)
    .filter((f) => /^V\d+_reply_v\d+\.[a-z]+$/i.test(f) && MIME[path.extname(f).toLowerCase()])
    .sort()
    .map((file) => ({ file, vendor: file.split("_")[0], kind: file.endsWith(".txt") ? "text" : "file" }));
}

/** Only files from the list above can be read; the name never becomes a path on its own. */
export function readSampleReply(file: string): { bytes: Buffer; mime: string } | null {
  const s = listSampleReplies().find((x) => x.file === file);
  if (!s) return null;
  return { bytes: fs.readFileSync(path.join(DIR, s.file)), mime: MIME[path.extname(s.file).toLowerCase()] };
}
