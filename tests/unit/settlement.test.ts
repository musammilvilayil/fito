import { describe, expect, it } from "vitest";
import { settlementDateFor } from "@/shared/settlement";

describe("settlement dates", () => {
  it("releases daily payouts the next day, across month and year ends", () => {
    expect(settlementDateFor("2026-12-06", 5, "daily")).toBe("2026-12-07");
    expect(settlementDateFor("2027-02-28", 5, "daily")).toBe("2027-03-01");
    expect(settlementDateFor("2026-12-31", 5, "daily")).toBe("2027-01-01");
  });
  it("keeps the monthly schedule as before", () => {
    expect(settlementDateFor("2026-12-05", 5)).toBe("2027-01-05");
    expect(settlementDateFor("2026-12-05", 5, "monthly")).toBe("2027-01-05");
  });
});
