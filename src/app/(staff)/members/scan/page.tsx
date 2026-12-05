import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/page";
import { AccessDenied } from "@/components/ui/states";
import { hasPermission } from "@/server/auth/context";
import { requireStaffContext } from "@/server/auth/page";
import { AccountScanner } from "./account-scanner";

export const metadata: Metadata = { title: "Add by QR" };

export default async function AddByQrPage() {
  const ctx = await requireStaffContext();
  if (!hasPermission(ctx, "members.manage") && !hasPermission(ctx, "members.add")) return <AccessDenied />;
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        eyebrow="Members"
        title="Add by QR"
        description="The member opens FITO on their phone and shows “Add me to a gym”. Scan it to link their account to your register."
      />
      <AccountScanner canLinkExisting={hasPermission(ctx, "members.manage")} />
    </div>
  );
}
