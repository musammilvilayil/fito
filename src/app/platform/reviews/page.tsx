import { Flag } from "lucide-react";
import type { Metadata } from "next";
import { Card } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page";
import { EmptyState } from "@/components/ui/states";
import { requirePlatformSession } from "@/server/auth/page";
import { reportedReviews } from "@/server/modules/business/service";
import { ModerationList } from "./moderation-list";

export const metadata: Metadata = { title: "Reported reviews" };

export default async function PlatformReviewsPage() {
  const session = await requirePlatformSession();
  const rows = await reportedReviews(session);
  return (
    <div>
      <PageHeader title="Reported reviews" description="Hide reviews that are abusive, off-topic or share someone's private information. Hidden reviews stop counting towards the rating." />
      {rows.length === 0 ? (
        <Card>
          <EmptyState icon={Flag} title="No reported reviews" description="Reviews flagged by providers or members appear here." />
        </Card>
      ) : (
        <ModerationList
          reviews={rows.map((r) => ({ id: r._id, businessName: r.businessName, userName: r.userName, rating: r.rating, text: r.text, status: r.status, createdAt: r.createdAt.toISOString() }))}
        />
      )}
    </div>
  );
}
