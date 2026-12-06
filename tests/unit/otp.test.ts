import { describe, expect, it } from "vitest";
import { readIdToken } from "@/server/modules/auth/google";
import { hashCode, maskDestination, newCode } from "@/server/modules/auth/otp";
import { forgotResetSchema, otpSendSchema, otpVerifySchema } from "@/shared/schemas/auth";

const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
const token = (claims: object) => `${b64({ alg: "RS256" })}.${b64(claims)}.sig`;
const good = {
  iss: "https://accounts.google.com",
  aud: "client-1",
  sub: "1234567890",
  email: "Person@Gmail.com",
  email_verified: true,
  name: "A Person",
  nonce: "n-1",
  exp: Math.floor(Date.now() / 1000) + 600,
};

describe("one-time codes", () => {
  it("makes 6-digit codes", () => {
    for (let i = 0; i < 50; i++) expect(newCode()).toMatch(/^\d{6}$/);
  });

  it("hashes a code with its challenge, so equal codes differ across challenges", () => {
    expect(hashCode("a", "123456")).not.toBe(hashCode("b", "123456"));
    expect(hashCode("a", "123456")).toBe(hashCode("a", "123456"));
  });

  it("masks where the code went", () => {
    expect(maskDestination("sms", "+919847012345")).toBe("+91 ••••• •2345");
    expect(maskDestination("email", "person@gmail.com")).toBe("pe••••@gmail.com");
    expect(maskDestination("email", "ab@x.in")).toBe("ab•@x.in");
  });

  it("validates sign-up and reset input", () => {
    expect(otpSendSchema.safeParse({ channel: "sms", destination: "98470 12345" }).data).toEqual({ channel: "sms", destination: "+919847012345" });
    expect(otpSendSchema.safeParse({ channel: "email", destination: "Me@Example.com" }).data).toEqual({ channel: "email", destination: "me@example.com" });
    expect(otpSendSchema.safeParse({ channel: "sms", destination: "123" }).success).toBe(false);
    expect(otpVerifySchema.safeParse({ challengeId: "x".repeat(24), code: "12345" }).success).toBe(false);
    expect(otpVerifySchema.safeParse({ challengeId: "x".repeat(24), code: "123456" }).success).toBe(true);
    expect(forgotResetSchema.safeParse({ challengeId: "x".repeat(24), code: "123456", password: "short" }).success).toBe(false);
  });
});

describe("Google ID token checks", () => {
  const expect_ = { clientId: "client-1", nonce: "n-1" };

  it("accepts a valid token and lower-cases the email", () => {
    expect(readIdToken(token(good), expect_)).toEqual({ sub: "1234567890", email: "person@gmail.com", emailVerified: true, name: "A Person" });
  });

  it.each([
    ["another audience", { aud: "someone-else" }],
    ["another issuer", { iss: "https://evil.example" }],
    ["a replayed nonce", { nonce: "other" }],
    ["an expired token", { exp: Math.floor(Date.now() / 1000) - 3600 }],
  ])("rejects %s", (_, patch) => {
    expect(() => readIdToken(token({ ...good, ...patch }), expect_)).toThrow();
  });

  it("rejects garbage", () => {
    expect(() => readIdToken("not-a-jwt", expect_)).toThrow();
  });
});
