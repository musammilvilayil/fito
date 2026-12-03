import "server-only";
import type { z } from "zod";
import { CATALOG_BY_KEY, categoriesFrom, EQUIPMENT_GROUPS } from "@/shared/equipment-catalog";
import type {
  equipmentAddSchema,
  equipmentMaintenanceSchema,
  equipmentReportSchema,
  equipmentReportUpdateSchema,
  equipmentStatusSchema,
  equipmentUpdateSchema,
} from "@/shared/schemas/equipment";
import { hasPermission, requirePermission, type GymContext } from "../../auth/context";
import { withId, type Tx } from "../../db/scope";
import type { GymEquipmentDoc } from "../../db/types";
import { badRequest, conflict, forbidden, notFound, uniqueViolation } from "../../errors";
import { audit } from "../audit";
import { getGymProfile } from "../gyms/service";
import { notify, notifyStaff } from "../notifications/service";

/** How long a queue entry may sit at "using" before it's treated as finished. */
const USING_TIMEOUT_FACTOR = 3;

function toItem(r: GymEquipmentDoc, live?: { using: number; waiting: number }) {
  const using = live?.using ?? 0;
  const waiting = live?.waiting ?? 0;
  const status = r.status ?? "available";
  const free = Math.max(0, r.quantity - using);
  return {
    id: r._id,
    catalogKey: r.catalogKey,
    name: r.name,
    group: r.group,
    category: r.category,
    quantity: r.quantity,
    notes: r.notes,
    status,
    outOfServiceReason: r.outOfServiceReason ?? null,
    typicalUseMinutes: r.typicalUseMinutes ?? 10,
    lastServicedOn: r.lastServicedOn ?? null,
    nextServiceDue: r.nextServiceDue ?? null,
    /** Live state from the queue: available, in use (all pieces busy), queued, out of service. */
    liveState: status === "out_of_service" ? ("out_of_service" as const) : waiting > 0 ? ("queued" as const) : free === 0 ? ("in_use" as const) : ("available" as const),
    using,
    waiting,
    /** Rough minutes until a newcomer to the queue could start. */
    waitMinutes: status === "out_of_service" ? null : free > waiting ? 0 : Math.ceil(((waiting - free + 1) * (r.typicalUseMinutes ?? 10)) / Math.max(1, r.quantity)),
  };
}

/** Closes queue entries people forgot to finish. */
async function expireQueue(tx: Tx) {
  const usingRows = await tx.equipmentQueue.find({ status: "using" }, { projection: { equipmentId: 1, startedAt: 1 } }).toArray();
  if (usingRows.length === 0) return;
  const eq = new Map(
    (await tx.gymEquipment.find({ _id: { $in: usingRows.map((r) => r.equipmentId) } }, { projection: { typicalUseMinutes: 1 } }).toArray()).map(
      (e) => [e._id, e.typicalUseMinutes ?? 10],
    ),
  );
  const now = Date.now();
  for (const r of usingRows) {
    const limit = (eq.get(r.equipmentId) ?? 10) * USING_TIMEOUT_FACTOR * 60_000;
    if (r.startedAt && now - r.startedAt.getTime() > limit) {
      await tx.equipmentQueue.updateOne({ _id: r._id, status: "using" }, { $set: { status: "done", endedAt: new Date() } });
    }
  }
  // Waiting entries older than 2 hours are stale.
  await tx.equipmentQueue.updateMany({ status: "waiting", joinedAt: { $lt: new Date(now - 2 * 3_600_000) } }, { $set: { status: "left", endedAt: new Date() } });
}

async function liveCounts(tx: Tx) {
  const rows = await tx.equipmentQueue
    .aggregate<{ _id: { e: string; s: string }; n: number }>([
      { $match: { status: { $in: ["waiting", "using"] } } },
      { $group: { _id: { e: "$equipmentId", s: "$status" }, n: { $sum: 1 } } },
    ])
    .toArray();
  const live = new Map<string, { using: number; waiting: number }>();
  for (const r of rows) {
    const cur = live.get(r._id.e) ?? { using: 0, waiting: 0 };
    if (r._id.s === "using") cur.using += r.n;
    else cur.waiting += r.n;
    live.set(r._id.e, cur);
  }
  return live;
}

/** The gym's equipment, grouped like the catalogue, with live status. Anyone in the gym can see it. */
export async function listEquipment(tx: Tx, ctx: GymContext) {
  await expireQueue(tx);
  const rows = await tx.gymEquipment.find({}).sort({ name: 1 }).toArray();
  const live = await liveCounts(tx);
  const order = new Map<string, number>(EQUIPMENT_GROUPS.map((g, i) => [g, i]));
  rows.sort((a, b) => (order.get(a.group) ?? 99) - (order.get(b.group) ?? 99) || a.name.localeCompare(b.name));
  return {
    items: rows.map((r) => toItem(r, live.get(r._id))),
    totalPieces: rows.reduce((s, r) => s + r.quantity, 0),
    outOfService: rows.filter((r) => r.status === "out_of_service").length,
    workoutEquipment: rows.length ? categoriesFrom(rows.filter((r) => r.status !== "out_of_service")) : (ctx.gym.settings.availableEquipment ?? []),
  };
}

/** Workout plans only use exercises for equipment on the list (plus bodyweight). */
async function syncWorkoutEquipment(tx: Tx, ctx: GymContext) {
  const rows = await tx.gymEquipment.find({}, { projection: { category: 1 } }).toArray();
  if (rows.length === 0) return;
  const gym = await getGymProfile(tx, ctx);
  await tx.gyms.updateOne(
    { _id: ctx.gym.id },
    { $set: { settings: { ...gym.settings, availableEquipment: categoriesFrom(rows) }, updatedAt: new Date() } },
  );
}

export async function addEquipment(tx: Tx, ctx: GymContext, input: z.output<typeof equipmentAddSchema>) {
  requirePermission(ctx, "equipment.manage");
  let values: { catalogKey: string | null; name: string; category: string; group: string };
  if (input.catalogKey) {
    const c = CATALOG_BY_KEY.get(input.catalogKey);
    if (!c) throw badRequest("That isn't in the equipment catalogue.");
    values = { catalogKey: c.key, name: c.name, category: c.category, group: c.group };
  } else {
    values = { catalogKey: null, name: input.name!, category: input.category!, group: "Other" };
  }
  const nameKey = values.name.trim().toLowerCase();
  if (await tx.gymEquipment.exists({ nameKey })) throw conflict(`${values.name} is already on your list. Change its quantity instead.`);
  try {
    const now = new Date();
    const row = await tx.gymEquipment.insertOne({
      ...values,
      nameKey,
      quantity: input.quantity,
      notes: input.notes ?? null,
      status: "available",
      outOfServiceReason: null,
      typicalUseMinutes: 10,
      lastServicedOn: null,
      nextServiceDue: null,
      createdAt: now,
      updatedAt: now,
    });
    await syncWorkoutEquipment(tx, ctx);
    await audit(tx, ctx, "equipment.add", "equipment", row._id, { name: values.name, quantity: input.quantity });
    return withId(row);
  } catch (err) {
    if (uniqueViolation(err)) throw conflict(`${values.name} is already on your list.`);
    throw err;
  }
}

export async function updateEquipment(tx: Tx, ctx: GymContext, id: string, input: z.output<typeof equipmentUpdateSchema>) {
  requirePermission(ctx, "equipment.manage");
  const row = await tx.gymEquipment.findOneAndUpdate({ _id: id }, { $set: { quantity: input.quantity, notes: input.notes ?? null, updatedAt: new Date() } });
  if (!row) throw notFound("Equipment not found.");
  await audit(tx, ctx, "equipment.update", "equipment", id, { quantity: input.quantity });
  return withId(row);
}

export async function removeEquipment(tx: Tx, ctx: GymContext, id: string) {
  requirePermission(ctx, "equipment.manage");
  const row = await tx.gymEquipment.findOneAndDelete({ _id: id });
  if (!row) throw notFound("Equipment not found.");
  await tx.equipmentQueue.updateMany({ equipmentId: id, status: { $in: ["waiting", "using"] } }, { $set: { status: "left", endedAt: new Date() } });
  await syncWorkoutEquipment(tx, ctx);
  await audit(tx, ctx, "equipment.remove", "equipment", id, { name: row.name });
}

/** Out of service (for repair) or back in use. Waiting members are told. */
export async function setEquipmentStatus(tx: Tx, ctx: GymContext, id: string, input: z.output<typeof equipmentStatusSchema>) {
  requirePermission(ctx, "equipment.manage");
  const row = await tx.gymEquipment.findOneAndUpdate(
    { _id: id },
    { $set: { status: input.status, outOfServiceReason: input.status === "out_of_service" ? input.reason : null, updatedAt: new Date() } },
  );
  if (!row) throw notFound("Equipment not found.");
  if (input.status === "out_of_service") {
    const waiting = await tx.equipmentQueue.find({ equipmentId: id, status: { $in: ["waiting", "using"] } }).toArray();
    await tx.equipmentQueue.updateMany({ equipmentId: id, status: { $in: ["waiting", "using"] } }, { $set: { status: "left", endedAt: new Date() } });
    const memberUsers = await tx.members.find({ _id: { $in: waiting.map((w) => w.memberId) } }, { projection: { userId: 1 } }).toArray();
    await notify(
      tx,
      ctx,
      memberUsers.filter((m) => m.userId).map((m) => ({
        userId: m.userId!,
        type: "equipment.out_of_service",
        title: `${row.name} is out of service`,
        body: "You've been taken off the queue. Ask a trainer for an alternative exercise.",
        link: "/me/equipment",
      })),
    );
  }
  await audit(tx, ctx, "equipment.status", "equipment", id, { status: input.status, reason: input.reason });
  return toItem(row);
}

export async function setEquipmentMaintenance(tx: Tx, ctx: GymContext, id: string, input: z.output<typeof equipmentMaintenanceSchema>) {
  requirePermission(ctx, "equipment.manage");
  const row = await tx.gymEquipment.findOneAndUpdate({ _id: id }, { $set: { ...input, updatedAt: new Date() } });
  if (!row) throw notFound("Equipment not found.");
  await audit(tx, ctx, "equipment.maintenance", "equipment", id, input);
  return toItem(row);
}

/* ---------------------------------------------------------------- faults */

/** Anyone in the gym (members included) can report a fault. Staff who manage equipment are told. */
export async function reportFault(tx: Tx, ctx: GymContext, input: z.output<typeof equipmentReportSchema>) {
  const eq = await tx.gymEquipment.byId(input.equipmentId);
  if (!eq) throw notFound("Equipment not found.");
  const recent = await tx.equipmentReports.countDocuments({ reportedByUserId: ctx.user.id, createdAt: { $gt: new Date(Date.now() - 3_600_000) } });
  if (recent >= 5) throw badRequest("You've sent several reports in the last hour. Please tell the front desk instead.");
  const now = new Date();
  const row = await tx.equipmentReports.insertOne({
    equipmentId: eq._id,
    equipmentName: eq.name,
    reportedByUserId: ctx.user.id,
    reportedByName: ctx.user.fullName,
    description: input.description,
    status: "open",
    resolution: null,
    resolvedByUserId: null,
    createdAt: now,
    updatedAt: now,
    resolvedAt: null,
  });
  await notifyStaff(tx, ctx.gym.id, ["owner", "manager", "trainer"], {
    type: "equipment.fault",
    title: `Fault reported: ${eq.name}`,
    body: input.description,
    link: "/equipment",
  }, ctx.user.id);
  await audit(tx, ctx, "equipment.report", "equipment", eq._id, { reportId: row._id });
  return withId(row);
}

export async function listFaultReports(tx: Tx, ctx: GymContext, opts: { open?: boolean } = {}) {
  const mine = !hasPermission(ctx, "equipment.manage");
  const rows = await tx.equipmentReports
    .find({ ...(mine ? { reportedByUserId: ctx.user.id } : {}), ...(opts.open ? { status: { $ne: "resolved" } } : {}) })
    .sort({ createdAt: -1 })
    .limit(100)
    .toArray();
  return rows.map(withId);
}

export async function updateFaultReport(tx: Tx, ctx: GymContext, id: string, input: z.output<typeof equipmentReportUpdateSchema>) {
  requirePermission(ctx, "equipment.manage");
  if (input.status === "resolved" && !input.resolution) {
    throw badRequest("Say what was done.", { fieldErrors: { resolution: "Required to resolve" } });
  }
  const now = new Date();
  const row = await tx.equipmentReports.findOneAndUpdate(
    { _id: id },
    {
      $set: {
        status: input.status,
        resolution: input.resolution ?? null,
        updatedAt: now,
        ...(input.status === "resolved" ? { resolvedAt: now, resolvedByUserId: ctx.user.id } : { resolvedAt: null, resolvedByUserId: null }),
      },
    },
  );
  if (!row) throw notFound("Report not found.");
  if (input.status === "resolved") {
    await tx.gymEquipment.updateOne({ _id: row.equipmentId }, { $set: { lastServicedOn: now.toISOString().slice(0, 10), updatedAt: now } });
    await notify(tx, ctx, [
      { userId: row.reportedByUserId, type: "equipment.fixed", title: `${row.equipmentName}: your report was resolved`, body: input.resolution, link: "/me/equipment" },
    ]);
  }
  await audit(tx, ctx, "equipment.report_update", "equipment_report", id, { status: input.status });
  return withId(row);
}

/* ----------------------------------------------------------------- queue */

function requireMember(ctx: GymContext) {
  if (!ctx.memberId) throw forbidden("The equipment queue is for members.");
  return ctx.memberId;
}

/** The member joins the queue for a machine (or starts using it at once if one is free). */
export async function joinQueue(tx: Tx, ctx: GymContext, equipmentId: string) {
  const memberId = requireMember(ctx);
  await expireQueue(tx);
  const eq = await tx.gymEquipment.byId(equipmentId);
  if (!eq) throw notFound("Equipment not found.");
  if (eq.status === "out_of_service") throw badRequest(`${eq.name} is out of service right now.`);
  const today = new Date();
  const checkedIn = await tx.attendance.exists({ memberId, checkOutAt: null, checkInAt: { $gt: new Date(today.getTime() - 4 * 3_600_000) } });
  if (!checkedIn) throw badRequest("Check in at the gym first, then join the queue.");
  const live = (await liveCounts(tx)).get(equipmentId) ?? { using: 0, waiting: 0 };
  const startNow = live.waiting === 0 && live.using < eq.quantity;
  try {
    const row = await tx.equipmentQueue.insertOne({
      equipmentId,
      memberId,
      memberName: ctx.user.fullName,
      status: startNow ? "using" : "waiting",
      joinedAt: today,
      startedAt: startNow ? today : null,
      endedAt: null,
    });
    return { id: row._id, status: row.status, position: startNow ? 0 : live.waiting + 1 };
  } catch (err) {
    if (uniqueViolation(err)) throw conflict("You're already in a queue. Finish or leave it first.");
    throw err;
  }
}

/** Start (my turn), finish or leave. Finishing promotes the next person and tells them. */
export async function updateQueueEntry(tx: Tx, ctx: GymContext, entryId: string, action: "start" | "finish" | "leave") {
  const memberId = requireMember(ctx);
  const entry = await tx.equipmentQueue.findOne({ _id: entryId, memberId, status: { $in: ["waiting", "using"] } });
  if (!entry) throw notFound("You're not in this queue any more.");
  const now = new Date();
  if (action === "start") {
    const eq = await tx.gymEquipment.byId(entry.equipmentId);
    const live = (await liveCounts(tx)).get(entry.equipmentId) ?? { using: 0, waiting: 0 };
    if (eq && live.using >= eq.quantity) throw conflict("All of them are still in use.");
    await tx.equipmentQueue.updateOne({ _id: entryId }, { $set: { status: "using", startedAt: now } });
    return { status: "using" as const };
  }
  await tx.equipmentQueue.updateOne({ _id: entryId }, { $set: { status: action === "finish" ? "done" : "left", endedAt: now } });
  if (entry.status === "using") {
    const next = await tx.equipmentQueue.findOne({ equipmentId: entry.equipmentId, status: "waiting" }, { sort: { joinedAt: 1 } });
    if (next) {
      const nextMember = await tx.members.findOne({ _id: next.memberId }, { projection: { userId: 1 } });
      const eq = await tx.gymEquipment.findOne({ _id: entry.equipmentId }, { projection: { name: 1 } });
      if (nextMember?.userId) {
        await notify(tx, ctx, [
          { userId: nextMember.userId, type: "equipment.your_turn", title: `Your turn: ${eq?.name ?? "equipment"} is free`, link: "/me/equipment" },
        ]);
      }
    }
  }
  return { status: action === "finish" ? ("done" as const) : ("left" as const) };
}

/** The member's open queue entry, with their position. */
export async function myQueue(tx: Tx, ctx: GymContext) {
  if (!ctx.memberId) return null;
  await expireQueue(tx);
  const entry = await tx.equipmentQueue.findOne({ memberId: ctx.memberId, status: { $in: ["waiting", "using"] } });
  if (!entry) return null;
  const eq = await tx.gymEquipment.byId(entry.equipmentId);
  const ahead = entry.status === "waiting" ? await tx.equipmentQueue.countDocuments({ equipmentId: entry.equipmentId, status: "waiting", joinedAt: { $lt: entry.joinedAt } }) : 0;
  const live = (await liveCounts(tx)).get(entry.equipmentId) ?? { using: 0, waiting: 0 };
  const canStart = entry.status === "waiting" && ahead === 0 && eq !== null && live.using < eq.quantity;
  return {
    id: entry._id,
    equipmentId: entry.equipmentId,
    equipmentName: eq?.name ?? "Equipment",
    status: entry.status,
    position: entry.status === "waiting" ? ahead + 1 : 0,
    canStart,
    waitMinutes: eq ? Math.ceil((ahead * (eq.typicalUseMinutes ?? 10)) / Math.max(1, eq.quantity)) : null,
    joinedAt: entry.joinedAt,
    startedAt: entry.startedAt,
  };
}
