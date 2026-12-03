import type { Metadata } from "next";
import { WorkspaceShell } from "@/components/shell/workspace-shell";
import { getWorkspaces, hasGymAccess, requireBusinessSession } from "@/server/auth/page";
import { getMyBusiness } from "./data";

export const metadata: Metadata = { title: { default: "Business", template: "%s · FITO Business" } };

export default async function PartnerLayout({ children }: { children: React.ReactNode }) {
  const session = await requireBusinessSession();
  const [data, ws, gym] = await Promise.all([getMyBusiness(), getWorkspaces(), hasGymAccess()]);
  const nav = data
    ? [
        { href: "/partner", label: "Overview", exact: true },
        { href: "/partner/enquiries", label: "Enquiries", badge: data.stats.newEnquiries },
        { href: "/partner/services", label: "Services" },
        { href: "/partner/profile", label: "Profile & verification" },
        { href: "/partner/reviews", label: "Reviews" },
      ]
    : [];
  return (
    <WorkspaceShell kind="partner" title="Business" nav={nav} userName={session.user.fullName} workspaces={{ ...ws, gym }}>
      {children}
    </WorkspaceShell>
  );
}
