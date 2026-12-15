/**
 * Which vendors an RFQ was sent to. A Studio RFQ stores the buyer's choice in rfx.terms.invited_vendor_ids; the seeded
 * demo RFQ lists V1 to V5. With no list (older data), every vendor counts as invited. Used wherever an RFQ's vendors are listed or counted, and by
 * AerSell, which refuses a vendor that was not invited.
 */
import { db } from "./db";
import { invitedFrom, onlyInvited } from "@/lib/rfx/invited";

export { invitedFrom, onlyInvited };

export async function invitedVendorIds(rfxId: string): Promise<Set<string> | null> {
  const r = await db().from("rfx").select("terms").eq("id", rfxId).maybeSingle();
  return invitedFrom(r.data?.terms);
}

/**
 * For vendor-facing code: was this vendor invited to this RFQ? Answers with counts only, so other vendors' ids are
 * never loaded into a vendor's page.
 */
export async function isInvited(rfxId: string, vendorId: string): Promise<boolean> {
  const listed = await db().from("rfx").select("id", { count: "exact", head: true }).eq("id", rfxId).not("terms->invited_vendor_ids", "is", null);
  if (!listed.count) return true; // no list: sent to every vendor
  const mine = await db().from("rfx").select("id", { count: "exact", head: true }).eq("id", rfxId).contains("terms", { invited_vendor_ids: [vendorId] });
  return (mine.count ?? 0) > 0;
}
