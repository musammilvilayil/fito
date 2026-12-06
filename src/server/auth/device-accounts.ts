import "server-only";
import { withoutTransaction } from "../db/scope";
import type { SessionDoc } from "../db/types";
import { badRequest, forbidden, notFound } from "../errors";
import { hashPassword, hashToken, verifyPassword } from "./crypto";
import { rateLimit, type SessionInfo } from "./session";
import { verifyCredentials } from "../modules/auth/service";

/**
 * Several people on one device (a family phone, a gym's front-desk tablet).
 *
 * The device keeps up to MAX_DEVICE_ACCOUNTS signed-in sessions: the active
 * one, and the others in an HttpOnly cookie. The browser never sees a token;
 * it switches by session id. An account can require a PIN before anyone
 * switches into it on this device, so a family member can't open someone
 * else's account just because both are saved. Signing out of one account
 * never opens another one automatically.
 */

export const MAX_DEVICE_ACCOUNTS = 5;
export type DeviceTokens = { active: string | null; saved: string[] };

export type DeviceAccount = {
  sessionId: string;
  userId: string;
  fullName: string;
  contact: string | null;
  locked: boolean;
  current: boolean;
};

const validToken = (t: string) => t.length >= 20 && t.length <= 200 && /^[A-Za-z0-9_-]+$/.test(t);

/** The saved-accounts cookie: tokens joined with ".", never more than the limit. */
export function parseSaved(value: string | null | undefined): string[] {
  if (!value) return [];
  return [...new Set(value.split(".").filter(validToken))].slice(0, MAX_DEVICE_ACCOUNTS);
}
export const serializeSaved = (saved: string[]) => saved.join(".");

function maskContact(email: string | null, phone: string | null) {
  if (phone) return `•••• ${phone.slice(-4)}`;
  if (email) {
    const [name, domain] = email.split("@");
    return `${name!.slice(0, 2)}•••@${domain}`;
  }
  return null;
}

async function sessionsFor(tokens: string[]) {
  if (tokens.length === 0) return new Map<string, SessionDoc>();
  const byHash = new Map(tokens.map((t) => [hashToken(t), t]));
  const rows = await withoutTransaction({}, (tx) => tx.sessions.find({ tokenHash: { $in: [...byHash.keys()] }, expiresAt: { $gt: new Date() } }).toArray());
  return new Map(rows.map((s) => [byHash.get(s.tokenHash)!, s]));
}

/** Drops expired or signed-out tokens and duplicate accounts (keeping the active one). */
export async function cleanTokens(tokens: DeviceTokens): Promise<DeviceTokens & { sessions: Map<string, SessionDoc> }> {
  const all = [tokens.active, ...tokens.saved].filter((t): t is string => Boolean(t && validToken(t)));
  const sessions = await sessionsFor(all);
  const seenUsers = new Set<string>();
  const keep = (t: string) => {
    const s = sessions.get(t);
    if (!s || seenUsers.has(s.userId)) return false;
    seenUsers.add(s.userId);
    return true;
  };
  const active = tokens.active && keep(tokens.active) ? tokens.active : null;
  const saved = tokens.saved.filter((t) => t !== active && keep(t)).slice(0, MAX_DEVICE_ACCOUNTS);
  return { active, saved, sessions };
}

/** Accounts on this device for the picker: names and masked contact only. */
export async function listDeviceAccounts(tokens: DeviceTokens): Promise<{ accounts: DeviceAccount[]; tokens: DeviceTokens }> {
  // Nothing saved on this browser: skip the database.
  if (!tokens.active && tokens.saved.length === 0) return { accounts: [], tokens };
  const clean = await cleanTokens(tokens);
  const order = [clean.active, ...clean.saved].filter((t): t is string => Boolean(t));
  const userIds = order.map((t) => clean.sessions.get(t)!.userId);
  const users = await withoutTransaction({}, (tx) => tx.users.find({ _id: { $in: userIds } }, { projection: { fullName: 1, email: 1, phone: 1 } }).toArray());
  const byId = new Map(users.map((u) => [u._id, u]));
  const accounts = order.flatMap((t) => {
    const s = clean.sessions.get(t)!;
    const u = byId.get(s.userId);
    if (!u) return [];
    return [{ sessionId: s._id, userId: u._id, fullName: u.fullName, contact: maskContact(u.email, u.phone), locked: Boolean(s.switchPinHash), current: t === clean.active }];
  });
  return { accounts, tokens: { active: clean.active, saved: clean.saved } };
}

/**
 * After a sign-in on this device. With `keepCurrent` (Add account) the
 * previously active account stays saved; otherwise it is signed out.
 */
export async function addToDevice(tokens: DeviceTokens, newToken: string, keepCurrent: boolean): Promise<DeviceTokens> {
  const clean = await cleanTokens(tokens);
  const newSession = (await sessionsFor([newToken])).get(newToken);
  const sameUser = (t: string) => clean.sessions.get(t)?.userId === newSession?.userId;
  let saved = clean.saved;
  if (clean.active && clean.active !== newToken) {
    // The previous account stays saved (Add account) unless it's the same person signing in again.
    if (keepCurrent && !sameUser(clean.active)) saved = [clean.active, ...saved];
    else await withoutTransaction({}, (tx) => tx.sessions.deleteOne({ tokenHash: hashToken(clean.active!) }));
  }
  // Signing in again as an account that was already saved replaces its old session.
  const replaced = saved.filter(sameUser);
  if (replaced.length) await withoutTransaction({}, (tx) => tx.sessions.deleteMany({ tokenHash: { $in: replaced.map(hashToken) } }));
  saved = saved.filter((t) => !sameUser(t));
  if (saved.length >= MAX_DEVICE_ACCOUNTS) {
    await withoutTransaction({}, (tx) => tx.sessions.deleteOne({ tokenHash: hashToken(newToken) }));
    throw badRequest(`This device already has ${MAX_DEVICE_ACCOUNTS} accounts. Remove one before adding another.`);
  }
  return { active: newToken, saved };
}

/** Makes a saved account the active one (asking for its PIN if it has one). */
export async function switchDeviceAccount(tokens: DeviceTokens, sessionId: string, pin: string | undefined): Promise<DeviceTokens> {
  const clean = await cleanTokens(tokens);
  const target = [clean.active, ...clean.saved].find((t) => t && clean.sessions.get(t)?._id === sessionId);
  if (!target) throw notFound("That account isn't signed in on this device any more. Sign in again.");
  if (target === clean.active) return { active: clean.active, saved: clean.saved };
  const s = clean.sessions.get(target)!;
  if (s.switchPinHash) {
    if (!pin) throw forbidden("Enter this account's PIN to switch to it.");
    await rateLimit(`switch-pin:${s._id}`, 5, 900);
    if (!(await verifyPassword(pin, s.switchPinHash))) throw forbidden("Wrong PIN.");
  }
  const saved = [...(clean.active ? [clean.active] : []), ...clean.saved.filter((t) => t !== target)];
  return { active: target, saved };
}

/** Signs an account out and removes it from this device. */
export async function removeDeviceAccount(tokens: DeviceTokens, sessionId: string): Promise<DeviceTokens> {
  const clean = await cleanTokens(tokens);
  const target = [clean.active, ...clean.saved].find((t) => t && clean.sessions.get(t)?._id === sessionId);
  if (!target) return { active: clean.active, saved: clean.saved };
  await withoutTransaction({}, (tx) => tx.sessions.deleteOne({ _id: sessionId }));
  return { active: clean.active === target ? null : clean.active, saved: clean.saved.filter((t) => t !== target) };
}

/** Sets or clears this account's switch PIN on this device (needs the password). */
export async function setSwitchPin(session: SessionInfo, pin: string | null, currentPassword: string) {
  const identifier = session.user.email ?? session.user.phone;
  if (!identifier) throw badRequest("Your account has no sign-in contact.");
  await rateLimit(`switch-pin-set:${session.user.id}`, 10, 900);
  await verifyCredentials(identifier, currentPassword).catch(() => {
    throw badRequest("That password isn't right.", { fieldErrors: { currentPassword: "That password isn't right" } });
  });
  const switchPinHash = pin ? await hashPassword(pin) : null;
  await withoutTransaction({}, (tx) => tx.sessions.updateOne({ _id: session.sessionId, userId: session.user.id }, { $set: { switchPinHash } }));
  return { locked: Boolean(pin) };
}

export async function hasSwitchPin(session: SessionInfo) {
  const s = await withoutTransaction({}, (tx) => tx.sessions.findOne({ _id: session.sessionId }, { projection: { switchPinHash: 1 } }));
  return Boolean(s?.switchPinHash);
}
