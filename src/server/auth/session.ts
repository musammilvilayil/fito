import "server-only";
import { withoutTransaction, withScope } from "../db/scope";
import { tooManyRequests } from "../errors";
import { hashToken, randomToken } from "./crypto";

export const SESSION_COOKIE = "fito_session";
export const SESSION_TTL_DAYS = 30;

export type SessionUser = {
  id: string;
  fullName: string;
  email: string | null;
  phone: string | null;
  isPlatformAdmin: boolean;
};

export type SessionInfo = {
  sessionId: string;
  activeGymId: string | null;
  workspace: "gym" | "partner" | "platform" | null;
  expiresAt: Date;
  user: SessionUser;
};

export async function createSession(
  userId: string,
  meta: { userAgent?: string | null; ip?: string | null; activeGymId?: string | null; workspace?: SessionInfo["workspace"] } = {},
): Promise<{ token: string; expiresAt: Date }> {
  const token = randomToken();
  const now = new Date();
  const expiresAt = new Date(now.getTime() + SESSION_TTL_DAYS * 86_400_000);
  await withScope({ userId }, async (tx) => {
    await tx.sessions.insertOne({
      userId,
      tokenHash: hashToken(token),
      expiresAt,
      userAgent: meta.userAgent?.slice(0, 300) ?? null,
      ip: meta.ip ?? null,
      activeGymId: meta.activeGymId ?? null,
      workspace: meta.workspace ?? null,
      createdAt: now,
      lastSeenAt: now,
    });
    await tx.users.updateOne({ _id: userId }, { $set: { lastLoginAt: now } });
  });
  return { token, expiresAt };
}

/** Session lookup by token (cookie or Bearer). Touches lastSeenAt at most every 5 minutes. */
export async function resolveSession(token: string | null | undefined): Promise<SessionInfo | null> {
  if (!token || token.length < 20 || token.length > 200) return null;
  return withoutTransaction({}, async (tx) => {
    const now = new Date();
    const session = await tx.sessions.findOne({ tokenHash: hashToken(token), expiresAt: { $gt: now } });
    if (!session) return null;
    const user = await tx.users.findOne(
      { _id: session.userId },
      { projection: { fullName: 1, email: 1, phone: 1, isPlatformAdmin: 1 } },
    );
    if (!user) return null;
    if (session.lastSeenAt.getTime() < now.getTime() - 5 * 60_000) {
      await tx.sessions.updateOne({ _id: session._id }, { $set: { lastSeenAt: now } });
    }
    return {
      sessionId: session._id,
      activeGymId: session.activeGymId,
      workspace: session.workspace ?? null,
      expiresAt: session.expiresAt,
      user: { id: user._id, fullName: user.fullName, email: user.email, phone: user.phone, isPlatformAdmin: user.isPlatformAdmin },
    };
  });
}

export async function destroySession(session: Pick<SessionInfo, "sessionId" | "user">) {
  await withoutTransaction({}, (tx) => tx.sessions.deleteOne({ _id: session.sessionId, userId: session.user.id }));
}

/** Signs a token out (used when removing an account from this device). */
export async function destroySessionByToken(token: string) {
  await withoutTransaction({}, (tx) => tx.sessions.deleteOne({ tokenHash: hashToken(token) }));
}

export async function setActiveGym(session: Pick<SessionInfo, "sessionId" | "user">, gymId: string) {
  await withoutTransaction({}, (tx) =>
    tx.sessions.updateOne({ _id: session.sessionId, userId: session.user.id }, { $set: { activeGymId: gymId, workspace: "gym" } }),
  );
}

export async function setWorkspace(session: Pick<SessionInfo, "sessionId" | "user">, workspace: NonNullable<SessionInfo["workspace"]>) {
  await withoutTransaction({}, (tx) => tx.sessions.updateOne({ _id: session.sessionId, userId: session.user.id }, { $set: { workspace } }));
}

/** The person's signed-in devices (sessions), newest first. */
export async function listSessions(session: SessionInfo) {
  const rows = await withoutTransaction({}, (tx) =>
    tx.sessions.find({ userId: session.user.id, expiresAt: { $gt: new Date() } }).sort({ lastSeenAt: -1 }).limit(50).toArray(),
  );
  return rows.map((s) => ({
    id: s._id,
    userAgent: s.userAgent,
    ip: s.ip,
    createdAt: s.createdAt,
    lastSeenAt: s.lastSeenAt,
    current: s._id === session.sessionId,
  }));
}

/** Signs out one device (not the current one) or every other device. */
export async function revokeSessions(session: SessionInfo, which: { sessionId: string } | "others") {
  return withoutTransaction({}, async (tx) => {
    const filter =
      which === "others"
        ? { userId: session.user.id, _id: { $ne: session.sessionId } }
        : { userId: session.user.id, _id: which.sessionId };
    const r = await tx.sessions.deleteMany(filter);
    return r.deletedCount;
  });
}

/** Throws 429 when `key` has been hit more than `max` times in the window (fixed window). */
export async function rateLimit(key: string, max: number, windowSeconds: number) {
  const now = new Date();
  const windowStartAfter = new Date(now.getTime() - windowSeconds * 1000);
  const doc = await withoutTransaction({}, async (tx) => {
    // Start a new window if the stored one is over; otherwise count the hit.
    const reset = await tx.rateLimits.findOneAndUpdate(
      { _id: key, windowStart: { $lte: windowStartAfter } },
      { $set: { windowStart: now, count: 1, expiresAt: new Date(now.getTime() + windowSeconds * 1000) } },
    );
    if (reset) return reset;
    try {
      return await tx.rateLimits.findOneAndUpdate(
        { _id: key },
        { $inc: { count: 1 }, $setOnInsert: { windowStart: now, expiresAt: new Date(now.getTime() + windowSeconds * 1000) } },
        { upsert: true },
      );
    } catch {
      // Two first hits at the same instant: the loser just counts again.
      return tx.rateLimits.findOneAndUpdate({ _id: key }, { $inc: { count: 1 } });
    }
  });
  if (!doc || doc.count > max) throw tooManyRequests();
}
