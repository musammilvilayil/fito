import { Megaphone } from "lucide-react";
import type { Metadata } from "next";
import { AnnouncementList } from "@/components/announcements/announcement-list";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page";
import { EmptyState } from "@/components/ui/states";
import { hasPermission, inGym } from "@/server/auth/context";
import { requireStaffContext } from "@/server/auth/page";
import { listAnnouncements } from "@/server/modules/announcements/service";
import { gymToday } from "@/server/modules/members/service";
import { AnnouncementForm } from "./announcement-form";

export const metadata: Metadata = { title: "Announcements" };

export default async function AnnouncementsPage() {
  const ctx = await requireStaffContext();
  const canManage = hasPermission(ctx, "announcements.manage");
  const rows = await inGym(ctx, (tx) => listAnnouncements(tx, ctx));
  const items = rows.map((a) => ({ id: a.id, title: a.title, body: a.body, audience: a.audience, pinned: a.pinned, createdByName: a.createdByName, createdAt: a.createdAt.toISOString(), expiresAt: a.expiresAt?.toISOString() ?? null }));
  return (
    <>
      <PageHeader title="Announcements" description="Holiday hours, events and notices. Members see them on their home screen; you choose whether to also send a notification." />
      <div className={canManage ? "grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px]" : ""}>
        <div className="min-w-0">
          {items.length === 0 ? (
            <Card>
              <EmptyState icon={Megaphone} title="No announcements" description={canManage ? "Post one to let members know about holidays, timings or events." : "Notices from the gym team show up here."} />
            </Card>
          ) : (
            <AnnouncementList items={items} canManage={canManage} />
          )}
        </div>
        {canManage && (
          <Card className="order-first h-fit lg:order-none">
            <CardHeader title="New announcement" />
            <CardBody>
              <AnnouncementForm today={gymToday(ctx)} />
            </CardBody>
          </Card>
        )}
      </div>
    </>
  );
}
