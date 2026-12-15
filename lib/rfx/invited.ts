/** Pure helpers for an RFQ's invited vendors (rfx.terms.invited_vendor_ids). No database access. */

export function invitedFrom(terms: unknown): Set<string> | null {
  const ids = (terms as { invited_vendor_ids?: unknown } | null)?.invited_vendor_ids;
  return Array.isArray(ids) ? new Set(ids.filter((x): x is string => typeof x === "string")) : null;
}

/** Keeps only invited vendors; with no list, keeps everyone. */
export function onlyInvited<T extends { id: string }>(vendors: T[], invited: Set<string> | null): T[] {
  return invited ? vendors.filter((v) => invited.has(v.id)) : vendors;
}
