import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { availableWorkspaces } from "../modules/business/service";
import { listDeviceAccounts, parseSaved } from "./device-accounts";
import { resolveGymContext, type GymContext } from "./context";
import { resolveSession, SESSION_COOKIE } from "./session";
import { themeForRole, type Theme } from "@/shared/theme";

/** Session for the current page request (memoised per request). */
export const getSession = cache(async () => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  return resolveSession(token);
});

const getResolution = cache(async () => {
  const session = await getSession();
  if (!session) return null;
  return resolveGymContext(session);
});

/** Accounts signed in on this browser (for the account picker). */
export const getDeviceAccounts = cache(async () => {
  const jar = await cookies();
  const { accounts } = await listDeviceAccounts({ active: jar.get(SESSION_COOKIE)?.value ?? null, saved: parseSaved(jar.get("fito_accounts")?.value) });
  return accounts;
});

/** Any signed-in user with a selected gym; redirects otherwise. */
export async function requireContext(): Promise<GymContext> {
  const resolution = await getResolution();
  if (!resolution) redirect("/login");
  if (resolution.kind === "none") redirect("/welcome");
  if (resolution.kind === "select") redirect("/select-gym");
  return resolution.ctx;
}

/** Staff areas (owner, manager, trainer, front desk). Members go to their portal. */
export async function requireStaffContext(): Promise<GymContext> {
  const ctx = await requireContext();
  if (ctx.role === "member") redirect("/me");
  return ctx;
}

/** Member portal. Staff without a member profile go to the dashboard. */
export async function requireMemberContext(): Promise<GymContext & { memberId: string }> {
  const ctx = await requireContext();
  if (!ctx.memberId) redirect("/dashboard");
  return ctx as GymContext & { memberId: string };
}

/** Whether this person belongs to any gym (for the "Gym app" workspace entry). */
export async function hasGymAccess() {
  const resolution = await getResolution();
  return Boolean(resolution && resolution.kind !== "none");
}

/** Business and platform workspaces this person can open. */
export const getWorkspaces = cache(async () => {
  const session = await getSession();
  if (!session) return { business: false, platform: false };
  return availableWorkspaces(session);
});

/** Business partner workspace: redirects people without a business profile to onboarding. */
export async function requireBusinessSession() {
  const session = await getSession();
  if (!session) redirect("/login?next=/partner");
  return session;
}

/** FITO platform console. */
export async function requirePlatformSession() {
  const session = await getSession();
  if (!session) redirect("/login?next=/platform");
  if (!session.user.isPlatformAdmin) redirect("/go");
  return session;
}

/** Where a signed-in user should land: the workspace they last chose, else their gym. */
export async function homePathFor(): Promise<string> {
  const session = await getSession();
  const resolution = await getResolution();
  if (!session || !resolution) return "/login";
  const ws = await getWorkspaces();
  if (session.workspace === "platform" && ws.platform) return "/platform";
  if (session.workspace === "partner" && ws.business) return "/partner";
  if (resolution.kind === "none") return ws.business ? "/partner" : ws.platform ? "/platform" : "/welcome";
  if (resolution.kind === "select") return "/select-gym";
  return resolution.ctx.role === "member" ? "/me" : "/dashboard";
}

/** Theme for pages shared by every workspace (account settings). */
export async function currentTheme(): Promise<Theme> {
  const session = await getSession();
  const resolution = await getResolution();
  if (!session || session.workspace === "platform" || session.workspace === "partner") return "light";
  return resolution?.kind === "ok" ? themeForRole(resolution.ctx.role) : "dark";
}
