import type { Metadata } from "next";
import { BATCH_HINTS, batchHoursOf } from "@/shared/batches";
import { MemberForm } from "@/components/members/member-form";
import { PageHeader } from "@/components/ui/page";
import { AccessDenied } from "@/components/ui/states";
import { formatPhone } from "@/shared/phone";
import { hasPermission, inGym } from "@/server/auth/context";
import { requireStaffContext } from "@/server/auth/page";
import { getMember } from "@/server/modules/members/service";
import { listTrainers } from "@/server/modules/staff/service";
import { sequential } from "@/server/db/scope";

export const metadata: Metadata = { title: "Edit member" };

export default async function EditMemberPage({ params }: PageProps<"/members/[id]/edit">) {
  const { id } = await params;
  const ctx = await requireStaffContext();
  if (!hasPermission(ctx, "members.manage")) return <AccessDenied />;
  const [member, trainers] = await inGym(ctx, (tx) => sequential(() => getMember(tx, ctx, id), () => listTrainers(tx, ctx)));
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title={`Edit ${member.fullName}`} description={member.memberCode} />
      <MemberForm
        mode="edit"
        memberId={member.id}
        gymName={ctx.gym.name}
        trainers={trainers}
        canAssignTrainer={hasPermission(ctx, "members.assign_trainer")}
        batchHours={batchHoursOf(ctx.gym.settings)}
        batchHint={BATCH_HINTS[ctx.gym.settings.batchPolicy ?? "warn"]}
        initial={{
          fullName: member.fullName,
          phone: formatPhone(member.phone),
          email: member.email ?? "",
          gender: (member.gender ?? "") as never,
          dateOfBirth: member.dateOfBirth ?? "",
          address: member.address ?? "",
          emergencyContactName: member.emergencyContactName ?? "",
          emergencyContactPhone: formatPhone(member.emergencyContactPhone),
          notes: member.notes ?? "",
          joinedOn: member.joinedOn,
          assignedTrainerId: member.assignedTrainerId ?? "",
          batch: member.batch,
        }}
      />
    </div>
  );
}
