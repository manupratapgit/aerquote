import "server-only";
import { db } from "@/lib/server/db";

/** This vendor's letter on the RFQ's approved award, if one was issued. */
export async function vendorLetter(rfxId: string, vendorId: string) {
  const award = (await db().from("awards").select("id").eq("rfx_id", rfxId).eq("status", "approved").order("approved_at", { ascending: false }).limit(1).maybeSingle()).data;
  if (!award) return null;
  return (await db().from("award_letters").select("id, kind, storage_path, sent_at, viewed_at, acknowledged_at, acknowledged_by_name").eq("award_id", award.id).eq("vendor_id", vendorId).maybeSingle()).data;
}
