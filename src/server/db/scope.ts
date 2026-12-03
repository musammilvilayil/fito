import "server-only";
import { randomUUID } from "node:crypto";
import type {
  AggregateOptions,
  ClientSession,
  Collection,
  CountDocumentsOptions,
  Db,
  DeleteOptions,
  Document,
  Filter,
  FindOneAndUpdateOptions,
  FindOptions,
  UpdateFilter,
  UpdateOptions,
} from "mongodb";
import { mongoClient, mongoDb } from "./mongo";
import { COLLECTION_SCOPES, type CollectionName, type Docs } from "./types";

/**
 * Tenant isolation for MongoDB.
 *
 * MongoDB has no row-level security, so FITO enforces the same rule in one
 * place: every gym-owned collection is reached through a ScopedCollection
 * that adds `gymId` to every filter, stamps it on every insert and refuses
 * updates that would move a document to another gym. Without a gym in scope
 * these collections are unreachable (fail closed), so a forgotten filter
 * can't leak another gym's data.
 */

export type DbScope = { userId?: string | null; gymId?: string | null };

type AnyDoc = { _id: string };
/** Insert shape: `_id` and the scope fields are optional (filled in). */
export type NewDoc<T extends AnyDoc> = Omit<T, "_id" | "gymId"> & { _id?: string; gymId?: T extends { gymId: infer G } ? G : never };

export class ScopeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ScopeError";
  }
}

type Guard = {
  /** Filter for reads. */
  read(filter: Document): Document;
  /** Filter for updates and deletes. */
  write(filter: Document): Document;
  /** Fields to stamp on inserts. */
  stamp(doc: Document): Document;
  /** Fields an update may not change. */
  locked: readonly string[];
};

function requireGym(scope: DbScope, name: string): string {
  if (!scope.gymId) throw new ScopeError(`"${name}" is gym-owned: open it with a gym in scope.`);
  return scope.gymId;
}

function requireUser(scope: DbScope, name: string): string {
  if (!scope.userId) throw new ScopeError(`"${name}" is private to a user: open it with a user in scope.`);
  return scope.userId;
}

function pin(filter: Document, field: string, value: unknown, name: string): Document {
  if (field in filter && filter[field] !== value) {
    // A filter that names another gym (or user) is a bug, never a feature.
    if (typeof filter[field] !== "object" || filter[field] === null) {
      throw new ScopeError(`"${name}" query for ${field}=${String(filter[field])} is outside the current scope.`);
    }
    return { $and: [filter, { [field]: value }] };
  }
  return { ...filter, [field]: value };
}

function guardFor(name: CollectionName, scope: DbScope): Guard {
  const kind = COLLECTION_SCOPES[name];
  switch (kind) {
    case "gym": {
      const gymId = requireGym(scope, name);
      const f = (filter: Document) => pin(filter, "gymId", gymId, name);
      return {
        read: f,
        write: f,
        stamp: (doc) => {
          if (doc.gymId !== undefined && doc.gymId !== gymId) throw new ScopeError(`Insert into "${name}" for another gym.`);
          return { ...doc, gymId };
        },
        locked: ["gymId"],
      };
    }
    case "gymUser": {
      const gymId = requireGym(scope, name);
      const userId = requireUser(scope, name);
      const f = (filter: Document) => pin(pin(filter, "gymId", gymId, name), "userId", userId, name);
      return {
        read: f,
        write: f,
        stamp: (doc) => {
          if ((doc.gymId !== undefined && doc.gymId !== gymId) || (doc.userId !== undefined && doc.userId !== userId)) {
            throw new ScopeError(`Insert into "${name}" outside the current scope.`);
          }
          return { ...doc, gymId, userId };
        },
        locked: ["gymId", "userId"],
      };
    }
    case "library": {
      // Global rows (gymId null) are readable by every gym; writes only reach the gym's own rows.
      const gymId = scope.gymId ?? null;
      return {
        read: (filter) => ({ $and: [filter, { gymId: { $in: gymId ? [null, gymId] : [null] } }] }),
        write: (filter) => pin(filter, "gymId", requireGym(scope, name), name),
        stamp: (doc) => {
          const g = requireGym(scope, name);
          if (doc.gymId !== undefined && doc.gymId !== g) throw new ScopeError(`Insert into "${name}" for another gym.`);
          return { ...doc, gymId: g };
        },
        locked: ["gymId"],
      };
    }
    case "global":
      return { read: (f) => f, write: (f) => f, stamp: (d) => d, locked: [] };
  }
}

function assertUpdateKeepsScope(update: Document | Document[], locked: readonly string[], name: string) {
  if (locked.length === 0) return;
  if (Array.isArray(update)) throw new ScopeError(`Pipeline updates are not allowed on "${name}".`);
  for (const [op, fields] of Object.entries(update)) {
    if (!op.startsWith("$") || typeof fields !== "object" || fields === null) {
      throw new ScopeError(`Replacement updates are not allowed on "${name}".`);
    }
    if (op === "$setOnInsert") continue;
    for (const key of Object.keys(fields)) {
      if (locked.includes(key.split(".")[0]!)) throw new ScopeError(`"${name}" updates can't change ${key}.`);
    }
  }
}

/** A collection seen through the request's scope. */
export class ScopedCollection<T extends AnyDoc> {
  constructor(
    private readonly col: Collection<T>,
    private readonly guard: Guard,
    private readonly session: ClientSession | undefined,
    readonly name: CollectionName,
  ) {}

  private opts<O extends object>(o?: O): O & { session?: ClientSession } {
    return { ...(o ?? ({} as O)), session: this.session };
  }

  find(filter: Filter<T> = {}, options?: FindOptions) {
    return this.col.find(this.guard.read(filter) as Filter<T>, this.opts(options));
  }

  findOne(filter: Filter<T> = {}, options?: FindOptions) {
    return this.col.findOne(this.guard.read(filter) as Filter<T>, this.opts(options)) as Promise<T | null>;
  }

  /** Loads one document by id (in scope), or null. */
  byId(id: string | null | undefined) {
    if (!id) return Promise.resolve(null);
    return this.findOne({ _id: id } as Filter<T>);
  }

  countDocuments(filter: Filter<T> = {}, options?: CountDocumentsOptions) {
    return this.col.countDocuments(this.guard.read(filter) as Filter<T>, this.opts(options));
  }

  exists(filter: Filter<T>) {
    return this.col.findOne(this.guard.read(filter) as Filter<T>, this.opts({ projection: { _id: 1 } })).then(Boolean);
  }

  async distinct<K extends keyof T & string>(key: K, filter: Filter<T> = {}): Promise<T[K][]> {
    return (await this.col.distinct(key, this.guard.read(filter) as Filter<T>, this.opts({}))) as T[K][];
  }

  /**
   * Aggregation limited to the scope. Stages that read other collections
   * ($lookup, $unionWith, $graphLookup) would escape the scope, so they're refused.
   */
  aggregate<R extends Document = Document>(pipeline: Document[], options?: AggregateOptions) {
    for (const stage of pipeline) {
      const op = Object.keys(stage)[0];
      if (op === "$lookup" || op === "$unionWith" || op === "$graphLookup" || op === "$out" || op === "$merge") {
        throw new ScopeError(`${op} is not allowed in scoped aggregations on "${this.name}".`);
      }
    }
    return this.col.aggregate<R>([{ $match: this.guard.read({}) }, ...pipeline], this.opts(options));
  }

  async insertOne(doc: NewDoc<T>): Promise<T> {
    const full = this.guard.stamp({ _id: randomUUID(), ...doc }) as unknown as T;
    await this.col.insertOne(full as never, this.opts({}));
    return full;
  }

  async insertMany(docs: NewDoc<T>[]): Promise<T[]> {
    if (docs.length === 0) return [];
    const full = docs.map((d) => this.guard.stamp({ _id: randomUUID(), ...d }) as unknown as T);
    await this.col.insertMany(full as never[], this.opts({ ordered: true }));
    return full;
  }

  updateOne(filter: Filter<T>, update: UpdateFilter<T>, options?: UpdateOptions) {
    assertUpdateKeepsScope(update as Document, this.guard.locked, this.name);
    return this.col.updateOne(this.guard.write(filter) as Filter<T>, update, this.opts(options));
  }

  updateMany(filter: Filter<T>, update: UpdateFilter<T>, options?: UpdateOptions) {
    assertUpdateKeepsScope(update as Document, this.guard.locked, this.name);
    return this.col.updateMany(this.guard.write(filter) as Filter<T>, update, this.opts(options));
  }

  /** Updates one document and returns it as it is afterwards (or null if none matched). */
  findOneAndUpdate(filter: Filter<T>, update: UpdateFilter<T>, options?: Omit<FindOneAndUpdateOptions, "includeResultMetadata">) {
    assertUpdateKeepsScope(update as Document, this.guard.locked, this.name);
    return this.col.findOneAndUpdate(
      this.guard.write(filter) as Filter<T>,
      update,
      this.opts({ returnDocument: "after", ...options, includeResultMetadata: false }),
    ) as Promise<T | null>;
  }

  findOneAndDelete(filter: Filter<T>) {
    return this.col.findOneAndDelete(this.guard.write(filter) as Filter<T>, this.opts({ includeResultMetadata: false })) as Promise<T | null>;
  }

  deleteOne(filter: Filter<T>, options?: DeleteOptions) {
    return this.col.deleteOne(this.guard.write(filter) as Filter<T>, this.opts(options));
  }

  deleteMany(filter: Filter<T>, options?: DeleteOptions) {
    return this.col.deleteMany(this.guard.write(filter) as Filter<T>, this.opts(options));
  }
}

type Collections = { readonly [K in CollectionName]: ScopedCollection<Docs[K]> };

/** One request's view of the database: scoped collections in one transaction. */
export type Tx = Collections & {
  readonly scope: Readonly<DbScope>;
  readonly session: ClientSession | undefined;
  /**
   * The same transaction seen from another gym. Only for flows that
   * legitimately span gyms (Gym Transfer completion, joining a gym, sign-up
   * and invite acceptance) and that have already authorised the person.
   */
  forGym(gymId: string): Tx;
  /** The same transaction with a different signed-in user (account creation). */
  forUser(userId: string): Tx;
  /**
   * A collection WITHOUT tenant filtering, in the same transaction. This is
   * the equivalent of the old SECURITY DEFINER functions: only for narrow,
   * pre-authorisation lookups (invite tokens, "which gyms am I in", door QR
   * codes, platform audit rows). tests/integration/tenancy.test.ts fails if
   * it is used outside the files that are allowed to.
   */
  unscoped<K extends CollectionName>(name: K): ScopedCollection<Docs[K]>;
};

export function makeTx(db: Db, session: ClientSession | undefined, scope: DbScope): Tx {
  const cache = new Map<CollectionName, ScopedCollection<AnyDoc>>();
  const tx = {
    scope: Object.freeze({ ...scope }),
    session,
    forGym: (gymId: string) => makeTx(db, session, { ...scope, gymId }),
    forUser: (userId: string) => makeTx(db, session, { ...scope, userId }),
    unscoped: <K extends CollectionName>(name: K) =>
      new ScopedCollection(db.collection<AnyDoc>(name), { read: (f) => f, write: (f) => f, stamp: (d) => d, locked: [] }, session, name) as unknown as ScopedCollection<Docs[K]>,
  } as Tx;
  for (const name of Object.keys(COLLECTION_SCOPES) as CollectionName[]) {
    Object.defineProperty(tx, name, {
      enumerable: true,
      get() {
        let c = cache.get(name);
        if (!c) {
          // The guard is built on first use, so a gym-owned collection fails
          // only when someone actually reaches for it without a gym in scope.
          c = new ScopedCollection(db.collection<AnyDoc>(name), guardFor(name, scope), session, name);
          cache.set(name, c);
        }
        return c;
      },
    });
  }
  return tx;
}

/**
 * Runs `fn` in a MongoDB transaction with the tenant scope applied to every
 * collection. If MongoDB reports a transient conflict (two requests changing
 * the same document), the driver re-runs `fn`, so `fn` must only have
 * database side effects; call AI providers and other services outside it.
 */
export async function withScope<T>(scope: DbScope, fn: (tx: Tx) => Promise<T>): Promise<T> {
  const client = await mongoClient();
  const db = await mongoDb();
  const session = client.startSession();
  try {
    let result: T;
    await session.withTransaction(
      async () => {
        result = await fn(makeTx(db, session, scope));
      },
      { readPreference: "primary", readConcern: { level: "snapshot" }, writeConcern: { w: "majority" } },
    );
    return result!;
  } finally {
    await session.endSession();
  }
}

/**
 * Scoped access without a transaction, for single-document operations that
 * must not be rolled back with a request (rate limits, session touches).
 */
export async function withoutTransaction<T>(scope: DbScope, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return fn(makeTx(await mongoDb(), undefined, scope));
}

/**
 * Runs tasks one after another and returns their results like Promise.all.
 * A MongoDB transaction runs one operation at a time on its session, so
 * parallel queries on the same `tx` are not allowed.
 */
export async function sequential<T extends readonly unknown[]>(...tasks: { [K in keyof T]: () => Promise<T[K]> }): Promise<T> {
  const results: unknown[] = [];
  for (const task of tasks) results.push(await task());
  return results as unknown as T;
}

/** `{ _id, ...rest }` → `{ id, ...rest }` for API responses and pages. */
export function withId<T extends AnyDoc>(doc: T): Omit<T, "_id"> & { id: string } {
  const { _id, ...rest } = doc;
  return { id: _id, ...rest };
}

/** Escapes text for use inside a regular expression (search boxes). */
export function escapeRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
