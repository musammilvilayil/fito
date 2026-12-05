import type { Metadata } from "next";
import { WorkspaceShell } from "@/components/shell/workspace-shell";
import { getWorkspaces, hasGymAccess, requirePlatformSession } from "@/server/auth/page";
import { platformOverview } from "@/server/modules/business/service";

export const metadata: Metadata = { title: { default: "Platform", template: "%s · FITO Platform" }, robots: { index: false } };

export default async function PlatformLayout({ children }: { children: React.ReactNode }) {
  const session = await requirePlatformSession();
  const [ws, gym, overview] = await Promise.all([getWorkspaces(), hasGymAccess(), platformOverview(session)]);
  const nav = [
    { href: "/platform", label: "Overview", exact: true },
    { href: "/platform/businesses", label: "Business verification", badge: overview.businesses.pending_review ?? 0 },
    { href: "/platform/reviews", label: "Reported reviews", badge: overview.reportedReviews },
    { href: "/platform/payouts", label: "Gym payouts" },
  ];
  return (
    <WorkspaceShell kind="platform" title="Platform console" nav={nav} userName={session.user.fullName} workspaces={{ ...ws, gym }}>
      {children}
    </WorkspaceShell>
  );
}
