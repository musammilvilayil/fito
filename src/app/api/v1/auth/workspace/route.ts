import { z } from "zod";
import { resolveGymContext } from "@/server/auth/context";
import { setWorkspace } from "@/server/auth/session";
import { forbidden } from "@/server/errors";
import { route } from "@/server/http/route";
import { availableWorkspaces } from "@/server/modules/business/service";

const body = z.object({ workspace: z.enum(["gym", "partner", "platform"]) });

/** Switches between the gym app, the business partner workspace and the platform console. */
export const POST = route({ auth: "user", body }, async ({ session, body }) => {
  const ws = await availableWorkspaces(session);
  if (body.workspace === "partner" && !ws.business) throw forbidden("Set up a business profile first.");
  if (body.workspace === "platform" && !ws.platform) throw forbidden("Only FITO platform administrators can open the console.");
  if (body.workspace === "gym" && (await resolveGymContext(session)).kind === "none") throw forbidden("You're not part of a gym yet.");
  await setWorkspace(session, body.workspace);
  return { workspace: body.workspace };
});
