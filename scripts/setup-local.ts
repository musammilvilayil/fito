/**
 * One-step local setup on Windows, macOS or Linux:
 *
 *   npm run db:setup-local
 *
 * Uses MONGODB_URI from the environment or .env.local; without one it uses
 * a local MongoDB at mongodb://127.0.0.1:27017/?replicaSet=rs0. FITO needs
 * transactions, so a local server must run as a replica set:
 *
 *   docker run -d --name fito-mongo -p 27017:27017 mongo:8 --replSet rs0 --bind_ip_all
 *   docker exec fito-mongo mongosh --eval "rs.initiate({_id:'rs0',members:[{_id:0,host:'127.0.0.1:27017'}]})"
 *
 * A free MongoDB Atlas cluster works too: put its connection string in
 * .env.local as MONGODB_URI before running this.
 *
 * It creates indexes in the `fito` and `fito_test` databases, loads the
 * exercise library into both and writes .env.local if there isn't one.
 * Safe to re-run.
 */
import { existsSync, writeFileSync } from "node:fs";
import { assertReplicaSet, ensureIndexes, openDb, seedExerciseLibrary } from "./lib/db-tasks";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");

const LOCAL_URI = "mongodb://127.0.0.1:27017/?replicaSet=rs0";
const DATABASES = [process.env.MONGODB_DB ?? "fito", "fito_test"];

async function main() {
  const uri = process.env.MONGODB_URI ?? LOCAL_URI;
  for (const name of DATABASES) {
    const { client, db } = await openDb({ uri, db: name });
    try {
      await assertReplicaSet(db);
      await ensureIndexes(db);
      const n = await seedExerciseLibrary(db);
      console.log(`${name}: indexes ready, ${n} exercises loaded`);
    } finally {
      await client.close();
    }
  }

  // In GitHub Codespaces the browser reaches the app through a forwarded
  // https address; APP_URL must match it (sign-in checks the request origin).
  const codespace = process.env.CODESPACE_NAME && process.env.GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN;
  const appUrl = codespace ? `https://${process.env.CODESPACE_NAME}-3000.${process.env.GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN}` : "http://localhost:3000";
  if (!existsSync(".env.local")) {
    const env = [`MONGODB_URI=${uri}`, `MONGODB_DB=${DATABASES[0]}`, `APP_URL=${appUrl}`, "# Shows the demo logins on the sign-in page (local demo only).", "SHOW_DEMO_LOGINS=true", "# Add GEMINI_API_KEY=... to turn on AI features."];
    writeFileSync(".env.local", `# Local development only. Created by npm run db:setup-local.\n${env.join("\n")}\n`);
    console.log("Wrote .env.local");
  } else {
    console.log("Kept your existing .env.local.");
  }
  console.log(`\nDone. Next: npm run db:seed-demo, then npm run build and npm start, and open ${appUrl}`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
