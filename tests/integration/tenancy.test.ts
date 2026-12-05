import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { inGym } from "@/server/auth/context";
import { ScopeError, withScope } from "@/server/db/scope";
import { COLLECTION_SCOPES } from "@/server/db/types";
import { createCustomExercise, searchExercises } from "@/server/modules/exercises/service";
import { listStaff } from "@/server/modules/staff/service";
import { exerciseQuery } from "@/shared/schemas/workout";
import { newGym, resetDb, testDb } from "../support/db";

/**
 * MongoDB has no row-level security, so FITO isolates gyms in one place
 * (src/server/db/scope.ts). These tests pin that layer down: unfiltered
 * reads stay inside the gym, writes can't reach another gym, nothing
 * gym-owned is reachable without a gym in scope, and the escape hatches
 * are only used where they are reviewed.
 */

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? sourceFiles(path) : /\.(ts|tsx)$/.test(name) ? [path] : [];
  });
}

const isScopeError = (e: unknown) => e instanceof ScopeError || (e as Error)?.name === "ScopeError";

describe("tenant isolation (MongoDB scope layer)", () => {
  beforeEach(resetDb);

  it("keeps the list of collections without tenant filtering short and reviewed", () => {
    const global = Object.entries(COLLECTION_SCOPES)
      .filter(([, scope]) => scope === "global")
      .map(([name]) => name)
      .sort();
    // Adding to this list needs a review: these collections are filtered only by the code that reads them.
    expect(global).toEqual(["businessPartners", "gymTransfers", "gyms", "partnerEnquiries", "partnerReviews", "partnerServices", "rateLimits", "sessions", "users"]);
  });

  it("hides one gym's documents from another even without a filter", async () => {
    const a = await newGym("Gym A");
    const b = await newGym("Gym B");

    // Deliberately unfiltered reads: the scope still limits them.
    const seenByA = await withScope({ userId: a.ctx.user.id, gymId: a.ctx.gym.id }, (tx) => tx.gymStaff.find().toArray());
    expect(seenByA.map((s) => s.gymId)).toEqual([a.ctx.gym.id]);
    const countedByB = await withScope({ userId: b.ctx.user.id, gymId: b.ctx.gym.id }, (tx) => tx.gymStaff.countDocuments());
    expect(countedByB).toBe(1);
    const aggregated = await withScope({ gymId: b.ctx.gym.id }, (tx) => tx.gymStaff.aggregate([{ $group: { _id: "$gymId" } }]).toArray());
    expect(aggregated.map((g) => g._id)).toEqual([b.ctx.gym.id]);

    // Writing into another gym is refused.
    const insert = await withScope({ userId: b.ctx.user.id, gymId: b.ctx.gym.id }, (tx) =>
      tx.gymStaff.insertOne({ gymId: a.ctx.gym.id, role: "trainer", fullName: "Intruder", phone: "+919999999999" } as never),
    ).catch((e) => e);
    expect(isScopeError(insert)).toBe(true);

    // Naming another gym in a filter is a bug and fails loudly.
    const named = await withScope({ gymId: b.ctx.gym.id }, (tx) => tx.gymStaff.updateMany({ gymId: a.ctx.gym.id }, { $set: { fullName: "hacked" } })).catch((e) => e);
    expect(isScopeError(named)).toBe(true);

    // An unfiltered update only reaches the scoped gym, and can't move documents between gyms.
    const updated = await withScope({ gymId: b.ctx.gym.id }, (tx) => tx.gymStaff.updateMany({}, { $set: { fullName: "renamed" } }));
    expect(updated.modifiedCount).toBe(1);
    const moved = await withScope({ gymId: b.ctx.gym.id }, (tx) => tx.gymStaff.updateMany({}, { $set: { gymId: a.ctx.gym.id } })).catch((e) => e);
    expect(isScopeError(moved)).toBe(true);
    const replaced = await withScope({ gymId: b.ctx.gym.id }, (tx) => tx.gymStaff.updateOne({}, [{ $set: { gymId: a.ctx.gym.id } }] as never)).catch((e) => e);
    expect(isScopeError(replaced)).toBe(true);

    const aStaff = await inGym(a.ctx, (tx) => listStaff(tx, a.ctx));
    expect(aStaff.map((s) => s.fullName)).toEqual(["Gym A Owner"]);
  });

  it("fails closed: gym-owned collections are unreachable without a gym in scope", async () => {
    await newGym("Gym A");
    const err = await withScope({}, (tx) => tx.gymStaff.find().toArray()).catch((e) => e);
    expect(isScopeError(err)).toBe(true);
    const userless = await withScope({ gymId: "x" }, (tx) => tx.assistantThreads.find().toArray()).catch((e) => e);
    expect(isScopeError(userless)).toBe(true);
  });

  it("refuses aggregation stages that read other collections", async () => {
    const a = await newGym("Gym A");
    const err = await withScope({ gymId: a.ctx.gym.id }, async (tx) =>
      tx.members.aggregate([{ $lookup: { from: "members", localField: "gymId", foreignField: "gymId", as: "all" } }]).toArray(),
    ).catch((e) => e);
    expect(isScopeError(err)).toBe(true);
  });

  it("keeps assistant conversations private to the person, within the gym", async () => {
    const a = await newGym("Gym A");
    const now = new Date();
    const thread = { persona: "staff", configHash: "x", title: "Mine", contextDate: null, nextSeq: 1, createdAt: now, updatedAt: now } as never;
    await withScope({ gymId: a.ctx.gym.id, userId: a.ctx.user.id }, (tx) => tx.assistantThreads.insertOne(thread));
    const other = await withScope({ gymId: a.ctx.gym.id, userId: "someone-else" }, (tx) => tx.assistantThreads.find().toArray());
    expect(other).toEqual([]);
    const own = await withScope({ gymId: a.ctx.gym.id, userId: a.ctx.user.id }, (tx) => tx.assistantThreads.find().toArray());
    expect(own.map((t) => t.title)).toEqual(["Mine"]);
  });

  it("shares the global exercise library read-only and keeps custom exercises in their gym", async () => {
    const a = await newGym("Gym A");
    const b = await newGym("Gym B");
    const custom = await inGym(a.ctx, (tx) =>
      createCustomExercise(tx, a.ctx, { name: "Gym A Sled Push", category: "strength", equipment: "other", level: "beginner", primaryMuscles: ["quadriceps"], instructions: null, videoUrl: null } as never),
    );
    const search = (ctx: typeof a.ctx) => inGym(ctx, (tx) => searchExercises(tx, ctx, exerciseQuery.parse({ q: "Sled Push" })));
    expect((await search(a.ctx)).items.map((i) => i.id)).toContain(custom.id);
    expect((await search(b.ctx)).items.map((i) => i.id)).not.toContain(custom.id);
    // A gym can't change the shared library.
    const changed = await withScope({ gymId: b.ctx.gym.id }, (tx) => tx.exercises.updateMany({}, { $set: { name: "x" } }));
    expect(changed.matchedCount).toBe(0);
    const global = await (await testDb()).collection("exercises").countDocuments({ gymId: null, name: "x" });
    expect(global).toBe(0);
  });

  it("uses the escape hatches only in reviewed files", () => {
    // tx.unscoped() replaces the old SECURITY DEFINER functions; forGym()/forUser()
    // cross into another gym's scope. Each use must be justified where it happens.
    const allowed: Record<string, string[]> = {
      "unscoped(": [
        "src/server/auth/context.ts", // which gyms am I in (before a gym is chosen)
        "src/server/modules/audit.ts", // platform-level audit rows (gymId null)
        "src/server/modules/auth/service.ts", // invite tokens, password reset lookups
        "src/server/modules/auth/member-signup.ts", // "already a member elsewhere?" check
        "src/server/modules/transfers/service.ts", // Gym Transfer spans two gyms
        "src/server/modules/business/service.ts", // platform admin and partner stats
        "src/server/modules/platform/service.ts", // platform admin console
        "src/server/modules/payments/online.ts", // platform settlement totals across gyms
      ],
      "forGym(": [
        "src/server/auth/session.ts",
        "src/server/modules/attendance/self-scan.ts",
        "src/server/modules/audit.ts",
        "src/server/modules/auth/service.ts",
        "src/server/modules/auth/member-signup.ts",
        "src/server/modules/counters.ts",
        "src/server/modules/notifications/service.ts",
        "src/server/modules/transfers/service.ts",
        "src/server/modules/business/service.ts",
      ],
    };
    const files = sourceFiles("src").filter((f) => f !== "src/server/db/scope.ts");
    for (const [needle, ok] of Object.entries(allowed)) {
      const users = files.filter((f) => readFileSync(f, "utf8").includes(`.${needle}`));
      expect(users.filter((f) => !ok.includes(f)), `${needle} used outside the reviewed files`).toEqual([]);
    }
    // Pages and API routes never touch collections directly without a scope.
    const raw = files.filter((f) => f.startsWith("src/app/") && /mongoDb\(|mongoClient\(/.test(readFileSync(f, "utf8")));
    expect(raw).toEqual([]);
  });
});
