import "server-only";
import { ROLE_PERMISSIONS, type Permission, type Role, type StaffRole } from "@/shared/permissions";
import { withScope, type Tx } from "../db/scope";
import type { GymSettings } from "../db/types";
import { forbidden } from "../errors";
import type { SessionInfo, SessionUser } from "./session";

export type { GymSettings };

/**
 * A place the person can work in: a gym where they are staff, or the one gym
 * where they are a member. A member account belongs to one gym at a time;
 * moving gyms goes through Gym Transfer, not switching.
 */
export type GymMembership = {
  gymId: string;
  gymName: string;
  role: Role;
  staffId: string | null;
  memberId: string | null;
};

export type GymInfo = {
  id: string;
  name: string;
  slug: string;
  timezone: string;
  receiptPrefix: string;
  settings: GymSettings;
};

/** Everything a request needs to act inside one gym. */
export type GymContext = {
  user: SessionUser;
  sessionId: string;
  gym: GymInfo;
  role: Role;
  staffId: string | null;
  memberId: string | null;
  permissions: ReadonlySet<Permission>;
  memberships: GymMembership[];
};

export type ContextResolution =
  | { kind: "ok"; ctx: GymContext }
  | { kind: "select"; memberships: GymMembership[] }
  | { kind: "none" };

const ROLE_RANK: Record<Role, number> = { owner: 0, manager: 1, trainer: 2, receptionist: 3, member: 4 };

/**
 * All gyms the user can act in: active staff roles, plus their member record.
 * This is a cross-gym lookup by the person's own user id (like the old
 * "user_id = app_user_id()" policies), so it reads without a gym scope.
 */
export async function listMemberships(tx: Tx, userId: string): Promise<GymMembership[]> {
  const staffRows = await tx.unscoped("gymStaff").find({ userId, status: "active" }, { projection: { gymId: 1, role: 1 } }).toArray();
  const memberRows = await tx
    .unscoped("members")
    .find({ userId, transferredOutAt: null }, { projection: { gymId: 1 } })
    .toArray();
  const gymIds = [...new Set([...staffRows.map((s) => s.gymId), ...memberRows.map((m) => m.gymId)])];
  if (gymIds.length === 0) return [];
  const gymNames = new Map(
    (await tx.gyms.find({ _id: { $in: gymIds } }, { projection: { name: 1 } }).toArray()).map((g) => [g._id, g.name]),
  );

  const byGym = new Map<string, GymMembership>();
  for (const s of staffRows) {
    const gymName = gymNames.get(s.gymId);
    if (!gymName) continue;
    const existing = byGym.get(s.gymId);
    if (!existing || ROLE_RANK[s.role as StaffRole] < ROLE_RANK[existing.role]) {
      byGym.set(s.gymId, { gymId: s.gymId, gymName, role: s.role, staffId: s._id, memberId: null });
    }
  }
  for (const m of memberRows) {
    const gymName = gymNames.get(m.gymId);
    if (!gymName) continue;
    const existing = byGym.get(m.gymId);
    if (existing) existing.memberId = m._id;
    else byGym.set(m.gymId, { gymId: m.gymId, gymName, role: "member", staffId: null, memberId: m._id });
  }
  return [...byGym.values()].sort((a, b) => a.gymName.localeCompare(b.gymName));
}

/**
 * Picks the gym for this request: an explicitly requested gym (X-Gym-Id
 * header from the mobile app), else the session's active gym, else the only
 * gym. Staff who work in several gyms choose one.
 */
export async function resolveGymContext(session: SessionInfo, requestedGymId?: string | null): Promise<ContextResolution> {
  return withScope({ userId: session.user.id }, async (tx) => {
    const memberships = await listMemberships(tx, session.user.id);
    if (memberships.length === 0) return { kind: "none" } as const;

    let chosen: GymMembership | undefined;
    if (requestedGymId) {
      chosen = memberships.find((m) => m.gymId === requestedGymId);
      if (!chosen) throw forbidden("You don't have access to that gym.");
    } else if (session.activeGymId) {
      chosen = memberships.find((m) => m.gymId === session.activeGymId);
    }
    if (!chosen && memberships.length === 1) chosen = memberships[0];
    if (!chosen) return { kind: "select", memberships } as const;

    const gym = await tx.gyms.findOne(
      { _id: chosen.gymId },
      { projection: { name: 1, slug: 1, timezone: 1, receiptPrefix: 1, settings: 1 } },
    );
    if (!gym) return { kind: "select", memberships } as const;

    return {
      kind: "ok",
      ctx: {
        user: session.user,
        sessionId: session.sessionId,
        gym: { id: gym._id, name: gym.name, slug: gym.slug, timezone: gym.timezone, receiptPrefix: gym.receiptPrefix, settings: gym.settings ?? {} },
        role: chosen.role,
        staffId: chosen.staffId,
        memberId: chosen.memberId,
        permissions: ROLE_PERMISSIONS[chosen.role],
        memberships,
      },
    } as const;
  });
}

export function hasPermission(ctx: GymContext, permission: Permission): boolean {
  return ctx.permissions.has(permission);
}

export function requirePermission(ctx: GymContext, permission: Permission) {
  if (!ctx.permissions.has(permission)) throw forbidden();
}

export function isStaff(ctx: GymContext): boolean {
  return ctx.role !== "member";
}

/** Runs `fn` inside a transaction scoped to the context's user and gym. */
export function inGym<T>(ctx: GymContext, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return withScope({ userId: ctx.user.id, gymId: ctx.gym.id }, fn);
}
