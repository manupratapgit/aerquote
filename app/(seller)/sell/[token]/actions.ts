"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/server/db";
import { isInvited } from "@/lib/server/invited";
import { submitVendorReply, type ReplyPart } from "@/lib/clarify/reply";

/** Pre-check messages are written for the buyer ("ask the vendor..."); say it to the vendor directly. */
const forVendor = (m: string) =>
  m.replace(/Ask the vendor for /gi, "Please send ").replace(/Ask the vendor to /gi, "Please ").replace(/Ask for /g, "Please send ").replace(/Check the file, or ask the vendor\./gi, "").trim();

/** A file problem the vendor can fix (format, blank photo...). Anything else (budget, mapping) stays with the buyer. */
const VENDOR_FIXABLE = /photo|empty|not supported|password|not a valid|readable text|too short|limit is|pages/i;

/**
 * A vendor replies through their link. The token is the only credential: it identifies one vendor, and the reply is
 * filed under that vendor only. The answer tells them what was received and how many of their questions are now
 * resolved; never anything about other vendors or the buyer's analysis.
 */
export async function sellerReply(token: string, rfqCode: string, form: FormData): Promise<{ ok: boolean; message: string }> {
  const vendor = (await db().from("vendors").select("id").eq("sell_token", token).maybeSingle()).data;
  const rfx = (await db().from("rfx").select("id, status").eq("code", rfqCode).maybeSingle()).data;
  if (!vendor || !rfx || !(await isInvited(rfx.id, vendor.id))) return { ok: false, message: "This link is not valid any more. Ask the buyer for a new one." };
  if (rfx.status === "awarded") return { ok: false, message: "This RFQ has been awarded; replies are closed." };
  const text = String(form.get("text") ?? "").trim();
  const file = form.get("file");
  const parts: ReplyPart[] = [];
  if (file instanceof File && file.size > 0) parts.push({ bytes: Buffer.from(await file.arrayBuffer()), fileName: file.name, mime: file.type || null });
  if (text) parts.push({ bytes: Buffer.from(text + "\n", "utf8"), fileName: "aersell_reply.txt", mime: "text/plain" });
  if (!parts.length) return { ok: false, message: "Type a reply or attach a file." };

  const out = await submitVendorReply(db(), { rfxId: rfx.id, vendorId: vendor.id, channel: "aersell", parts, actor: "vendor" });
  revalidatePath(`/rfq/${rfqCode}`, "layout");
  revalidatePath(`/sell/${token}`);
  const problems = out.parts.filter((p) => p.status !== "extracted" && VENDOR_FIXABLE.test(p.error ?? "")).map((p) => `${p.fileName}: ${forVendor(p.error!)}`);
  if (problems.length) return { ok: false, message: `Received, but there is a problem: ${problems.join(" ")}` };
  const versions = out.parts.map((p) => p.version).filter(Boolean);
  const resolved = out.resolved ? ` ${out.resolved} question${out.resolved === 1 ? " is" : "s are"} now resolved.` : "";
  const left = out.stillOpen ? ` ${out.stillOpen} still need${out.stillOpen === 1 ? "s" : ""} an answer.` : " Nothing else is needed from you right now.";
  return { ok: true, message: `Thank you. Your reply was received${versions.length ? ` as version ${versions.join(" and ")}` : ""}.${resolved}${left}` };
}
