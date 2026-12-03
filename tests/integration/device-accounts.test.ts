import { beforeEach, describe, expect, it } from "vitest";
import {
  addToDevice,
  cleanTokens,
  listDeviceAccounts,
  MAX_DEVICE_ACCOUNTS,
  parseSaved,
  removeDeviceAccount,
  setSwitchPin,
  switchDeviceAccount,
  type DeviceTokens,
} from "@/server/auth/device-accounts";
import { listSessions, resolveSession, revokeSessions } from "@/server/auth/session";
import { AppError } from "@/server/errors";
import { registerMember } from "@/server/modules/auth/member-signup";
import { login } from "@/server/modules/auth/service";
import { meta, resetDb, uniquePhone } from "../support/db";

const status = (e: unknown) => (e instanceof AppError ? e.status : String(e));

async function person(name: string) {
  const phone = uniquePhone();
  await registerMember({ fullName: name, phone, email: null, password: "member-pass-1" }, meta);
  return { phone, name };
}
const signIn = async (p: { phone: string }) => (await login({ identifier: p.phone, password: "member-pass-1" }, meta)).token;
const session = async (token: string | null) => (await resolveSession(token))!;

describe("several accounts on one device", () => {
  beforeEach(resetDb);

  it("adds, lists and switches accounts without exposing tokens", async () => {
    const mum = await person("Lakshmi");
    const son = await person("Arjun");
    let device: DeviceTokens = await addToDevice({ active: null, saved: [] }, await signIn(mum), false);
    const mumToken = device.active!;
    device = await addToDevice(device, await signIn(son), true);
    expect(device.saved).toEqual([mumToken]);

    const { accounts } = await listDeviceAccounts(device);
    expect(accounts.map((a) => [a.fullName, a.current, a.locked])).toEqual([
      ["Arjun", true, false],
      ["Lakshmi", false, false],
    ]);
    expect(accounts[1]!.contact).toBe(`•••• ${mum.phone.slice(-4)}`);
    expect(JSON.stringify(accounts)).not.toContain(mumToken);
    expect(JSON.stringify(accounts)).not.toContain(device.active!);

    const mumId = accounts[1]!.sessionId;
    device = await switchDeviceAccount(device, mumId, undefined);
    expect(device.active).toBe(mumToken);
    expect((await session(device.active)).user.fullName).toBe("Lakshmi");
    expect(device.saved).toHaveLength(1);
  });

  it("asks for the account's PIN before switching into it, and rate-limits guesses", async () => {
    const mum = await person("Lakshmi");
    const son = await person("Arjun");
    let device = await addToDevice({ active: null, saved: [] }, await signIn(mum), false);
    const mumSession = await session(device.active);
    // Setting a PIN needs the account's password.
    expect(status(await setSwitchPin(mumSession, "4321", "wrong-password").catch((e) => e))).toBe(400);
    expect(await setSwitchPin(mumSession, "4321", "member-pass-1")).toEqual({ locked: true });

    device = await addToDevice(device, await signIn(son), true);
    const mumId = (await listDeviceAccounts(device)).accounts.find((a) => a.fullName === "Lakshmi")!;
    expect(mumId.locked).toBe(true);

    expect(status(await switchDeviceAccount(device, mumId.sessionId, undefined).catch((e) => e))).toBe(403);
    expect(status(await switchDeviceAccount(device, mumId.sessionId, "0000").catch((e) => e))).toBe(403);
    const ok = await switchDeviceAccount(device, mumId.sessionId, "4321");
    expect((await session(ok.active)).user.fullName).toBe("Lakshmi");

    // Switching back into the son's unlocked account needs nothing.
    const sonId = (await listDeviceAccounts(ok)).accounts.find((a) => a.fullName === "Arjun")!.sessionId;
    expect((await session((await switchDeviceAccount(ok, sonId, undefined)).active)).user.fullName).toBe("Arjun");

    // Repeated wrong guesses are cut off.
    for (let i = 0; i < 3; i++) await switchDeviceAccount(device, mumId.sessionId, "1111").catch(() => undefined);
    expect(status(await switchDeviceAccount(device, mumId.sessionId, "4321").catch((e) => e))).toBe(429);
  });

  it("removes an account from the device by signing it out", async () => {
    const a = await person("A");
    const b = await person("B");
    let device = await addToDevice({ active: null, saved: [] }, await signIn(a), false);
    const aToken = device.active!;
    device = await addToDevice(device, await signIn(b), true);
    const aId = (await session(aToken)).sessionId;
    device = await removeDeviceAccount(device, aId);
    expect(device.saved).toEqual([]);
    expect(await resolveSession(aToken)).toBeNull();
    expect((await session(device.active)).user.fullName).toBe("B");
  });

  it("drops forged and expired tokens, keeps one session per person, and caps the device", async () => {
    expect(parseSaved("not a token.<script>.short")).toEqual([]);
    const people = await Promise.all(Array.from({ length: MAX_DEVICE_ACCOUNTS + 1 }, (_, i) => person(`P${i}`)));
    let device = await addToDevice({ active: null, saved: [] }, await signIn(people[0]!), false);
    const first = device.active!;

    // Signing in again as the same person replaces the old session instead of saving two.
    device = await addToDevice(device, await signIn(people[0]!), true);
    expect(device.saved).toEqual([]);
    expect(await resolveSession(first)).toBeNull();

    const forged = { active: device.active, saved: ["x".repeat(43), ...device.saved] };
    expect((await cleanTokens(forged)).saved).toEqual([]);

    for (let i = 1; i < MAX_DEVICE_ACCOUNTS; i++) device = await addToDevice(device, await signIn(people[i]!), true);
    expect(device.saved).toHaveLength(MAX_DEVICE_ACCOUNTS - 1);
    // Adding one too many is refused, and the extra session is signed out again.
    const extra = await signIn(people[MAX_DEVICE_ACCOUNTS]!);
    expect(status(await addToDevice(device, extra, true).catch((e) => e))).toBe(400);
    expect(await resolveSession(extra)).toBeNull();
  });

  it("lists this account's devices and signs out the others", async () => {
    const p = await person("Many Devices");
    const phone = await signIn(p);
    await signIn(p);
    await signIn(p);
    const s = await session(phone);
    expect((await listSessions(s)).filter((d) => d.current)).toHaveLength(1);
    // Sign-up opened a session too.
    expect(await listSessions(s)).toHaveLength(4);
    expect(await revokeSessions(s, "others")).toBe(3);
    expect(await listSessions(s)).toHaveLength(1);
  });
});
