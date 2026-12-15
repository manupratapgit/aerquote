/**
 * Buyer: a vendor's file, by vendor_files id, shown in the browser (inline) or downloaded (?download=1). Images and PDFs
 * preview in place; other types download. Behind the demo password gate like every buyer route.
 */
import { db } from "@/lib/server/db";

export const dynamic = "force-dynamic";

const TYPES: Record<string, string> = { pdf: "application/pdf", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif", txt: "text/plain; charset=utf-8" };

export async function GET(req: Request, { params }: { params: Promise<{ fileId: string }> }) {
  const { fileId } = await params;
  const f = (await db().from("vendor_files").select("file_name, mime, storage_path").eq("id", fileId).maybeSingle()).data;
  if (!f) return new Response("File not found", { status: 404 });
  const dl = await db().storage.from("vendor-files").download(f.storage_path);
  if (dl.error || !dl.data) return new Response("File not found in storage", { status: 404 });
  const ext = f.file_name.split(".").pop()?.toLowerCase() ?? "";
  const type = TYPES[ext] ?? f.mime ?? "application/octet-stream";
  const inline = !new URL(req.url).searchParams.get("download") && (type.startsWith("image/") || type === "application/pdf" || type.startsWith("text/"));
  return new Response(dl.data, {
    headers: {
      "Content-Type": type,
      "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="${f.file_name.replace(/"/g, "")}"`,
      "Cache-Control": "private, max-age=300",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
