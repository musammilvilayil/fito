import { describe, expect, it } from "vitest";
import { upiClaimSchema, upiSettingsSchema } from "@/shared/schemas/direct-pay";
import { bankForVpa, upiPayLink, VPA_PATTERN } from "@/shared/upi";

describe("UPI", () => {
  it("checks UPI IDs", () => {
    expect(VPA_PATTERN.test("irontemple@okaxis")).toBe(true);
    expect(VPA_PATTERN.test("9876543210@ybl")).toBe(true);
    expect(VPA_PATTERN.test("no-handle")).toBe(false);
    expect(VPA_PATTERN.test("a@b1")).toBe(false);
    expect(upiSettingsSchema.parse({ vpa: " IronTemple@OKAXIS ", payeeName: "Iron Temple" }).vpa).toBe("irontemple@okaxis");
  });

  it("names the bank behind a handle", () => {
    expect(bankForVpa("gym@okaxis")).toBe("Axis Bank (Google Pay)");
    expect(bankForVpa("gym@ybl")).toBe("Yes Bank (PhonePe)");
    expect(bankForVpa("gym@unknownbank")).toBeNull();
  });

  it("builds a fixed-amount pay link", () => {
    const link = upiPayLink({ vpa: "Gym@okaxis", payeeName: "Iron Temple", amountPaise: 150000, note: "Monthly dues M-0012" });
    expect(link.startsWith("upi://pay?")).toBe(true);
    const q = new URLSearchParams(link.slice("upi://pay?".length));
    expect(q.get("pa")).toBe("gym@okaxis");
    expect(q.get("am")).toBe("1500.00");
    expect(q.get("cu")).toBe("INR");
    expect(q.get("pn")).toBe("Iron Temple");
    expect(link).not.toContain("+");
  });

  it("needs a 12-digit UPI reference", () => {
    const id = "6f1c1f0e-6a43-4b8e-9b77-1f0c2c9a1a11";
    expect(upiClaimSchema.safeParse({ purpose: "dues", membershipId: id, utr: "434512345678" }).success).toBe(true);
    expect(upiClaimSchema.safeParse({ purpose: "dues", membershipId: id, utr: "12345" }).success).toBe(false);
  });
});
