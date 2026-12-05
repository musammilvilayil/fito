import "server-only";
import { MongoClient, type Db } from "mongodb";
import { env } from "../env";
import { logger } from "../logger";
import { ensureExerciseLibrary } from "./exercise-library";
import { ensureSchema, SCHEMA_VERSION } from "./indexes";

type Cache = { client?: MongoClient; connecting?: Promise<MongoClient> };
// Cached on globalThis so development hot reloads and warm serverless
// invocations (Vercel) reuse one connection pool instead of opening new ones.
const globalCache = globalThis as unknown as { __fitoMongo?: Cache };
const cache: Cache = (globalCache.__fitoMongo ??= {});

/** Shared MongoDB client (MongoDB Atlas in production). */
export async function mongoClient(): Promise<MongoClient> {
  if (cache.client) return cache.client;
  cache.connecting ??= (async () => {
    const e = env();
    const client = new MongoClient(e.MONGODB_URI, {
      maxPoolSize: e.MONGODB_POOL_MAX,
      // Serverless functions are short-lived: fail fast instead of hanging a request.
      serverSelectionTimeoutMS: 10_000,
      connectTimeoutMS: 10_000,
      retryWrites: true,
      appName: "fito",
    });
    await client.connect();
    // New collections, indexes and validation rules apply themselves on the
    // first connection after a deploy. A failure is logged, not fatal: the
    // app keeps serving with the indexes it has.
    try {
      const db = client.db(e.MONGODB_DB);
      if (await ensureSchema(db)) logger.info("db_schema_applied", { version: SCHEMA_VERSION });
      const loaded = await ensureExerciseLibrary(db);
      if (loaded) logger.info("exercise_library_loaded", { count: loaded });
      if (loaded === null) logger.warn("exercise_library_missing", {});
    } catch (err) {
      logger.error("db_schema_failed", { version: SCHEMA_VERSION, error: (err as Error).message });
    }
    cache.client = client;
    return client;
  })().catch((err) => {
    cache.connecting = undefined;
    throw err;
  });
  return cache.connecting;
}

export async function mongoDb(): Promise<Db> {
  return (await mongoClient()).db(env().MONGODB_DB);
}

/** Closes the shared client (scripts and tests). */
export async function closeMongo() {
  const client = cache.client ?? (cache.connecting ? await cache.connecting.catch(() => undefined) : undefined);
  cache.client = undefined;
  cache.connecting = undefined;
  await client?.close();
}
