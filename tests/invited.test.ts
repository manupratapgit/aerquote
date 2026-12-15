import { describe, it, expect, vi } from "vitest";
vi.mock("@/lib/server/db", () => ({ db: () => { throw new Error("no database in unit tests"); } }));
import { invitedFrom, onlyInvited } from "@/lib/server/invited";

describe("invited vendors", () => {
  const vendors = [{ id: "a" }, { id: "b" }, { id: "c" }];
  it("an RFQ without a list (the seeded demo) was sent to every vendor", () => {
    expect(invitedFrom({ landed_estimates: {} })).toBeNull();
    expect(invitedFrom(null)).toBeNull();
    expect(onlyInvited(vendors, null)).toHaveLength(3);
  });
  it("a Studio RFQ lists only the vendors the buyer chose", () => {
    const set = invitedFrom({ invited_vendor_ids: ["a", "c", 7] });
    expect([...set!]).toEqual(["a", "c"]);
    expect(onlyInvited(vendors, set).map((v) => v.id)).toEqual(["a", "c"]);
  });
});
