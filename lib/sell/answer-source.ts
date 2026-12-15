/** Where a questionnaire answer came from, as the buyer sees it. Pure. */
import { formatDayIST } from "@/lib/format";

export type FileInfo = { channel: string; received_at: string; file_name: string };
const MESSAGE = /\.(txt|eml)$/i;

/**
 * Where an answer came from: the vendor's profile (confirmed on AerSell), the AerSell form, an email or WhatsApp
 * message, or a document (a quote file, attached or uploaded).
 */
export function answerSource(source: Record<string, unknown> | null | undefined, files: Map<string, FileInfo>): { kind: "profile" | "aersell" | "email" | "whatsapp" | "document"; label: string; at: string; title: string } | null {
  if (!source) return null;
  if (source.kind === "aersell") {
    const fp = source.from_profile as { valid_until?: string | null } | undefined;
    if (fp) return { kind: "profile", label: "Vendor profile", at: String(source.at), title: `A company answer from the vendor's profile${fp.valid_until ? `, valid till ${formatDayIST(fp.valid_until)}` : ""}, confirmed by the vendor on AerSell` };
    const cf = (source.confirmed_from as { vendor_file_id?: string } | null | undefined)?.vendor_file_id;
    const f = cf ? files.get(cf) : null;
    return { kind: "aersell", label: "AerSell form", at: String(source.at), title: f ? `Confirmed by the vendor on AerSell, from ${f.file_name}` : "Submitted by the vendor on AerSell" };
  }
  const f = files.get(String(source.vendor_file_id ?? ""));
  if (!f) return null;
  if (MESSAGE.test(f.file_name)) return f.channel === "whatsapp" ? { kind: "whatsapp", label: "WhatsApp", at: f.received_at, title: f.file_name } : { kind: "email", label: "Email", at: f.received_at, title: f.file_name };
  return { kind: "document", label: "Document", at: f.received_at, title: `${f.file_name}${f.channel === "upload" ? " (uploaded by buyer)" : ""}` };
}
