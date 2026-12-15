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
