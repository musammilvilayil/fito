/**
 * Database tasks shared by the setup, migrate, seed and test scripts. They
 * talk to MongoDB directly (no request scope), so keep them out of the app.
 */
import { readFile } from "node:fs/promises";
import { MongoClient, type Db } from "mongodb";
import { ensureIndexes } from "../../src/server/db/indexes";
import { COLLECTION_SCOPES, type CollectionName } from "../../src/server/db/types";

export { ensureIndexes };

/** Opens MONGODB_URI / MONGODB_DB (from the environment or .env.local). */
export async function openDb(opts: { uri?: string; db?: string } = {}): Promise<{ client: MongoClient; db: Db }> {
  const uri = opts.uri ?? process.env.MONGODB_URI;
  if (!uri) throw new Error("MONGODB_URI is not set (see .env.example).");
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 10_000, appName: "fito-scripts" });
  try {
    await client.connect();
  } catch (err) {
    await client.close().catch(() => undefined);
    throw new Error(`Can't reach MongoDB: ${err instanceof Error ? err.message : String(err)}`);
  }
  return { client, db: client.db(opts.db ?? process.env.MONGODB_DB ?? "fito") };
}

/** FITO needs transactions, which need a replica set (every Atlas cluster is one). */
export async function assertReplicaSet(db: Db) {
  const hello = (await db.admin().command({ hello: 1 })) as { setName?: string; msg?: string };
  if (!hello.setName && hello.msg !== "isdbgrid") {
    throw new Error(
      "This MongoDB server is a standalone instance. FITO uses transactions, which need a replica set: use MongoDB Atlas, or start a local server with --replSet rs0 and run rs.initiate().",
    );
  }
}

type ExerciseRow = {
  id: string;
  name: string;
  category: string;
  equipment: string;
  level: string;
  mechanic: string | null;
  force: string | null;
  primaryMuscles: string[];
  secondaryMuscles: string[];
  instructions: string[];
  images: string[];
  riskTags: string[];
};

/** Loads the global exercise library (db/seed/exercises.json). Safe to re-run: rows are upserted by id. */
export async function seedExerciseLibrary(db: Db): Promise<number> {
  const rows: ExerciseRow[] = JSON.parse(await readFile("db/seed/exercises.json", "utf8"));
  const now = new Date();
  for (let i = 0; i < rows.length; i += 500) {
    await db.collection("exercises").bulkWrite(
      rows.slice(i, i + 500).map(({ id, ...r }) => ({
        updateOne: {
          filter: { _id: id as never },
          update: {
            $set: { ...r, gymId: null, videoUrl: null, isActive: true },
            $setOnInsert: { createdAt: now },
          },
          upsert: true,
        },
      })),
      { ordered: false },
    );
  }
  return rows.length;
}

/** Every document that belongs to the given gyms, then the gyms themselves. */
export async function deleteGyms(db: Db, gymIds: string[]) {
  if (gymIds.length === 0) return;
  for (const [name, scope] of Object.entries(COLLECTION_SCOPES) as [CollectionName, string][]) {
    if (scope === "gym" || scope === "gymUser" || scope === "library") {
      await db.collection(name).deleteMany({ gymId: { $in: gymIds } });
    }
  }
  await db.collection("gymTransfers").deleteMany({ $or: [{ fromGymId: { $in: gymIds } }, { toGymId: { $in: gymIds } }] });
  await db.collection("gyms").deleteMany({ _id: { $in: gymIds as never[] } });
}

/** Deletes accounts that no longer belong to any gym (and their sessions). */
export async function deleteOrphanUsers(db: Db, filter: { ids?: string[]; emails?: string[] }) {
  const or: Record<string, unknown>[] = [];
  if (filter.ids?.length) or.push({ _id: { $in: filter.ids } });
  if (filter.emails?.length) or.push({ email: { $in: filter.emails.map((e) => e.toLowerCase()) } });
  if (or.length === 0) return;
  const candidates = await db.collection<{ _id: string }>("users").find({ $or: or }, { projection: { _id: 1 } }).toArray();
  for (const { _id } of candidates) {
    const staff = await db.collection("gymStaff").findOne({ userId: _id });
    const member = await db.collection("members").findOne({ userId: _id });
    if (staff || member) continue;
    await db.collection("sessions").deleteMany({ userId: _id });
    await db.collection<{ _id: string }>("users").deleteOne({ _id });
  }
}
