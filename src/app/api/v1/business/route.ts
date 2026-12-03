import { businessProfileSchema } from "@/shared/schemas/business";
import { route } from "@/server/http/route";
import { createBusiness, myBusiness } from "@/server/modules/business/service";

/** The signed-in person's business profile, services and stats (null if none). */
export const GET = route({ auth: "user" }, async ({ session }) => myBusiness(session));

/** Starts a business partner profile (a draft until verified). */
export const POST = route({ auth: "user", body: businessProfileSchema }, async ({ session, body }) => createBusiness(session, body));
