import { existsSync } from "node:fs";
import { withE2eDb } from "./db";

/**
 * E2E runs register many gyms from one IP, which trips FITO's real rate
 * limits. Clear the counters before a run (local/CI databases only).
 */
export default async function globalSetup() {
  if (existsSync(".env.local")) process.loadEnvFile(".env.local");
  try {
    await withE2eDb((db) => db.collection("rateLimits").deleteMany({}));
  } catch (err) {
    console.warn(`Could not reset rate limits (${(err as Error).message}); tests may hit 429s.`);
  }
}
