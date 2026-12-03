import type { Viewport } from "next";
import { navFor } from "@/components/shell/nav";
import { StaffShell } from "@/components/shell/staff-shell";
import { ROLE_LABELS } from "@/shared/permissions";
import { themeForRole } from "@/shared/theme";
import { getWorkspaces, requireStaffContext } from "@/server/auth/page";

/** Trainers use the dark app; the browser chrome follows. */
export async function generateViewport(): Promise<Viewport> {
  const ctx = await requireStaffContext();
  return { themeColor: themeForRole(ctx.role) === "dark" ? "#090b0a" : "#f5f6f3" };
}

export default async function StaffLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requireStaffContext();
  const workspaces = await getWorkspaces();
  return (
    <StaffShell
      demo={ctx.gym.settings.demo === true}
      nav={navFor(ctx.permissions)}
      gymName={ctx.gym.name}
      gymId={ctx.gym.id}
      roleLabel={ROLE_LABELS[ctx.role]}
      userName={ctx.user.fullName}
      workspaces={{ ...workspaces, gym: true }}
      theme={themeForRole(ctx.role)}
      gyms={ctx.memberships.map((m) => ({ gymId: m.gymId, gymName: m.gymName, roleLabel: ROLE_LABELS[m.role] }))}
    >
      {children}
    </StaffShell>
  );
}
