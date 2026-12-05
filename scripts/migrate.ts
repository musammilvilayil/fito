/**
 * Prepares a MongoDB database for FITO: creates every collection's indexes
 * and unique constraints (MongoDB creates collections on first write).
 * Idempotent: safe to run on every deploy.
 *
 *   MONGODB_URI=mongodb+srv://... npm run db:migrate
 */
import { existsSync } from "node:fs";
import { ensureSchema } from "../src/server/db/indexes";
import { assertReplicaSet, openDb } from "./lib/db-tasks";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");

async function main() {
  const { client, db } = await openDb();
  try {
    await assertReplicaSet(db);
    await ensureSchema(db, { force: true });
    console.log(`Indexes ready on database "${db.databaseName}".`);
  } finally {
    await client.close();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
