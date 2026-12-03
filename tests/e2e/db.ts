import { MongoClient, type Db } from "mongodb";

/**
 * Direct database access for E2E setup (local/CI databases only): the same
 * MONGODB_URI / MONGODB_DB the app under test uses, or E2E_MONGODB_URI.
 */
export async function withE2eDb<T>(fn: (db: Db) => Promise<T>): Promise<T> {
  const uri = process.env.E2E_MONGODB_URI ?? process.env.MONGODB_URI ?? "mongodb://127.0.0.1:27017/?replicaSet=rs0";
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 5_000 });
  try {
    await client.connect();
    return await fn(client.db(process.env.E2E_MONGODB_DB ?? process.env.MONGODB_DB ?? "fito"));
  } finally {
    await client.close().catch(() => undefined);
  }
}
