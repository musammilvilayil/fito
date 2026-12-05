import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import type { Db } from "mongodb";

/*
 * The global exercise library (db/seed/exercises.json, from the
 * public-domain free-exercise-db). Global rows (gymId null) are read-only
 * for gyms; each gym adds its own exercises in the app.
 */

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

export const EXERCISE_LIBRARY_FILE = path.join(process.cwd(), "db", "seed", "exercises.json");

/** Upserts every library row by id. Safe to re-run. Returns the row count. */
export async function seedExerciseLibrary(db: Db, raw?: string): Promise<number> {
  const rows: ExerciseRow[] = JSON.parse(raw ?? (await readFile(EXERCISE_LIBRARY_FILE, "utf8")));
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

/**
 * Loads the library when the file changed since it was last loaded (kept in
 * `_fito_meta`). Returns the number of rows loaded, 0 when up to date, or
 * null when the file isn't deployed with the app.
 */
export async function ensureExerciseLibrary(db: Db): Promise<number | null> {
  let raw: string;
  try {
    raw = await readFile(EXERCISE_LIBRARY_FILE, "utf8");
  } catch {
    return null;
  }
  const version = createHash("sha256").update(raw).digest("hex").slice(0, 16);
  const meta = db.collection<{ _id: string; version: string; appliedAt: Date }>("_fito_meta");
  if ((await meta.findOne({ _id: "exercises" }))?.version === version) return 0;
  const n = await seedExerciseLibrary(db, raw);
  await meta.updateOne({ _id: "exercises" }, { $set: { version, appliedAt: new Date() } }, { upsert: true });
  return n;
}
