import { describe, expect, it } from "vitest";
import { gstSplit, halfRateLabel } from "@/shared/gst";
import { gymProfileSchema } from "@/shared/schemas/gym";

describe("GST", () => {
  it("works the tax back out of an inclusive price", () => {
    const s = gstSplit(118000, 18); // ₹1,180 incl. 18%
    expect(s).toEqual({ ratePercent: 18, taxablePaise: 100000, cgstPaise: 9000, sgstPaise: 9000, taxPaise: 18000 });
  });

  it("always adds back up to what was paid", () => {
    for (const amount of [99, 100, 150000, 199999, 250050]) {
      for (const rate of [5, 12, 18, 28]) {
        const s = gstSplit(amount, rate);
        expect(s.taxablePaise + s.cgstPaise + s.sgstPaise).toBe(amount);
        expect(Math.abs(s.cgstPaise - s.sgstPaise)).toBeLessThanOrEqual(1);
      }
    }
  });

  it("shows no tax at 0%", () => {
    expect(gstSplit(50000, 0).taxPaise).toBe(0);
    expect(halfRateLabel(18)).toBe("9%");
    expect(halfRateLabel(5)).toBe("2.5%");
  });

  it("needs a GSTIN before a GST rate", () => {
    const base = { name: "Iron Temple", state: "Kerala", receiptPrefix: "IT" };
    expect(gymProfileSchema.safeParse({ ...base, gstRatePercent: "18" }).success).toBe(false);
    expect(gymProfileSchema.safeParse({ ...base, gstin: "32ABCDE1234F1Z5", gstRatePercent: "18" }).success).toBe(true);
    expect(gymProfileSchema.safeParse({ ...base, gstRatePercent: "7" }).success).toBe(false);
  });
});
