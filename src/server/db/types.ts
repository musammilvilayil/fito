/**
 * FITO document types (MongoDB).
 *
 * Conventions
 * - `_id` is a string UUID (crypto.randomUUID()), so ids look the same in
 *   URLs, APIs and the future Expo app as they did before the move to MongoDB.
 * - Every gym-owned document has a `gymId`. The scoped data layer
 *   (src/server/db/scope.ts) adds `gymId` to every query and stamps it on
 *   every insert, so code that forgets a gym filter still only sees the
 *   current gym. That replaces PostgreSQL row-level security.
 * - Money is integer paise, never floating point.
 * - Calendar dates (membership start/end, attendance day) are "YYYY-MM-DD"
 *   strings in the gym's time zone; instants are Date objects (UTC).
 */
import type { ISODate } from "@/shared/dates";

type Timestamps = { createdAt: Date; updatedAt: Date };

/* -------------------------------------------------------------- enums */

export type StaffRoleValue = "owner" | "manager" | "trainer" | "receptionist";
export type StaffStatus = "invited" | "active" | "disabled";
export type MemberStatus = "active" | "inactive";
export type Gender = "male" | "female" | "other" | "undisclosed";
export type DurationUnit = "days" | "months";
export type PaymentMethodValue = "cash" | "upi" | "card" | "bank_transfer" | "online" | "other";
export type PaymentStatus = "completed" | "pending" | "failed" | "void";
export type PlanStatus = "draft" | "pending_review" | "active" | "rejected" | "archived";
export type PlanSource = "ai" | "template" | "manual";
export type AiStatus = "succeeded" | "failed" | "invalid_output" | "fallback" | "blocked";

/* ------------------------------------------------------------ identity */

export type NotificationPrefs = {
  /** Category key → enabled. Missing categories are on. */
  categories?: Record<string, boolean>;
};

export type UserDoc = Timestamps & {
  _id: string;
  fullName: string;
  /** Lower-case; unique when present. */
  email: string | null;
  /** E.164; unique when present. */
  phone: string | null;
  passwordHash: string | null;
  isPlatformAdmin: boolean;
  lastLoginAt: Date | null;
  notificationPrefs?: NotificationPrefs;
  /** Hash of the short-lived code in the person's "add me to your gym" QR. */
  linkCodeHash?: string | null;
  linkCodeExpiresAt?: Date | null;
  /** When the person proved they own the email (one-time code or Google). */
  emailVerifiedAt?: Date | null;
  /** When the person proved they own the phone number (one-time code by SMS). */
  phoneVerifiedAt?: Date | null;
  /** Google account id ("sub"), set once the person signs in with Google. Unique when present. */
  googleSub?: string | null;
};

export type SessionDoc = {
  _id: string;
  userId: string;
  tokenHash: string;
  activeGymId: string | null;
  /** Workspace the person last chose: gym (staff or member) or partner. */
  workspace?: "gym" | "partner" | "platform" | null;
  userAgent: string | null;
  ip: string | null;
  createdAt: Date;
  lastSeenAt: Date;
  expiresAt: Date;
  /** Shared devices: a PIN needed to switch to this account from another one on the same device. */
  switchPinHash?: string | null;
};

export type PasswordResetTokenDoc = {
  _id: string;
  gymId: string;
  userId: string;
  tokenHash: string;
  expiresAt: Date;
  usedAt: Date | null;
  createdByUserId: string | null;
  createdAt: Date;
};

/**
 * A one-time code sent by email or SMS. Only hashes are stored. Once the
 * code is entered, a single-use proof token is issued (its hash is kept
 * here) and later consumed by sign-up or a password reset.
 */
export type OtpCodeDoc = {
  _id: string;
  purpose: "signup" | "verify" | "reset" | "google";
  channel: "email" | "sms";
  /** Lower-case email or E.164 phone. */
  destination: string;
  /** The account the code is for (verify, reset). Null for sign-up, and for reset requests for unknown accounts. */
  userId: string | null;
  codeHash: string;
  attempts: number;
  expiresAt: Date;
  verifiedAt: Date | null;
  proofHash: string | null;
  consumedAt: Date | null;
  /** Google sign-up only: the Google account and the name it gave. */
  googleSub?: string | null;
  fullName?: string | null;
  createdAt: Date;
};

export type RateLimitDoc = { _id: string; windowStart: Date; count: number; expiresAt: Date };

/* ---------------------------------------------------------------- gyms */

export type GymSettings = {
  /** Days before expiry when a membership is shown as "expiring soon". */
  expiringSoonDays?: number;
  /** Typical session length, used to estimate who is still inside. */
  sessionMinutes?: number;
  /** Monthly cap on AI workout generations (cost control). */
  aiMonthlyLimit?: number;
  /** In-app AI assistant: who can use it and how many messages each person may send a month. */
  assistant?: { members: boolean; staff: boolean; monthlyMessagesPerUser: number };
  /** Equipment the gym has; AI and templates only use matching exercises. */
  availableEquipment?: string[];
  openingHours?: string | null;
  /** Batch timings (gym-local "HH:MM") and how strictly check-in follows them. */
  batches?: { morning: { start: string; end: string }; evening: { start: string; end: string } };
  batchPolicy?: "off" | "warn" | "enforce";
  /** About how many people the gym holds comfortably (for the live crowd level). */
  crowdCapacity?: number;
  /** Percentage of capacity at which staff get a crowd alert (default 90). */
  crowdAlertPercent?: number;
  /** People can find the gym in the app and join it themselves (default on). */
  allowMemberSignup?: boolean;
  /** Gym accepts incoming transfer requests from members of other FITO gyms (default on). */
  acceptTransfers?: boolean;
  /** Sample data created by scripts/seed-demo.ts for demos. */
  demo?: boolean;
};

export type GymDoc = Timestamps & {
  _id: string;
  name: string;
  slug: string;
  phone: string | null;
  email: string | null;
  addressLine: string | null;
  city: string | null;
  state: string;
  pincode: string | null;
  gstin: string | null;
  timezone: string;
  receiptPrefix: string;
  settings: GymSettings;
  /** Printed QR codes members scan at the entrance (check in) and exit (check out). */
  entranceToken: string | null;
  exitToken: string | null;
  /** Online payments (Razorpay Route linked account), set by FITO platform admins. */
  payouts?: GymPayouts | null;
  /** Members pay the gym directly: its own Razorpay account, or its UPI ID. Set by the owner. */
  directPay?: GymDirectPay | null;
};

export type GymDirectPay = {
  /** What members use in the app. null: FITO's Razorpay Route (payouts) if on. */
  method: "razorpay" | "upi" | null;
  razorpay: {
    accountId: string;
    /** AES-256-GCM, see payments/direct.ts. */
    accessTokenEnc: string;
    refreshTokenEnc: string;
    publicToken: string;
    expiresAt: Date;
    mode: "test" | "live";
    connectedAt: Date;
    connectedByUserId: string;
  } | null;
  upi: { vpa: string; payeeName: string; verifiedName: string | null; setAt: Date; setByUserId: string } | null;
  /** OAuth "state" while the owner is on Razorpay's sign-in page. */
  pendingState: { hash: string; userId: string; expiresAt: Date } | null;
  updatedAt: Date;
};

export type GymPayouts = {
  /** "requested" by the owner; "active" once FITO linked a Razorpay account; "paused" by FITO. */
  status: "requested" | "active" | "paused";
  razorpayAccountId: string | null;
  requestedAt: Date | null;
  requestedByUserId: string | null;
  /** Contact details the owner left for the FITO team (no bank details are stored in FITO). */
  contactNote: string | null;
  activatedAt: Date | null;
  updatedByUserId: string | null;
};

export type GymStaffDoc = Timestamps & {
  _id: string;
  gymId: string;
  userId: string | null;
  role: StaffRoleValue;
  status: StaffStatus;
  fullName: string;
  phone: string | null;
  email: string | null;
  specializations: string[];
  bio: string | null;
  inviteTokenHash: string | null;
  inviteExpiresAt: Date | null;
};

export type CounterDoc = { _id: string; gymId: string; name: string; value: number };

/* ------------------------------------------------------------- members */

export type HealthScreening = {
  /** PAR-Q style answers; any "true" requires clearance before a plan. */
  heartCondition?: boolean;
  chestPain?: boolean;
  dizziness?: boolean;
  boneOrJointProblem?: boolean;
  bloodPressureMedication?: boolean;
  pregnant?: boolean;
  otherReason?: boolean;
  answeredAt?: string;
  answeredBy?: "member" | "staff";
};

export type PartnerPrefs = {
  /** Other members of the gym can find this member in partner discovery. */
  discoverable: boolean;
  /** Short line shown in discovery ("Mornings, strength, beginner friendly"). */
  headline: string | null;
};

export type MemberDoc = Timestamps & {
  _id: string;
  gymId: string;
  userId: string | null;
  memberCode: string;
  fullName: string;
  phone: string | null;
  email: string | null;
  gender: Gender | null;
  dateOfBirth: ISODate | null;
  address: string | null;
  emergencyContactName: string | null;
  emergencyContactPhone: string | null;
  joinedOn: ISODate;
  status: MemberStatus;
  assignedTrainerId: string | null;
  notes: string | null;
  qrToken: string;
  inviteTokenHash: string | null;
  inviteExpiresAt: Date | null;
  fitnessGoal: string | null;
  experienceLevel: string | null;
  trainingDaysPerWeek: number | null;
  sessionMinutes: number | null;
  exercisePreferences: string | null;
  limitations: string | null;
  limitationTags: string[];
  healthScreening: HealthScreening | null;
  medicalClearanceRequired: boolean;
  medicalClearanceNote: string | null;
  /** Training batch: morning, evening or any time. */
  batch: "morning" | "evening" | "any";
  deactivatedAt: Date | null;
  /** Set when the member left through a completed Gym Transfer. */
  transferredOutAt?: Date | null;
  /** Set on the new gym's record when the member arrived through a transfer. */
  transferredInFrom?: { transferId: string; gymName: string } | null;
  partnerPrefs?: PartnerPrefs;
};

/* --------------------------------------------------------- memberships */

export type MembershipPlanDoc = Timestamps & {
  _id: string;
  gymId: string;
  name: string;
  /** Lower-case name for the per-gym unique index. */
  nameKey: string;
  description: string | null;
  durationUnit: DurationUnit;
  durationValue: number;
  pricePaise: number;
  admissionFeePaise: number;
  isActive: boolean;
  sortOrder: number;
  /** Razorpay plan ids for autopay, keyed by "period:interval:amount". */
  gatewayPlanIds?: Record<string, string>;
};

export type MembershipDoc = Timestamps & {
  _id: string;
  gymId: string;
  memberId: string;
  planId: string | null;
  planName: string;
  durationUnit: DurationUnit;
  durationValue: number;
  kind: "new" | "renewal";
  startDate: ISODate;
  endDate: ISODate;
  pricePaise: number;
  admissionFeePaise: number;
  discountPaise: number;
  totalPaise: number;
  discountNote: string | null;
  state: "active" | "cancelled";
  frozenSince: ISODate | null;
  totalFrozenDays: number;
  renewedFromId: string | null;
  cancelledAt: Date | null;
  cancelReason: string | null;
  createdByUserId: string | null;
};

export type MembershipFreezeDoc = {
  _id: string;
  gymId: string;
  membershipId: string;
  memberId: string;
  startDate: ISODate;
  endDate: ISODate | null;
  reason: string | null;
  createdByUserId: string | null;
  createdAt: Date;
};

/* ------------------------------------------------------------ payments */

export type PaymentDoc = {
  _id: string;
  gymId: string;
  memberId: string;
  membershipId: string | null;
  refundOfId: string | null;
  kind: "payment" | "refund";
  amountPaise: number;
  method: PaymentMethodValue;
  status: PaymentStatus;
  paidAt: Date;
  /** Gym-local calendar date of paidAt (for day/month reports). */
  paidOn: ISODate;
  reference: string | null;
  notes: string | null;
  receiptNumber: string | null;
  gateway: string | null;
  gatewayPaymentId: string | null;
  voidReason: string | null;
  voidedAt: Date | null;
  voidedByUserId: string | null;
  recordedByUserId: string | null;
  createdAt: Date;
};

/* ---------------------------------------------------------- attendance */

export type AttendanceDoc = {
  _id: string;
  gymId: string;
  memberId: string;
  checkInAt: Date;
  checkInDate: ISODate;
  /** Gym-local hour of the check-in (0–23), for busy-hour charts. */
  checkInHour: number;
  checkOutAt: Date | null;
  method: "qr" | "manual";
  overrideReason: string | null;
  recordedByUserId: string | null;
  /** The member scanned the entrance code themselves. */
  selfScan: boolean;
  /** Closed automatically because no check-out was recorded within the session window. */
  autoClosed?: boolean;
  /** Staff corrected the times; the reason is kept and audited. */
  correction?: { reason: string; byUserId: string; at: Date } | null;
  createdAt: Date;
};

/* ------------------------------------------------------------ workouts */

export type ExerciseDoc = {
  _id: string;
  /** null = global library row (read-only for gyms); set = gym's own exercise. */
  gymId: string | null;
  name: string;
  category: string;
  equipment: string;
  level: string;
  mechanic: string | null;
  force: string | null;
  primaryMuscles: string[];
  secondaryMuscles: string[];
  instructions: string[];
  images: string[];
  videoUrl: string | null;
  /** Safety tags (e.g. high_impact, spinal_load) matched against member limitations. */
  riskTags: string[];
  isActive: boolean;
  createdAt: Date;
};

export type WorkoutPlanDoc = Timestamps & {
  _id: string;
  gymId: string;
  memberId: string;
  trainerId: string | null;
  name: string;
  goal: string | null;
  status: PlanStatus;
  source: PlanSource;
  currentVersion: number;
  approvedByStaffId: string | null;
  approvedAt: Date | null;
  rejectedReason: string | null;
  startDate: ISODate | null;
  createdByStaffId: string | null;
};

export type WorkoutPlanVersionDoc = {
  _id: string;
  gymId: string;
  planId: string;
  version: number;
  content: unknown;
  changeSummary: string | null;
  aiGenerationId: string | null;
  createdByStaffId: string | null;
  createdAt: Date;
};

export type WorkoutLogDoc = Timestamps & {
  _id: string;
  gymId: string;
  memberId: string;
  planId: string;
  planVersion: number;
  dayKey: string;
  performedOn: ISODate;
  entries: unknown;
  completedExercises: number;
  totalExercises: number;
  difficulty: number | null;
  notes: string | null;
};

export type ProgressEntryDoc = {
  _id: string;
  gymId: string;
  memberId: string;
  recordedOn: ISODate;
  weightKg: number | null;
  bodyFatPct: number | null;
  measurements: Record<string, number> | null;
  notes: string | null;
  recordedByUserId: string | null;
  createdAt: Date;
};

export type AiGenerationDoc = {
  _id: string;
  gymId: string;
  memberId: string | null;
  requestedByStaffId: string | null;
  requestedByUserId?: string | null;
  /** workout_plan | assistant | food_estimate */
  feature: string;
  provider: string;
  model: string | null;
  status: AiStatus;
  input: unknown;
  output: unknown;
  validationErrors: unknown;
  errorMessage: string | null;
  inputTokens: number;
  outputTokens: number;
  costMicroUsd: number;
  latencyMs: number | null;
  createdAt: Date;
};

/* ------------------------------------------------------- notifications */

export type NotificationDoc = {
  _id: string;
  gymId: string;
  userId: string;
  type: string;
  title: string;
  body: string | null;
  link: string | null;
  readAt: Date | null;
  createdAt: Date;
};

export type AuditLogDoc = {
  _id: string;
  /** null for platform-level actions (partner verification, transfers between gyms). */
  gymId: string | null;
  actorUserId: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  metadata: unknown;
  createdAt: Date;
};

export type AnnouncementDoc = {
  _id: string;
  gymId: string;
  title: string;
  body: string;
  audience: "everyone" | "members" | "staff";
  pinned: boolean;
  createdByUserId: string | null;
  createdByName: string;
  createdAt: Date;
  /** Hidden after this instant (null = until removed). */
  expiresAt: Date | null;
};

/* ----------------------------------------------------------- assistant */

export type AssistantThreadDoc = Timestamps & {
  _id: string;
  gymId: string;
  userId: string;
  persona: string;
  /** Hash of provider + model + system prompt + tool set. A change starts a new thread. */
  configHash: string;
  title: string;
  /** Gym-local date of the last context message sent into the thread. */
  contextDate: ISODate | null;
  /** The next message sequence number. */
  nextSeq: number;
};

export type AssistantMessageDoc = {
  _id: string;
  gymId: string;
  userId: string;
  threadId: string;
  seq: number;
  /** user | assistant | context */
  role: string;
  /** message (the person's text) | reply | tool_results | context */
  kind: string;
  /** Provider-neutral content (see src/server/ai/types.ts). */
  content: unknown;
  /** Plain text for display (the person's message or the reply text). */
  text: string | null;
  toolNames: string[];
  model: string | null;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  costMicroUsd: number;
  createdAt: Date;
};

export type AssistantActionDoc = {
  _id: string;
  gymId: string;
  userId: string;
  threadId: string;
  type: string;
  payload: unknown;
  summary: string;
  status: "pending" | "confirmed" | "cancelled" | "failed";
  result: unknown;
  createdAt: Date;
  decidedAt: Date | null;
};

/* ----------------------------------------------------------- equipment */

export type EquipmentStatus = "available" | "out_of_service";

export type GymEquipmentDoc = Timestamps & {
  _id: string;
  gymId: string;
  /** Key in src/shared/equipment-catalog.ts, or null for a custom item. */
  catalogKey: string | null;
  name: string;
  /** Lower-case name for the per-gym unique index. */
  nameKey: string;
  /** Exercise-library equipment type it counts as (barbell, machine, ...). */
  category: string;
  group: string;
  quantity: number;
  notes: string | null;
  status: EquipmentStatus;
  outOfServiceReason: string | null;
  /** Typical minutes one person uses it (for queue wait estimates). */
  typicalUseMinutes: number;
  lastServicedOn: ISODate | null;
  nextServiceDue: ISODate | null;
};

export type EquipmentReportDoc = {
  _id: string;
  gymId: string;
  equipmentId: string;
  equipmentName: string;
  reportedByUserId: string;
  reportedByName: string;
  description: string;
  status: "open" | "in_progress" | "resolved";
  resolution: string | null;
  resolvedByUserId: string | null;
  createdAt: Date;
  updatedAt: Date;
  resolvedAt: Date | null;
};

export type EquipmentQueueDoc = {
  _id: string;
  gymId: string;
  equipmentId: string;
  memberId: string;
  memberName: string;
  status: "waiting" | "using" | "done" | "left";
  joinedAt: Date;
  startedAt: Date | null;
  endedAt: Date | null;
};

/* ------------------------------------------------------------ nutrition */

export type NutritionPlanDoc = Timestamps & {
  _id: string;
  gymId: string;
  memberId: string;
  trainerStaffId: string | null;
  trainerName: string;
  title: string;
  dailyCalories: number | null;
  proteinG: number | null;
  carbsG: number | null;
  fatG: number | null;
  guidance: string;
  meals: { name: string; time: string | null; items: string }[];
  status: "active" | "archived";
};

export type FoodLogDoc = {
  _id: string;
  gymId: string;
  memberId: string;
  loggedOn: ISODate;
  meal: "breakfast" | "lunch" | "dinner" | "snack";
  description: string;
  calories: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  /** manual = typed by the member; ai_photo / ai_text = an AI estimate the member accepted. */
  source: "manual" | "ai_photo" | "ai_text";
  aiConfidence: "low" | "medium" | "high" | null;
  createdAt: Date;
};

/* ------------------------------------------------------ workout partners */

export type PartnerShareScope = "workouts" | "milestones" | "progress" | "attendance";

export type PartnerLinkDoc = {
  _id: string;
  gymId: string;
  kind: "permanent" | "temporary";
  requesterMemberId: string;
  addresseeMemberId: string;
  /** Unordered pair key ("a|b", sorted) so there is one permanent link per pair. */
  pairKey: string;
  status: "pending" | "active" | "declined" | "removed" | "expired" | "ended" | "cancelled";
  /** What each side shares with the other: memberId → scopes. */
  shares: Record<string, PartnerShareScope[]>;
  /** Temporary sessions: the window and the shared plan for the session. */
  window: { startsAt: Date; endsAt: Date } | null;
  session: { title: string; note: string | null; workoutDayKey: string | null } | null;
  message: string | null;
  createdAt: Date;
  respondedAt: Date | null;
  endedAt: Date | null;
  endedByMemberId: string | null;
};

export type PartnerBlockDoc = { _id: string; gymId: string; blockerMemberId: string; blockedMemberId: string; createdAt: Date };

export type PartnerReportDoc = {
  _id: string;
  gymId: string;
  reporterMemberId: string;
  reportedMemberId: string;
  reason: "harassment" | "spam" | "inappropriate" | "safety" | "other";
  details: string | null;
  status: "open" | "reviewed" | "dismissed";
  reviewedByUserId: string | null;
  createdAt: Date;
};

export type PartnerCheerDoc = {
  _id: string;
  gymId: string;
  linkId: string;
  fromMemberId: string;
  toMemberId: string;
  emoji: "fire" | "muscle" | "clap" | "star";
  message: string | null;
  /** The activity cheered, e.g. "workout:<logId>". */
  ref: string | null;
  createdAt: Date;
};

/* ------------------------------------------------------------ transfers */

export type TransferStatus =
  | "pending_current_gym"
  | "pending_destination_gym"
  | "pending_member_consent"
  | "completed"
  | "rejected"
  | "cancelled"
  | "expired";

export type TransferDataCategory = "profile" | "fitness_profile" | "workout_history" | "progress" | "health_screening";

export type GymTransferDoc = Timestamps & {
  _id: string;
  userId: string;
  memberName: string;
  fromGymId: string;
  fromGymName: string;
  fromMemberId: string;
  toGymId: string;
  toGymName: string;
  reason: string | null;
  status: TransferStatus;
  /** Only one open transfer per person. */
  openKey: string | null;
  fromDecision: { by: string; byName: string; at: Date; approved: boolean; note: string | null } | null;
  toDecision: {
    by: string;
    byName: string;
    at: Date;
    approved: boolean;
    note: string | null;
    planId: string | null;
    planName: string | null;
    startDate: ISODate | null;
    chargeAdmission: boolean;
  } | null;
  consent: { categories: TransferDataCategory[]; version: string; at: Date } | null;
  newMemberId: string | null;
  expiresAt: Date;
  completedAt: Date | null;
  history: { at: Date; actorUserId: string | null; action: string; note: string | null }[];
};

/* ------------------------------------------------------ business partners */

export type BusinessCategory = "nutritionist" | "physiotherapist" | "coach" | "equipment" | "wellness";

export type BusinessPartnerDoc = Timestamps & {
  _id: string;
  ownerUserId: string;
  businessName: string;
  category: BusinessCategory;
  description: string;
  city: string;
  serviceArea: string | null;
  phone: string | null;
  email: string | null;
  website: string | null;
  credentials: string | null;
  status: "draft" | "pending_review" | "verified" | "rejected" | "suspended";
  verification: {
    documents: { label: string; reference: string }[];
    submittedAt: Date | null;
    reviewedByUserId: string | null;
    reviewedAt: Date | null;
    note: string | null;
  };
  ratingSum: number;
  ratingCount: number;
};

export type PartnerServiceDoc = Timestamps & {
  _id: string;
  partnerId: string;
  title: string;
  description: string;
  priceType: "fixed" | "from" | "enquiry";
  pricePaise: number | null;
  durationMinutes: number | null;
  mode: "in_person" | "online" | "both";
  isActive: boolean;
};

export type PartnerEnquiryDoc = Timestamps & {
  _id: string;
  partnerId: string;
  partnerName: string;
  serviceId: string | null;
  serviceTitle: string | null;
  userId: string;
  userName: string;
  /** Contact details the member chose to share with this enquiry. */
  contactPhone: string | null;
  contactEmail: string | null;
  message: string;
  preferredTime: string | null;
  /** The member explicitly agreed to share the health notes typed into this enquiry. */
  healthConsent: boolean;
  /** Stored only with healthConsent. */
  healthNotes?: string | null;
  status: "new" | "responded" | "booked" | "closed" | "cancelled";
  thread: { from: "member" | "partner"; text: string; at: Date }[];
};

export type PartnerReviewDoc = {
  _id: string;
  partnerId: string;
  userId: string;
  userName: string;
  rating: number;
  text: string | null;
  status: "published" | "hidden";
  reported: boolean;
  createdAt: Date;
};

/* ------------------------------------------------------- online orders */

/**
 * A member paying online. The gym's share is transferred to its Razorpay
 * linked account and held until `settleOn` (the monthly settlement day).
 */
/** A member says they paid the gym's UPI ID; staff check their bank app and confirm. */
export type UpiClaimDoc = {
  _id: string;
  gymId: string;
  memberId: string;
  userId: string;
  purpose: "dues" | "renewal";
  membershipId: string | null;
  planId: string | null;
  description: string;
  amountPaise: number;
  vpa: string;
  /** The 12-digit UPI reference (UTR) from the member's UPI app. */
  utr: string;
  status: "pending" | "confirmed" | "rejected";
  paymentId: string | null;
  decidedByStaffId: string | null;
  decidedAt: Date | null;
  rejectReason: string | null;
  createdAt: Date;
};

export type OnlineOrderDoc = {
  _id: string;
  gymId: string;
  memberId: string;
  userId: string;
  /** autopay: one charge of an autopay subscription. */
  purpose: "dues" | "renewal" | "autopay";
  autopayId?: string | null;
  /** Dues: the membership being paid. Renewal: the membership created once paid. */
  membershipId: string | null;
  planId: string | null;
  /** What the member paid: the gym's price plus FITO's fee. */
  amountPaise: number;
  platformFeePaise: number;
  /** The gym's price, all of it the gym's. */
  gymSharePaise: number;
  feePercent: number;
  /** True when the gym was in its free trial (no FITO fee). */
  trial?: boolean;
  /** Razorpay's fee (incl. GST) on the payment, paid out of FITO's fee. */
  gatewayFeePaise?: number | null;
  /** Set when creating the Route transfer failed (autopay); FITO retries from the platform console. */
  transferError?: string | null;
  /** razorpay_direct: the gym's own Razorpay account (OAuth), no FITO fee or transfer. */
  gateway: "razorpay" | "fake" | "razorpay_direct";
  gatewayOrderId: string;
  linkedAccountId: string;
  status: "created" | "paid" | "failed";
  gatewayPaymentId: string | null;
  paymentId: string | null;
  transferId: string | null;
  /** Gym-local date the gym's share is released. */
  settleOn: ISODate;
  failureReason: string | null;
  createdAt: Date;
  paidAt: Date | null;
};

/** A member's autopay (Razorpay subscription) for one plan. */
export type AutopayDoc = {
  _id: string;
  gymId: string;
  memberId: string;
  userId: string;
  planId: string;
  planName: string;
  basePaise: number;
  feePaise: number;
  chargePaise: number;
  feePercent: number;
  gateway: "razorpay" | "fake";
  gatewayPlanId: string;
  gatewaySubscriptionId: string;
  linkedAccountId: string;
  status: "created" | "authenticated" | "active" | "pending" | "halted" | "cancelled" | "completed";
  /** First automatic charge. */
  startAt: Date;
  chargeCount: number;
  lastChargedAt: Date | null;
  cancelledAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

/* ------------------------------------------------------------ registry */

export type Docs = {
  users: UserDoc;
  sessions: SessionDoc;
  passwordResetTokens: PasswordResetTokenDoc;
  rateLimits: RateLimitDoc;
  otpCodes: OtpCodeDoc;
  gyms: GymDoc;
  gymStaff: GymStaffDoc;
  counters: CounterDoc;
  members: MemberDoc;
  membershipPlans: MembershipPlanDoc;
  memberships: MembershipDoc;
  membershipFreezes: MembershipFreezeDoc;
  payments: PaymentDoc;
  attendance: AttendanceDoc;
  exercises: ExerciseDoc;
  workoutPlans: WorkoutPlanDoc;
  workoutPlanVersions: WorkoutPlanVersionDoc;
  workoutLogs: WorkoutLogDoc;
  progressEntries: ProgressEntryDoc;
  aiGenerations: AiGenerationDoc;
  notifications: NotificationDoc;
  auditLogs: AuditLogDoc;
  announcements: AnnouncementDoc;
  assistantThreads: AssistantThreadDoc;
  assistantMessages: AssistantMessageDoc;
  assistantActions: AssistantActionDoc;
  gymEquipment: GymEquipmentDoc;
  equipmentReports: EquipmentReportDoc;
  equipmentQueue: EquipmentQueueDoc;
  nutritionPlans: NutritionPlanDoc;
  foodLogs: FoodLogDoc;
  partnerLinks: PartnerLinkDoc;
  partnerBlocks: PartnerBlockDoc;
  partnerReports: PartnerReportDoc;
  partnerCheers: PartnerCheerDoc;
  onlineOrders: OnlineOrderDoc;
  upiClaims: UpiClaimDoc;
  autopays: AutopayDoc;
  gymTransfers: GymTransferDoc;
  businessPartners: BusinessPartnerDoc;
  partnerServices: PartnerServiceDoc;
  partnerEnquiries: PartnerEnquiryDoc;
  partnerReviews: PartnerReviewDoc;
};

export type CollectionName = keyof Docs;

/**
 * How each collection is isolated:
 * - gym: every query is limited to the request's gym; inserts get its gymId.
 * - gymUser: limited to the gym AND the signed-in user (private AI chats).
 * - library: reads see global rows (gymId null) plus the gym's own; writes
 *   only touch the gym's own rows.
 * - global: not gym-owned (identity, gyms, cross-gym transfers, business
 *   partners). Only the narrow modules that own them read or write them.
 */
export const COLLECTION_SCOPES: Record<CollectionName, "gym" | "gymUser" | "library" | "global"> = {
  users: "global",
  sessions: "global",
  passwordResetTokens: "gym",
  rateLimits: "global",
  otpCodes: "global",
  gyms: "global",
  gymStaff: "gym",
  counters: "gym",
  members: "gym",
  membershipPlans: "gym",
  memberships: "gym",
  membershipFreezes: "gym",
  payments: "gym",
  attendance: "gym",
  exercises: "library",
  workoutPlans: "gym",
  workoutPlanVersions: "gym",
  workoutLogs: "gym",
  progressEntries: "gym",
  aiGenerations: "gym",
  notifications: "gym",
  auditLogs: "gym",
  announcements: "gym",
  assistantThreads: "gymUser",
  assistantMessages: "gymUser",
  assistantActions: "gymUser",
  gymEquipment: "gym",
  equipmentReports: "gym",
  equipmentQueue: "gym",
  nutritionPlans: "gym",
  foodLogs: "gym",
  partnerLinks: "gym",
  partnerBlocks: "gym",
  partnerReports: "gym",
  partnerCheers: "gym",
  onlineOrders: "gym",
  upiClaims: "gym",
  autopays: "gym",
  gymTransfers: "global",
  businessPartners: "global",
  partnerServices: "global",
  partnerEnquiries: "global",
  partnerReviews: "global",
};
