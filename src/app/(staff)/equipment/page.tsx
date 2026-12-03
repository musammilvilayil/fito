import { Boxes, Dumbbell, Layers, Wrench } from "lucide-react";
import type { Metadata } from "next";
import { PageHeader, StatCard } from "@/components/ui/page";
import { hasPermission, inGym } from "@/server/auth/context";
import { requireStaffContext } from "@/server/auth/page";
import { listEquipment, listFaultReports } from "@/server/modules/equipment/service";
import { gymToday } from "@/server/modules/members/service";
import { sequential } from "@/server/db/scope";
import { FaultReports } from "./equipment-care";
import { EquipmentManager } from "./equipment-manager";

export const metadata: Metadata = { title: "Equipment" };

export default async function EquipmentPage() {
  const ctx = await requireStaffContext();
  const canManage = hasPermission(ctx, "equipment.manage");
  const [list, reports] = await inGym(ctx, (tx) => sequential(() => listEquipment(tx, ctx), () => listFaultReports(tx, ctx, { open: true })));
  return (
    <>
      <PageHeader
        title="Equipment"
        description={
          canManage
            ? "Everything on your gym floor. Search the catalogue, add what you have and set how many."
            : "Everything on the gym floor. Owners, managers and trainers keep this list up to date."
        }
      />
      <div className="mb-6 grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <StatCard label="Items on the list" value={list.items.length} icon={Layers} tone="lime" />
        <StatCard label="Pieces in total" value={list.totalPieces} icon={Boxes} />
        <StatCard label="Out of service" value={list.outOfService} icon={Wrench} tone={list.outOfService ? "danger" : "default"} hint={reports.length ? `${reports.length} open fault report${reports.length === 1 ? "" : "s"}` : "No open fault reports"} />
        <StatCard
          label="Workouts can use"
          value={list.workoutEquipment.length}
          icon={Dumbbell}
          hint={list.workoutEquipment.length ? list.workoutEquipment.join(", ") : "Add equipment to choose"}
          className="col-span-2 xl:col-span-1"
        />
      </div>
      <div className="space-y-6">
        <EquipmentManager initial={list.items} canManage={canManage} today={gymToday(ctx)} />
        {(canManage || reports.length > 0) && (
          <FaultReports
            canManage={canManage}
            reports={reports.map((r) => ({ id: r.id, equipmentName: r.equipmentName, reportedByName: r.reportedByName, description: r.description, status: r.status, resolution: r.resolution, createdAt: r.createdAt.toISOString() }))}
          />
        )}
      </div>
    </>
  );
}
