/** Where in a vendor file a value was read, in words, and the reference "View source" needs. Pure. */
import type { SourceRef } from "@/lib/inbox/excerpt";

export type StoredSource = {
  kind: string;
  sheet?: string | null;
  cell?: string | null;
  page?: number | null;
  paragraph_index?: number | null;
  line_index?: number | null;
  region_hint?: string | null;
  quote?: string | null;
};

export function where(s: StoredSource) {
  switch (s.kind) {
    case "xlsx":
      return `${s.sheet ?? "sheet"}${s.cell ? ` ${s.cell}` : ""}`;
    case "pdf":
      return `page ${s.page ?? "?"}`;
    case "docx":
      return `paragraph ${s.paragraph_index ?? "?"}`;
    case "email":
      return `line ${s.line_index ?? "?"}`;
    default:
      return s.region_hint ?? "photo";
  }
}

export function toSourceRef(s: StoredSource, fileId: string, fileName: string): SourceRef {
  return {
    fileId, fileName, kind: s.kind, where: where(s), quote: s.quote ?? null, sheet: s.sheet ?? null, cell: s.cell ?? null,
    page: s.page ?? null, line: s.line_index ?? null, para: s.paragraph_index ?? null, region: s.region_hint ?? null,
  };
}
