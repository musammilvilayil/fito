import { beforeEach, describe, expect, it } from "vitest";
import { inGym, resolveGymContext } from "@/server/auth/context";
import { resolveSession } from "@/server/auth/session";
import { AppError } from "@/server/errors";
import { joinGym, registerMember } from "@/server/modules/auth/member-signup";
import { issueAccountCode, linkAccountCode, lookupAccountCode } from "@/server/modules/members/account-link";
import { createMember, getMember } from "@/server/modules/members/service";
import { meta, newGym, resetDb, testDb, uniquePhone } from "../support/db";

const status = (e: unknown) => (e instanceof AppError ? e.status : String(e));

async function person(fullName = "Asha Nair", phone = uniquePhone()) {
  const s = await registerMember({ fullName, phone, email: null, password: "member-pass-1" }, meta);
  return { userId: s.userId, token: s.token, phone };
}

describe("adding a member by scanning their FITO QR", () => {
  beforeEach(resetDb);

  it("links the account to the member already on the register, keeping their record", async () => {
    const { ctx } = await newGym("QR Gym");
    const p = await person("Asha Nair");
    const existing = await inGym(ctx, (tx) => createMember(tx, ctx, { fullName: "Asha N", phone: p.phone, email: null } as never));
    const { code } = await issueAccountCode(p.userId);
    expect(code.startsWith("FITO-ADD:")).toBe(true);

    const found = await inGym(ctx, (tx) => lookupAccountCode(tx, ctx, code));
    expect(found.person.fullName).toBe("Asha Nair");
    expect(found.matches.map((m) => m.id)).toEqual([existing!.id]);

    const r = await inGym(ctx, (tx) => linkAccountCode(tx, ctx, { code, memberId: existing!.id }));
    expect(r).toEqual({ memberId: existing!.id, created: false });
    const member = await inGym(ctx, (tx) => getMember(tx, ctx, existing!.id));
    expect(member.hasAccount).toBe(true);
    // The member's own session now opens the gym.
    const mine = await resolveGymContext((await resolveSession(p.token))!, ctx.gym.id);
    expect(mine.kind).toBe("ok");

    // The code works once.
    expect(status(await inGym(ctx, (tx) => lookupAccountCode(tx, ctx, code)).catch((e) => e))).toBe(404);
  });

  it("adds a new member when they aren't on the register", async () => {
    const { ctx } = await newGym("QR Gym 2");
    const p = await person("Rahul Menon");
    const { code } = await issueAccountCode(p.userId);
    const r = await inGym(ctx, (tx) => linkAccountCode(tx, ctx, { code, memberId: null }));
    expect(r.created).toBe(true);
    const member = await inGym(ctx, (tx) => getMember(tx, ctx, r.memberId));
    expect(member).toMatchObject({ fullName: "Rahul Menon", hasAccount: true });
  });

  it("refuses expired and unknown codes, members of another gym, and another gym's records", async () => {
    const { ctx: a } = await newGym("Gym A");
    const { ctx: b } = await newGym("Gym B");
    const p = await person();
    const { code } = await issueAccountCode(p.userId);
    expect(status(await inGym(a, (tx) => lookupAccountCode(tx, a, "FITO-ADD:not-a-real-code-123456")).catch((e) => e))).toBe(404);
    expect(status(await inGym(a, (tx) => lookupAccountCode(tx, a, "hello")).catch((e) => e))).toBe(400);

    // A record in gym B can't be linked from gym A.
    const other = await inGym(b, (tx) => createMember(tx, b, { fullName: "Someone", phone: uniquePhone(), email: null } as never));
    expect(status(await inGym(a, (tx) => linkAccountCode(tx, a, { code, memberId: other!.id })).catch((e) => e))).toBe(409);

    // Already a member of gym B: gym A is told to use a Gym Transfer.
    await joinGym((await resolveSession(p.token))!, b.gym.id);
    const fresh = await issueAccountCode(p.userId);
    expect(status(await inGym(a, (tx) => lookupAccountCode(tx, a, fresh.code)).catch((e) => e))).toBe(409);

    // Expired.
    const q = await person("Late Person");
    const late = await issueAccountCode(q.userId);
    await (await testDb()).collection("users").updateOne({ _id: q.userId } as never, { $set: { linkCodeExpiresAt: new Date(Date.now() - 1000) } });
    expect(status(await inGym(a, (tx) => lookupAccountCode(tx, a, late.code)).catch((e) => e))).toBe(400);
  });
});
