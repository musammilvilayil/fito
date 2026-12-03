import { Star } from "lucide-react";
import type { Metadata } from "next";
import { Card } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page";
import { EmptyState } from "@/components/ui/states";
import { partnerReviewsForOwner } from "@/server/modules/business/service";
import { requireMyBusiness } from "../data";
import { ReviewList } from "./review-list";

export const metadata: Metadata = { title: "Reviews" };

export default async function PartnerReviewsPage() {
  const { session, stats } = await requireMyBusiness();
  const reviews = await partnerReviewsForOwner(session);
  return (
    <div>
      <PageHeader
        title="Reviews"
        description={stats.rating ? `${stats.rating} out of 5 from ${stats.ratingCount} review${stats.ratingCount === 1 ? "" : "s"}. Only members you replied to can review you.` : "Only members you replied to can review you."}
      />
      {reviews.length === 0 ? (
        <Card>
          <EmptyState icon={Star} title="No reviews yet" description="Members can leave a review once you've replied to their enquiry." />
        </Card>
      ) : (
        <ReviewList reviews={reviews.map((r) => ({ id: r._id, userName: r.userName, rating: r.rating, text: r.text, status: r.status, reported: r.reported, createdAt: r.createdAt.toISOString() }))} />
      )}
    </div>
  );
}
