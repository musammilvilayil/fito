import type { Viewport } from "next";
import { MemberShell } from "@/components/shell/member-shell";
import { ROLE_LABELS } from "@/shared/permissions";
import { inGym } from "@/server/auth/context";
import { getWorkspaces, requireMemberContext } from "@/server/auth/page";
import { assistantAvailability } from "@/server/modules/assistant/service";
import { listNotifications } from "@/server/modules/notifications/service";

/** Browser chrome matches the dark app. */
export const viewport: Viewport = { themeColor: "#050505" };

export default async function MemberLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requireMemberContext();
  const { unread } = await inGym(ctx, (tx) => listNotifications(tx, ctx, 1));
  const workspaces = await getWorkspaces();
  return (
    <MemberShell
      demo={ctx.gym.settings.demo === true}
      gymName={ctx.gym.name}
      gymId={ctx.gym.id}
      userName={ctx.user.fullName}
      unread={unread}
      workspaces={{ ...workspaces, gym: true }}
      askAvailable={assistantAvailability(ctx).available}
      gyms={ctx.memberships.map((m) => ({ gymId: m.gymId, gymName: m.gymName, roleLabel: ROLE_LABELS[m.role] }))}
    >
      {children}
    </MemberShell>
  );
}
