import { joinGymSchema } from "@/shared/schemas/auth";
import { route } from "@/server/http/route";
import { joinGym } from "@/server/modules/auth/member-signup";

/** Joins a gym as a member (or reopens it if already a member there) and makes it the active gym. Members of another gym use Gym Transfer. */
export const POST = route({ auth: "user", body: joinGymSchema }, async ({ session, body }) => joinGym(session, body.gymId));
