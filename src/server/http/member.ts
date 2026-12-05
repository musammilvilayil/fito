import "server-only";
import type { GymContext } from "../auth/context";
import { forbidden } from "../errors";

/** The request's context as a member of the gym (staff get 403). */
export function asMember(ctx: GymContext) {
  if (!ctx.memberId) throw forbidden("Only members can do that.");
  return ctx as GymContext & { memberId: string };
}
