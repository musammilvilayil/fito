import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/page";
import { AccessDenied } from "@/components/ui/states";
import { hasPermission, inGym } from "@/server/auth/context";
import { requireStaffContext } from "@/server/auth/page";
import { listPartnerReports } from "@/server/modules/partners/service";
import { ReportList } from "./report-list";

export const metadata: Metadata = { title: "Partner reports" };

/** Member-to-member reports from the workout partner feature. */
export default async function PartnerReportsPage() {
  const ctx = await requireStaffContext();
  if (!hasPermission(ctx, "members.manage")) return <AccessDenied />;
  const reports = await inGym(ctx, (tx) => listPartnerReports(tx, ctx));
  return (
    <>
      <PageHeader
        title="Partner reports"
        description="Members can report someone they met through workout partners. The reported member was blocked for the reporter; follow up in person where needed."
      />
      <ReportList reports={reports.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() }))} />
    </>
  );
}
