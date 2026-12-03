import { randomUUID } from "node:crypto";
import type { Db } from "mongodb";
import { resolveGymContext, type GymContext } from "@/server/auth/context";
import { resolveSession } from "@/server/auth/session";
import { ensureIndexes } from "@/server/db/indexes";
import { mongoDb } from "@/server/db/mongo";
import { registerGymOwner } from "@/server/modules/auth/service";
import { seedExerciseLibrary } from "../../scripts/lib/db-tasks";

/** Direct database access for test setup and assertions (no tenant scope). */
export function testDb(): Promise<Db> {
  return mongoDb();
}

let prepared = false;

/** Empties every collection (keeping the global exercise library) and makes sure indexes exist. */
export async function resetDb() {
  const db = await mongoDb();
  if (!prepared) {
    await ensureIndexes(db);
    prepared = true;
  }
  for (const { name } of await db.listCollections({}, { nameOnly: true }).toArray()) {
    if (name.startsWith("system.")) continue;
    await db.collection(name).deleteMany(name === "exercises" ? { gymId: { $ne: null } } : {});
  }
  if ((await db.collection("exercises").countDocuments({ gymId: null })) === 0) await seedExerciseLibrary(db);
}

export const meta = { ip: "127.0.0.1", userAgent: "vitest" };

let seq = 0;
const runPrefix = String(100 + Math.floor(Math.random() * 900));
/** Unique valid Indian mobile number within this test process. */
export function uniquePhone(): string {
  seq += 1;
  return `+919${runPrefix}${String(seq).padStart(6, "0")}`;
}

/** Registers a new gym owner and returns their gym context. */
export async function newGym(name = "Test Gym") {
  const phone = uniquePhone();
  const reg = await registerGymOwner(
    { fullName: `${name} Owner`, email: null, phone, password: "password123", gymName: name, city: "Kochi", accessCode: null },
    meta,
  );
  const ctx = await contextFor(reg.token);
  return { ...reg, phone, ctx };
}

export async function contextFor(token: string, gymId?: string): Promise<GymContext> {
  const session = await resolveSession(token);
  if (!session) throw new Error("no session");
  const r = await resolveGymContext(session, gymId);
  if (r.kind !== "ok") throw new Error(`no gym context: ${r.kind}`);
  return r.ctx;
}

/** Inserts a past check-in directly (history for reports and streaks). */
export async function addVisit(gymId: string, memberId: string, checkInAt: Date, opts: { method?: "qr" | "manual"; checkOutAt?: Date | null } = {}) {
  const { localDateOf, localHourOf } = await import("@/server/modules/gym-time");
  const gym = await (await testDb()).collection<{ _id: string; timezone: string }>("gyms").findOne({ _id: gymId });
  const tz = gym?.timezone ?? "Asia/Kolkata";
  await (await testDb()).collection("attendance").insertOne({
    _id: randomUUID() as never,
    gymId,
    memberId,
    checkInAt,
    checkInDate: localDateOf(checkInAt, tz),
    checkInHour: localHourOf(checkInAt, tz),
    checkOutAt: opts.checkOutAt ?? null,
    method: opts.method ?? "qr",
    overrideReason: null,
    recordedByUserId: null,
    selfScan: false,
    createdAt: checkInAt,
  });
}
