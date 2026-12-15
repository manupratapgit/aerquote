"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/server/db";
import { storeAndIngest } from "@/lib/ingest/store";
import { friendlyError } from "@/lib/llm/errors";

/** Pre-check messages are written for the buyer ("ask the vendor..."); say it to the vendor directly. */
const forVendor = (m: string) => m.replace(/Ask the vendor for /gi, "Please send ").replace(/Ask the vendor to /gi, "Please ").replace(/Ask for /g, "Please send ").replace(/Check the file, or ask the vendor\./gi, "").trim();

/**
 * A vendor replies through their magic link. The token is the only credential: it identifies one vendor, and the
 * reply is filed under that vendor only. What the vendor is told never includes buyer-side analysis.
 */
export async function sellerReply(token: string, rfqCode: string, form: FormData): Promise<{ ok: boolean; message: string }> {
  const vendor = (await db().from("vendors").select("id, name").eq("sell_token", token).maybeSingle()).data;
  const rfx = (await db().from("rfx").select("id, status").eq("code", rfqCode).maybeSingle()).data;
  if (!vendor || !rfx) return { ok: false, message: "This link is not valid any more. Ask the buyer for a new one." };
  if (rfx.status === "awarded") return { ok: false, message: "This RFQ has been awarded; replies are closed." };
  const text = String(form.get("text") ?? "").trim();
  const file = form.get("file");
  const hasFile = file instanceof File && file.size > 0;
  if (!text && !hasFile) return { ok: false, message: "Type a reply or attach a file." };
  const draft = (await db().from("clarification_drafts").select("id").eq("rfx_id", rfx.id).eq("vendor_id", vendor.id).eq("status", "sent_stub").order("sent_at", { ascending: false }).limit(1).maybeSingle()).data;
  const parts = [
    ...(hasFile ? [{ bytes: Buffer.from(await (file as File).arrayBuffer()), fileName: (file as File).name, mime: (file as File).type || null }] : []),
    ...(text ? [{ bytes: Buffer.from(text + "\n", "utf8"), fileName: "aersell_reply.txt", mime: "text/plain" }] : []),
  ];
  const notes: string[] = [];
  for (const p of parts) {
    try {
      const r = await storeAndIngest(db(), { rfxId: rfx.id, vendorId: vendor.id, ...p, channel: "aersell", draftId: draft?.id ?? null, actor: "vendor" });
      if (!r.ok) return { ok: false, message: r.error };
      // A file we could not open is the vendor's to fix, so they see why. Anything else is the buyer's business.
      if (r.result.status === "failed" || /photo|empty|not supported|password|not a valid|readable text|too short/i.test(r.result.error ?? "")) notes.push(`${p.fileName}: ${forVendor(r.result.error ?? "it could not be read")}`);
    } catch (e) {
      notes.push(`${p.fileName}: received, it will be read shortly (${friendlyError(e).kind === "down" ? "reading service busy" : "queued"}).`);
    }
  }
  revalidatePath(`/rfq/${rfqCode}`, "layout");
  return notes.length
    ? { ok: false, message: `Received, but there is a problem: ${notes.join(" ")}` }
    : { ok: true, message: `Thank you. Your reply has reached ${parts.length === 1 ? "the buyer" : "the buyer (text and file)"}. You will hear back only if something else is needed.` };
}
