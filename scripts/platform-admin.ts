/**
 * Grants or revokes FITO platform-admin access (verification of business
 * partners, review moderation, platform overview). There is no default
 * admin account: an operator runs this against the database.
 *
 *   npm run platform:admin -- grant someone@example.com
 *   npm run platform:admin -- revoke +919800000000
 */
import { existsSync } from "node:fs";
import { openDb } from "./lib/db-tasks";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");

async function main() {
  const [action, identifier] = process.argv.slice(2);
  if ((action !== "grant" && action !== "revoke") || !identifier) {
    throw new Error("Usage: npm run platform:admin -- grant|revoke <email or +91 phone>");
  }
  const filter = identifier.includes("@") ? { email: identifier.trim().toLowerCase() } : { phone: identifier.replace(/[\s-]/g, "") };
  const { client, db } = await openDb();
  try {
    const users = db.collection<{ _id: string; fullName: string; isPlatformAdmin: boolean }>("users");
    const r = await users.findOneAndUpdate(filter, { $set: { isPlatformAdmin: action === "grant", updatedAt: new Date() } }, { returnDocument: "after" });
    if (!r) throw new Error("No FITO account with that email or phone. They need to sign up first.");
    await db.collection<{ _id: string }>("auditLogs").insertOne({
      _id: crypto.randomUUID(),
      gymId: null,
      actorUserId: null,
      action: `platform_admin.${action}`,
      entityType: "user",
      entityId: r._id,
      metadata: { via: "script" },
      createdAt: new Date(),
    } as never);
    console.log(`${r.fullName} ${action === "grant" ? "is now" : "is no longer"} a platform admin.`);
  } finally {
    await client.close();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
