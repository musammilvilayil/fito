import "server-only";
import { MongoClient, type Db } from "mongodb";
import { env } from "../env";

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
