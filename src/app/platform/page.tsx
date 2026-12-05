import { ArrowRightLeft, Building2, Briefcase, Flag, Users } from "lucide-react";
import Link from "next/link";
import { Card, CardHeader } from "@/components/ui/card";
import { PageHeader, StatCard } from "@/components/ui/page";
import { EmptyState } from "@/components/ui/states";
import { requirePlatformSession } from "@/server/auth/page";
import { platformOverview } from "@/server/modules/business/service";

const ACTION_LABELS: Record<string, string> = {
  "business.created": "Business profile created",
  "business.submitted": "Sent for verification",
  "business.resubmitted": "Back in review after identity change",
  "business.verify": "Business verified",
  "business.reject": "Business sent back for changes",
  "business.suspend": "Business suspended",
  "business.reinstate": "Business reinstated",
  "review.hidden": "Review hidden",
  "review.published": "Review restored",
  "platform_admin.granted": "Platform access granted",
  "platform_admin.revoked": "Platform access revoked",
};

export default async function PlatformHome() {
  const session = await requirePlatformSession();
  const o = await platformOverview(session);
  return (
    <div className="space-y-6">
      <PageHeader title="Platform overview" description="Across every FITO gym. Gym data stays with each gym; this console covers business partners, reviews and transfers in flight." />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Gyms" value={o.gyms} hint={o.demoGyms ? `plus ${o.demoGyms} demo` : undefined} icon={Building2} />
        <StatCard label="Active members" value={o.members} hint={`${o.users} accounts`} icon={Users} />
        <StatCard label="Transfers in progress" value={o.openTransfers} icon={ArrowRightLeft} />
        <StatCard label="Verified businesses" value={o.businesses.verified ?? 0} hint={`${o.businesses.pending_review ?? 0} waiting for review`} icon={Briefcase} tone={o.businesses.pending_review ? "lime" : "default"} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title="Needs attention" />
          <ul className="divide-y divide-line border-t border-line text-sm">
            <li>
              <Link href="/platform/businesses?status=pending_review" className="flex items-center gap-3 px-5 py-3 hover:bg-raised">
                <Briefcase className="size-4 text-ink-subtle" />
                <span className="flex-1">Businesses waiting for verification</span>
                <span className="tabular font-semibold">{o.businesses.pending_review ?? 0}</span>
              </Link>
            </li>
            <li>
              <Link href="/platform/reviews" className="flex items-center gap-3 px-5 py-3 hover:bg-raised">
                <Flag className="size-4 text-ink-subtle" />
                <span className="flex-1">Reported reviews</span>
                <span className="tabular font-semibold">{o.reportedReviews}</span>
              </Link>
            </li>
          </ul>
        </Card>
        <Card>
          <CardHeader title="Recent platform actions" />
          {o.recentActions.length === 0 ? (
            <EmptyState icon={Flag} title="Nothing yet" description="Verification and moderation decisions are logged here." className="py-8" />
          ) : (
            <ul className="divide-y divide-line border-t border-line text-sm">
              {o.recentActions.map((a) => (
                <li key={a._id} className="flex items-center gap-3 px-5 py-2.5">
                  <span className="flex-1">{ACTION_LABELS[a.action] ?? a.action}</span>
                  <time className="shrink-0 text-[12px] text-ink-subtle" dateTime={a.createdAt.toISOString()}>
                    {a.createdAt.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}
                  </time>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}
