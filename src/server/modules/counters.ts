import "server-only";
import type { Tx } from "../db/scope";

/**
 * Gap-free per-gym sequence (receipt numbers, member codes). The increment
 * happens inside the request's transaction: concurrent requests conflict on
 * the counter document and MongoDB retries one of them, and a rolled-back
 * request gives its number back.
 */
export async function nextCounter(tx: Tx, gymId: string, name: string): Promise<number> {
  const doc = await tx.forGym(gymId).counters.findOneAndUpdate(
    { _id: `${gymId}:${name}` },
    { $inc: { value: 1 }, $setOnInsert: { name } },
    { upsert: true },
  );
  return doc!.value;
}
