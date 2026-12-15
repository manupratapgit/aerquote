/**
 * Which vendors an RFQ was sent to. A Studio RFQ stores the buyer's choice in rfx.terms.invited_vendor_ids; the seeded
 * demo RFQ has no list and was sent to every vendor. Used wherever an RFQ's vendors are listed or counted, and by
 * AerSell, which refuses a vendor that was not invited.
 */
import { db } from "./db";

export function invitedFrom(terms: unknown): Set<string> | null {
  const ids = (terms as { invited_vendor_ids?: unknown } | null)?.invited_vendor_ids;
  return Array.isArray(ids) ? new Set(ids.filter((x): x is string => typeof x === "string")) : null;
}

export async function invitedVendorIds(rfxId: string): Promise<Set<string> | null> {
  const r = await db().from("rfx").select("terms").eq("id", rfxId).maybeSingle();
  return invitedFrom(r.data?.terms);
}

/** Keeps only invited vendors; with no list, keeps everyone. */
export function onlyInvited<T extends { id: string }>(vendors: T[], invited: Set<string> | null): T[] {
  return invited ? vendors.filter((v) => invited.has(v.id)) : vendors;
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
