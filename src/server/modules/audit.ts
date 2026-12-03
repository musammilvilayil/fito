import "server-only";
import type { GymContext } from "../auth/context";
import type { Tx } from "../db/scope";

/** Records who did what. Call inside the same transaction as the change. */
export async function audit(
  tx: Tx,
  ctx: Pick<GymContext, "user" | "gym">,
  action: string,
  entityType: string,
  entityId: string | null,
  metadata?: Record<string, unknown>,
) {
  await tx.forGym(ctx.gym.id).auditLogs.insertOne({
    actorUserId: ctx.user.id,
    action,
    entityType,
    entityId,
    metadata: metadata ?? null,
    createdAt: new Date(),
  });
}

/**
 * Platform-level actions that belong to no single gym (business partner
 * verification, cross-gym transfers): stored with gymId null.
 */
export async function auditPlatform(
  tx: Tx,
  actorUserId: string | null,
  action: string,
  entityType: string,
  entityId: string | null,
  metadata?: Record<string, unknown>,
) {
  await tx.unscoped("auditLogs").insertOne({ gymId: null, actorUserId, action, entityType, entityId, metadata: metadata ?? null, createdAt: new Date() } as never);
}
