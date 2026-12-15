import { describe, expect, it } from "vitest";
import { vendorLabel, withVendorNames } from "@/lib/vendor-names";

const names = { V1: "Kaveri Industrial Supplies", V2: "Prakash Bearings & Transmission" };

describe("vendor names for display", () => {
  it("labels a code with its name", () => {
    expect(vendorLabel("V1", names)).toBe("V1 · Kaveri Industrial Supplies");
    expect(vendorLabel("V9", names)).toBe("V9");
  });
  it("names every code in an engine sentence", () => {
    expect(withVendorNames("Line 7: V2 to V1 (cap), cost +INR 120", names)).toBe("Line 7: Prakash Bearings & Transmission (V2) to Kaveri Industrial Supplies (V1) (cap), cost +INR 120");
  });
  it("leaves a code already followed by its name, unknown codes and look-alikes", () => {
    expect(withVendorNames("V1 Kaveri Industrial Supplies holds 54%", names)).toBe("V1 Kaveri Industrial Supplies holds 54%");
    expect(withVendorNames("V9 and V12 and AV1 and V1x", names)).toBe("V9 and V12 and AV1 and V1x");
  });
});
