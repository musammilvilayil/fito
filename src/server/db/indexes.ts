import { createHash } from "node:crypto";
import type { CreateIndexesOptions, Db, IndexSpecification } from "mongodb";
import { COLLECTION_SCOPES, type CollectionName } from "./types";

/**
 * Indexes and unique constraints. Unique index names match the old
 * PostgreSQL constraint names, so `uniqueViolation()` callers keep working
 * (for example "members_gym_phone_key" → "Another member already uses this
 * phone number").
 *
 * Applied by the app itself on its first database connection when they
 * changed (see ensureSchema), by `npm run db:migrate` and by the test setup.
 * createIndex is idempotent, so re-running is safe.
 */
type IndexDef = { key: IndexSpecification; options: CreateIndexesOptions & { name: string } };

const str = { $type: "string" } as const;

export const INDEXES: Partial<Record<CollectionName, IndexDef[]>> = {
  users: [
    { key: { email: 1 }, options: { name: "users_email_key", unique: true, partialFilterExpression: { email: str } } },
    { key: { phone: 1 }, options: { name: "users_phone_key", unique: true, partialFilterExpression: { phone: str } } },
    { key: { linkCodeHash: 1 }, options: { name: "users_link_code_idx", partialFilterExpression: { linkCodeHash: str } } },
    { key: { googleSub: 1 }, options: { name: "users_google_sub_key", unique: true, partialFilterExpression: { googleSub: str } } },
  ],
  otpCodes: [
    { key: { proofHash: 1 }, options: { name: "otp_codes_proof_idx", partialFilterExpression: { proofHash: str } } },
    { key: { destination: 1, createdAt: -1 }, options: { name: "otp_codes_destination_idx" } },
    // Codes live 10 minutes and proofs 30; keep the rows a day for rate limits and support, then drop them.
    { key: { createdAt: 1 }, options: { name: "otp_codes_ttl", expireAfterSeconds: 86_400 } },
  ],
  gymClasses: [{ key: { gymId: 1, active: 1, weekday: 1, startTime: 1 }, options: { name: "gym_classes_timetable_idx" } }],
  classBookings: [
    {
      key: { gymId: 1, classId: 1, date: 1, memberId: 1 },
      options: { name: "class_bookings_once_key", unique: true, partialFilterExpression: { status: "booked" } },
    },
    { key: { gymId: 1, memberId: 1, date: 1 }, options: { name: "class_bookings_member_idx" } },
  ],
  classCancellations: [{ key: { gymId: 1, classId: 1, date: 1 }, options: { name: "class_cancellations_key", unique: true } }],
  sessions: [
    { key: { tokenHash: 1 }, options: { name: "sessions_token_hash_key", unique: true } },
    { key: { userId: 1 }, options: { name: "sessions_user_idx" } },
    // MongoDB removes expired sessions by itself.
    { key: { expiresAt: 1 }, options: { name: "sessions_ttl", expireAfterSeconds: 0 } },
  ],
  passwordResetTokens: [
    { key: { tokenHash: 1 }, options: { name: "password_reset_tokens_hash_key", unique: true } },
    { key: { expiresAt: 1 }, options: { name: "password_reset_tokens_ttl", expireAfterSeconds: 7 * 86_400 } },
  ],
  rateLimits: [{ key: { expiresAt: 1 }, options: { name: "rate_limits_ttl", expireAfterSeconds: 0 } }],
  gyms: [
    { key: { slug: 1 }, options: { name: "gyms_slug_key", unique: true } },
    { key: { entranceToken: 1 }, options: { name: "gyms_entrance_token_key", unique: true, partialFilterExpression: { entranceToken: str } } },
    { key: { exitToken: 1 }, options: { name: "gyms_exit_token_key", unique: true, partialFilterExpression: { exitToken: str } } },
    { key: { name: 1 }, options: { name: "gyms_name_idx" } },
  ],
  gymStaff: [
    { key: { gymId: 1, userId: 1 }, options: { name: "gym_staff_gym_user_key", unique: true, partialFilterExpression: { userId: str } } },
    { key: { inviteTokenHash: 1 }, options: { name: "gym_staff_invite_key", unique: true, partialFilterExpression: { inviteTokenHash: str } } },
    { key: { userId: 1 }, options: { name: "gym_staff_user_idx" } },
  ],
  counters: [{ key: { gymId: 1, name: 1 }, options: { name: "counters_gym_name_key", unique: true } }],
  members: [
    { key: { gymId: 1, memberCode: 1 }, options: { name: "members_gym_code_key", unique: true } },
    { key: { gymId: 1, phone: 1 }, options: { name: "members_gym_phone_key", unique: true, partialFilterExpression: { phone: str } } },
    { key: { gymId: 1, userId: 1 }, options: { name: "members_gym_user_key", unique: true, partialFilterExpression: { userId: str } } },
    { key: { qrToken: 1 }, options: { name: "members_qr_token_key", unique: true } },
    { key: { inviteTokenHash: 1 }, options: { name: "members_invite_key", unique: true, partialFilterExpression: { inviteTokenHash: str } } },
    { key: { gymId: 1, status: 1, fullName: 1 }, options: { name: "members_gym_status_idx" } },
    { key: { gymId: 1, assignedTrainerId: 1 }, options: { name: "members_trainer_idx" } },
    { key: { userId: 1 }, options: { name: "members_user_idx" } },
  ],
  membershipPlans: [{ key: { gymId: 1, nameKey: 1 }, options: { name: "membership_plans_gym_name_key", unique: true } }],
  memberships: [
    { key: { gymId: 1, memberId: 1, startDate: -1 }, options: { name: "memberships_gym_member_idx" } },
    { key: { gymId: 1, state: 1, endDate: 1 }, options: { name: "memberships_gym_end_idx" } },
  ],
  membershipFreezes: [
    { key: { membershipId: 1 }, options: { name: "membership_freezes_open_key", unique: true, partialFilterExpression: { endDate: null } } },
    { key: { gymId: 1, memberId: 1 }, options: { name: "membership_freezes_gym_idx" } },
  ],
  payments: [
    { key: { gymId: 1, receiptNumber: 1 }, options: { name: "payments_gym_receipt_key", unique: true, partialFilterExpression: { receiptNumber: str } } },
    { key: { gateway: 1, gatewayPaymentId: 1 }, options: { name: "payments_gateway_key", unique: true, partialFilterExpression: { gatewayPaymentId: str } } },
    { key: { gymId: 1, paidOn: -1 }, options: { name: "payments_gym_paid_idx" } },
    { key: { gymId: 1, memberId: 1 }, options: { name: "payments_gym_member_idx" } },
    { key: { gymId: 1, membershipId: 1 }, options: { name: "payments_membership_idx" } },
  ],
  onlineOrders: [
    { key: { gatewayOrderId: 1 }, options: { name: "online_orders_gateway_order_key", unique: true } },
    { key: { gymId: 1, memberId: 1, createdAt: -1 }, options: { name: "online_orders_member_idx" } },
    { key: { gymId: 1, status: 1, settleOn: 1 }, options: { name: "online_orders_settle_idx" } },
    { key: { gatewayPaymentId: 1 }, options: { name: "online_orders_gateway_payment_key", unique: true, partialFilterExpression: { gatewayPaymentId: str } } },
  ],
  autopays: [
    { key: { gatewaySubscriptionId: 1 }, options: { name: "autopays_gateway_subscription_key", unique: true } },
    { key: { gymId: 1, memberId: 1, createdAt: -1 }, options: { name: "autopays_member_idx" } },
  ],
  attendance: [
    // One check-in per member per gym-local day prevents duplicate scans.
    { key: { gymId: 1, memberId: 1, checkInDate: 1 }, options: { name: "attendance_member_day_key", unique: true } },
    { key: { gymId: 1, checkInDate: 1 }, options: { name: "attendance_gym_day_idx" } },
  ],
  exercises: [
    { key: { gymId: 1, name: 1 }, options: { name: "exercises_gym_idx" } },
  ],
  workoutPlans: [
    { key: { memberId: 1 }, options: { name: "workout_plans_one_active_key", unique: true, partialFilterExpression: { status: "active" } } },
    { key: { gymId: 1, status: 1, updatedAt: -1 }, options: { name: "workout_plans_gym_status_idx" } },
    { key: { gymId: 1, memberId: 1 }, options: { name: "workout_plans_member_idx" } },
  ],
  workoutPlanVersions: [{ key: { planId: 1, version: 1 }, options: { name: "workout_plan_versions_key", unique: true } }],
  workoutLogs: [
    { key: { memberId: 1, planId: 1, dayKey: 1, performedOn: 1 }, options: { name: "workout_logs_day_key", unique: true } },
    { key: { gymId: 1, memberId: 1, performedOn: -1 }, options: { name: "workout_logs_gym_member_idx" } },
  ],
  progressEntries: [{ key: { gymId: 1, memberId: 1, recordedOn: -1 }, options: { name: "progress_entries_member_idx" } }],
  aiGenerations: [
    { key: { gymId: 1, feature: 1, createdAt: -1 }, options: { name: "ai_generations_feature_idx" } },
    { key: { gymId: 1, requestedByUserId: 1, feature: 1, createdAt: -1 }, options: { name: "ai_generations_user_idx" } },
  ],
  notifications: [{ key: { gymId: 1, userId: 1, createdAt: -1 }, options: { name: "notifications_user_idx" } }],
  auditLogs: [{ key: { gymId: 1, createdAt: -1 }, options: { name: "audit_logs_gym_created_idx" } }],
  announcements: [{ key: { gymId: 1, createdAt: -1 }, options: { name: "announcements_gym_idx" } }],
  assistantThreads: [{ key: { gymId: 1, userId: 1, updatedAt: -1 }, options: { name: "assistant_threads_user_idx" } }],
  assistantMessages: [
    { key: { threadId: 1, seq: 1 }, options: { name: "assistant_messages_seq_key", unique: true } },
    { key: { gymId: 1, userId: 1, createdAt: -1 }, options: { name: "assistant_messages_user_month_idx" } },
  ],
  assistantActions: [{ key: { threadId: 1, createdAt: 1 }, options: { name: "assistant_actions_thread_idx" } }],
  gymEquipment: [{ key: { gymId: 1, nameKey: 1 }, options: { name: "gym_equipment_name_key", unique: true } }],
  equipmentReports: [{ key: { gymId: 1, status: 1, createdAt: -1 }, options: { name: "equipment_reports_gym_idx" } }],
  equipmentQueue: [
    { key: { gymId: 1, equipmentId: 1, status: 1, joinedAt: 1 }, options: { name: "equipment_queue_idx" } },
    // A member waits in or uses at most one queue at a time.
    {
      key: { gymId: 1, memberId: 1 },
      options: { name: "equipment_queue_member_open_key", unique: true, partialFilterExpression: { status: { $in: ["waiting", "using"] } } },
    },
  ],
  nutritionPlans: [{ key: { gymId: 1, memberId: 1, status: 1 }, options: { name: "nutrition_plans_member_idx" } }],
  foodLogs: [{ key: { gymId: 1, memberId: 1, loggedOn: -1 }, options: { name: "food_logs_member_idx" } }],
  partnerLinks: [
    // One open permanent partnership (pending or active) per pair.
    {
      key: { gymId: 1, pairKey: 1 },
      options: { name: "partner_links_pair_open_key", unique: true, partialFilterExpression: { kind: "permanent", status: { $in: ["pending", "active"] } } },
    },
    { key: { gymId: 1, requesterMemberId: 1, status: 1 }, options: { name: "partner_links_requester_idx" } },
    { key: { gymId: 1, addresseeMemberId: 1, status: 1 }, options: { name: "partner_links_addressee_idx" } },
  ],
  partnerBlocks: [{ key: { gymId: 1, blockerMemberId: 1, blockedMemberId: 1 }, options: { name: "partner_blocks_key", unique: true } }],
  partnerReports: [{ key: { gymId: 1, status: 1, createdAt: -1 }, options: { name: "partner_reports_gym_idx" } }],
  partnerCheers: [{ key: { gymId: 1, toMemberId: 1, createdAt: -1 }, options: { name: "partner_cheers_to_idx" } }],
  gymTransfers: [
    { key: { openKey: 1 }, options: { name: "gym_transfers_open_key", unique: true, partialFilterExpression: { openKey: str } } },
    { key: { userId: 1, createdAt: -1 }, options: { name: "gym_transfers_user_idx" } },
    { key: { fromGymId: 1, status: 1 }, options: { name: "gym_transfers_from_idx" } },
    { key: { toGymId: 1, status: 1 }, options: { name: "gym_transfers_to_idx" } },
  ],
  businessPartners: [
    { key: { ownerUserId: 1 }, options: { name: "business_partners_owner_key", unique: true } },
    { key: { status: 1, category: 1, city: 1 }, options: { name: "business_partners_discovery_idx" } },
  ],
  partnerServices: [{ key: { partnerId: 1, isActive: 1 }, options: { name: "partner_services_partner_idx" } }],
  partnerEnquiries: [
    { key: { partnerId: 1, status: 1, updatedAt: -1 }, options: { name: "partner_enquiries_partner_idx" } },
    { key: { userId: 1, updatedAt: -1 }, options: { name: "partner_enquiries_user_idx" } },
  ],
  partnerReviews: [
    { key: { partnerId: 1, userId: 1 }, options: { name: "partner_reviews_one_per_user_key", unique: true } },
    { key: { partnerId: 1, createdAt: -1 }, options: { name: "partner_reviews_partner_idx" } },
  ],
};

/**
 * Document rules the database enforces on every write, ported from the old
 * PostgreSQL CHECK constraints (the names are kept in each rule's title).
 * A violating write fails with "Document failed validation" (code 121).
 */
export const VALIDATORS: Partial<Record<CollectionName, { title: string; rule: Record<string, unknown> }[]>> = {
  users: [{ title: "users_contact_present", rule: { $or: [{ email: { $type: "string" } }, { phone: { $type: "string" } }] } }],
  membershipPlans: [
    { title: "membership_plans_price_nonneg", rule: { pricePaise: { $gte: 0 }, admissionFeePaise: { $gte: 0 } } },
    { title: "membership_plans_duration_pos", rule: { durationValue: { $gt: 0 } } },
  ],
  memberships: [
    { title: "memberships_dates", rule: { $expr: { $gte: ["$endDate", "$startDate"] } } },
    {
      title: "memberships_total",
      rule: {
        discountPaise: { $gte: 0 },
        totalPaise: { $gte: 0 },
        $expr: { $eq: ["$totalPaise", { $subtract: [{ $add: ["$pricePaise", "$admissionFeePaise"] }, "$discountPaise"] }] },
      },
    },
  ],
  payments: [{ title: "payments_amount_pos", rule: { amountPaise: { $gt: 0 } } }],
  workoutPlans: [
    {
      title: "workout_plans_active_requires_approval",
      rule: { $or: [{ status: { $ne: "active" } }, { approvedByStaffId: { $type: "string" }, approvedAt: { $type: "date" } }] },
    },
  ],
  gymEquipment: [{ title: "gym_equipment_quantity", rule: { quantity: { $gte: 1, $lte: 999 } } }],
};

function validatorFor(name: CollectionName): Record<string, unknown> | null {
  const rules = VALIDATORS[name];
  if (!rules?.length) return null;
  return rules.length === 1 ? rules[0]!.rule : { $and: rules.map((r) => r.rule) };
}

/** Creates every collection, its validation rules and its indexes (idempotent). */
export async function ensureIndexes(db: Db) {
  const existing = new Set((await db.listCollections({}, { nameOnly: true }).toArray()).map((c) => c.name));
  for (const name of Object.keys(COLLECTION_SCOPES) as CollectionName[]) {
    // Transactions can create collections implicitly, but not while another
    // transaction is creating the same one; creating them up front avoids that.
    if (!existing.has(name)) await db.createCollection(name).catch(() => undefined);
    const validator = validatorFor(name);
    if (validator) await db.command({ collMod: name, validator, validationLevel: "strict", validationAction: "error" });
    for (const def of INDEXES[name] ?? []) await db.collection(name).createIndex(def.key, def.options);
  }
}

/** Changes whenever a collection, index or validation rule changes. */
export const SCHEMA_VERSION = createHash("sha256")
  .update(JSON.stringify({ collections: Object.keys(COLLECTION_SCOPES), INDEXES, VALIDATORS }))
  .digest("hex")
  .slice(0, 16);

type MetaDoc = { _id: string; version: string; appliedAt: Date };

/**
 * Applies ensureIndexes once per schema version. The version is kept in a
 * `_fito_meta` document, so a running app costs one lookup per cold start,
 * and a deploy with new indexes applies them on its first connection.
 * Returns whether anything was applied.
 */
export async function ensureSchema(db: Db, opts: { force?: boolean } = {}) {
  const meta = db.collection<MetaDoc>("_fito_meta");
  if (!opts.force && (await meta.findOne({ _id: "schema" }))?.version === SCHEMA_VERSION) return false;
  await ensureIndexes(db);
  await meta.updateOne({ _id: "schema" }, { $set: { version: SCHEMA_VERSION, appliedAt: new Date() } }, { upsert: true });
  return true;
}
