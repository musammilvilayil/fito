/**
 * Loads the global exercise library (db/seed/exercises.json). Safe to
 * re-run: rows are upserted by id. Global rows (gymId null) are read-only
 * for gyms; each gym adds its own exercises in the app.
 *
 *   MONGODB_URI=mongodb+srv://... npm run db:seed-exercises
 */
import { existsSync } from "node:fs";
import { openDb, seedExerciseLibrary } from "./lib/db-tasks";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");

async function main() {
  const { client, db } = await openDb();
  try {
    console.log(`Seeded ${await seedExerciseLibrary(db)} exercises into "${db.databaseName}".`);
  } finally {
    await client.close();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
