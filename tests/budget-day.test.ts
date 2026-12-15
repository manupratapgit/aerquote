import { describe, expect, it } from "vitest";
import { budgetDayStart } from "@/lib/llm/client";

describe("budget day starts at midnight IST", () => {
  it("before 05:30 UTC still counts as the same IST day as the previous UTC evening", () => {
    // 15 Dec 03:00 UTC = 15 Dec 08:30 IST -> day started 14 Dec 18:30 UTC
    expect(budgetDayStart(new Date("2026-12-15T03:00:00Z")).toISOString()).toBe("2026-12-14T18:30:00.000Z");
  });
  it("rolls over exactly at 18:30 UTC", () => {
    expect(budgetDayStart(new Date("2026-12-15T18:29:59Z")).toISOString()).toBe("2026-12-14T18:30:00.000Z");
    expect(budgetDayStart(new Date("2026-12-15T18:30:00Z")).toISOString()).toBe("2026-12-15T18:30:00.000Z");
  });
});

describe("formatDateTimeIST", () => {
  it("formats in IST without locale data", async () => {
    const { formatDateTimeIST } = await import("@/lib/format");
    expect(formatDateTimeIST("2026-12-15T12:43:48Z")).toBe("15 Dec 2026, 18:13 IST");
    expect(formatDateTimeIST("2026-12-31T19:00:00Z")).toBe("1 Jan 2027, 00:30 IST");
  });
});
