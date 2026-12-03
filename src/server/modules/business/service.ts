import "server-only";
import type { z } from "zod";
import type {
  businessProfileSchema,
  businessServiceSchema,
  enquirySchema,
  partnerSearchSchema,
  reviewSchema,
  verificationDecisionSchema,
  verificationSubmitSchema,
} from "@/shared/schemas/business";
import { rateLimit, type SessionInfo } from "../../auth/session";
import { escapeRegex, withScope, type Tx } from "../../db/scope";
import type { BusinessPartnerDoc, PartnerEnquiryDoc } from "../../db/types";
import { badRequest, conflict, forbidden, notFound } from "../../errors";
import { auditPlatform } from "../audit";
import { currentMemberGym } from "../auth/service";
import { notifyInGym } from "../notifications/service";

/**
 * Verified business partners (nutritionists, physios, coaches, equipment,
 * wellness): a separate account workspace, distinct from workout partners.
 *
 * Collections here are global (a provider serves many gyms' members), so
 * every query filters by the owner, the enquiring person, or status
 * "verified". Members' health notes reach a provider only when typed into an
 * enquiry with explicit consent. FITO doesn't take payment or commission.
 */

function asUser<T>(s: SessionInfo, fn: (tx: Tx) => Promise<T>) {
  return withScope({ userId: s.user.id }, fn);
}

/* ------------------------------------------------------------ owner */

async function ownBusiness(tx: Tx, s: SessionInfo) {
  const b = await tx.businessPartners.findOne({ ownerUserId: s.user.id });
  if (!b) throw notFound("Set up your business profile first.");
  return b;
}

export async function myBusiness(s: SessionInfo) {
  return asUser(s, async (tx) => {
    const b = await tx.businessPartners.findOne({ ownerUserId: s.user.id });
    if (!b) return null;
    const services = await tx.partnerServices.find({ partnerId: b._id }).sort({ isActive: -1, createdAt: 1 }).toArray();
    const monthAgo = new Date(Date.now() - 30 * 86_400_000);
    const [open, last30, booked30] = [
      await tx.partnerEnquiries.countDocuments({ partnerId: b._id, status: "new" }),
      await tx.partnerEnquiries.countDocuments({ partnerId: b._id, createdAt: { $gte: monthAgo } }),
      await tx.partnerEnquiries.countDocuments({ partnerId: b._id, status: "booked", updatedAt: { $gte: monthAgo } }),
    ];
    return { business: b, services, stats: { newEnquiries: open, enquiries30: last30, booked30, rating: b.ratingCount ? Math.round((b.ratingSum / b.ratingCount) * 10) / 10 : null, ratingCount: b.ratingCount } };
  });
}

export async function createBusiness(s: SessionInfo, input: z.output<typeof businessProfileSchema>) {
  await rateLimit(`business-create:${s.user.id}`, 5, 86_400);
  return asUser(s, async (tx) => {
    if (await tx.businessPartners.exists({ ownerUserId: s.user.id })) throw conflict("You already have a business profile.");
    const now = new Date();
    const b = await tx.businessPartners.insertOne({
      ownerUserId: s.user.id,
      ...input,
      status: "draft",
      verification: { documents: [], submittedAt: null, reviewedByUserId: null, reviewedAt: null, note: null },
      ratingSum: 0,
      ratingCount: 0,
      createdAt: now,
      updatedAt: now,
    });
    await auditPlatform(tx, s.user.id, "business.created", "business_partner", b._id);
    await tx.sessions.updateOne({ _id: s.sessionId }, { $set: { workspace: "partner" } });
    return { id: b._id };
  });
}

/** Identity changes on a verified profile send it back for review; other edits apply at once. */
export async function updateBusiness(s: SessionInfo, input: z.output<typeof businessProfileSchema>) {
  return asUser(s, async (tx) => {
    const b = await ownBusiness(tx, s);
    if (b.status === "suspended") throw forbidden("Your profile is suspended. Contact FITO support.");
    const identityChanged = b.businessName !== input.businessName || b.category !== input.category || (b.credentials ?? null) !== input.credentials;
    const reReview = b.status === "verified" && identityChanged;
    await tx.businessPartners.updateOne(
      { _id: b._id },
      { $set: { ...input, updatedAt: new Date(), ...(reReview ? { status: "pending_review", "verification.submittedAt": new Date() } : {}) } },
    );
    if (reReview) await auditPlatform(tx, s.user.id, "business.resubmitted", "business_partner", b._id, { reason: "identity changed" });
    return { status: reReview ? "pending_review" : b.status };
  });
}

export async function submitForVerification(s: SessionInfo, input: z.output<typeof verificationSubmitSchema>) {
  return asUser(s, async (tx) => {
    const b = await ownBusiness(tx, s);
    if (!["draft", "rejected"].includes(b.status)) throw conflict(b.status === "pending_review" ? "Your profile is already in review." : "Your profile isn't waiting for verification.");
    if (!(await tx.partnerServices.exists({ partnerId: b._id, isActive: true }))) throw badRequest("Add at least one service before submitting.");
    await tx.businessPartners.updateOne(
      { _id: b._id },
      { $set: { status: "pending_review", "verification.documents": input.documents, "verification.submittedAt": new Date(), "verification.note": null, updatedAt: new Date() } },
    );
    await auditPlatform(tx, s.user.id, "business.submitted", "business_partner", b._id);
    return { status: "pending_review" as const };
  });
}

export async function saveService(s: SessionInfo, input: z.output<typeof businessServiceSchema>, serviceId?: string) {
  return asUser(s, async (tx) => {
    const b = await ownBusiness(tx, s);
    const doc = {
      title: input.title,
      description: input.description,
      priceType: input.priceType,
      pricePaise: input.priceType === "enquiry" || input.price == null ? null : Math.round(input.price * 100),
      durationMinutes: input.durationMinutes ?? null,
      mode: input.mode,
      isActive: input.isActive,
      updatedAt: new Date(),
    };
    if (serviceId) {
      const r = await tx.partnerServices.updateOne({ _id: serviceId, partnerId: b._id }, { $set: doc });
      if (r.matchedCount === 0) throw notFound("Service not found.");
      return { id: serviceId };
    }
    if ((await tx.partnerServices.countDocuments({ partnerId: b._id })) >= 30) throw badRequest("You can list up to 30 services.");
    const created = await tx.partnerServices.insertOne({ partnerId: b._id, ...doc, createdAt: new Date() });
    return { id: created._id };
  });
}

export async function partnerInbox(s: SessionInfo, status?: PartnerEnquiryDoc["status"]) {
  return asUser(s, async (tx) => {
    const b = await ownBusiness(tx, s);
    return tx.partnerEnquiries
      .find({ partnerId: b._id, ...(status ? { status } : {}) })
      .sort({ updatedAt: -1 })
      .limit(100)
      .toArray();
  });
}

async function memberNotice(tx: Tx, userId: string, item: { type: string; title: string; body?: string | null; link: string }) {
  const gym = await currentMemberGym(tx, userId);
  if (gym) await notifyInGym(tx, gym.gymId, [{ userId, ...item }]);
}

export async function partnerReply(s: SessionInfo, enquiryId: string, text: string) {
  return asUser(s, async (tx) => {
    const b = await ownBusiness(tx, s);
    if (b.status !== "verified") throw forbidden("Only verified providers can reply.");
    const e = await tx.partnerEnquiries.findOneAndUpdate(
      { _id: enquiryId, partnerId: b._id, status: { $in: ["new", "responded", "booked"] } },
      { $push: { thread: { from: "partner", text, at: new Date() } }, $set: { updatedAt: new Date() } },
    );
    if (!e) throw notFound("Enquiry not found or closed.");
    if (e.status === "new") await tx.partnerEnquiries.updateOne({ _id: e._id }, { $set: { status: "responded" } });
    await memberNotice(tx, e.userId, { type: "enquiry.reply", title: `${b.businessName} replied to your enquiry`, link: "/me/discover/enquiries" });
    return { ok: true };
  });
}

export async function partnerSetEnquiryStatus(s: SessionInfo, enquiryId: string, status: "booked" | "closed") {
  return asUser(s, async (tx) => {
    const b = await ownBusiness(tx, s);
    const r = await tx.partnerEnquiries.updateOne({ _id: enquiryId, partnerId: b._id, status: { $nin: ["cancelled", "closed"] } }, { $set: { status, updatedAt: new Date() } });
    if (r.matchedCount === 0) throw notFound("Enquiry not found or closed.");
    return { status };
  });
}

export async function partnerReviewsForOwner(s: SessionInfo) {
  return asUser(s, async (tx) => {
    const b = await ownBusiness(tx, s);
    return tx.partnerReviews.find({ partnerId: b._id }).sort({ createdAt: -1 }).limit(100).toArray();
  });
}

/* ----------------------------------------------------------- members */

const publicBusiness = (b: BusinessPartnerDoc) => ({
  id: b._id,
  businessName: b.businessName,
  category: b.category,
  description: b.description,
  city: b.city,
  serviceArea: b.serviceArea,
  website: b.website,
  credentials: b.credentials,
  rating: b.ratingCount ? Math.round((b.ratingSum / b.ratingCount) * 10) / 10 : null,
  ratingCount: b.ratingCount,
  verifiedAt: b.verification.reviewedAt,
});

export async function searchBusinesses(s: SessionInfo, input: z.output<typeof partnerSearchSchema>) {
  return asUser(s, async (tx) => {
    const q = input.q ? new RegExp(escapeRegex(input.q), "i") : null;
    const rows = await tx.businessPartners
      .find({
        status: "verified",
        ...(input.category ? { category: input.category } : {}),
        ...(q ? { $or: [{ businessName: q }, { city: q }, { serviceArea: q }, { description: q }] } : {}),
      })
      .sort({ ratingCount: -1, businessName: 1 })
      .limit(50)
      .toArray();
    return rows.map(publicBusiness);
  });
}

export async function businessDetail(s: SessionInfo, partnerId: string) {
  return asUser(s, async (tx) => {
    const b = await tx.businessPartners.findOne({ _id: partnerId, status: "verified" });
    if (!b) throw notFound("This provider isn't available.");
    const services = await tx.partnerServices.find({ partnerId, isActive: true }).sort({ createdAt: 1 }).toArray();
    const reviews = await tx.partnerReviews.find({ partnerId, status: "published" }).sort({ createdAt: -1 }).limit(30).toArray();
    const mine = await tx.partnerEnquiries.find({ partnerId, userId: s.user.id }).sort({ createdAt: -1 }).limit(5).toArray();
    const canReview = mine.some((e) => ["responded", "booked", "closed"].includes(e.status));
    const myReview = await tx.partnerReviews.findOne({ partnerId, userId: s.user.id });
    return {
      business: publicBusiness(b),
      services: services.map((v) => ({ id: v._id, title: v.title, description: v.description, priceType: v.priceType, pricePaise: v.pricePaise, durationMinutes: v.durationMinutes, mode: v.mode })),
      reviews: reviews.map((r) => ({ id: r._id, userName: r.userName, rating: r.rating, text: r.text, createdAt: r.createdAt, mine: r.userId === s.user.id })),
      canReview,
      myReview: myReview ? { rating: myReview.rating, text: myReview.text } : null,
      hasOpenEnquiry: mine.some((e) => ["new", "responded", "booked"].includes(e.status)),
    };
  });
}

export async function createEnquiry(s: SessionInfo, partnerId: string, input: z.output<typeof enquirySchema>) {
  await rateLimit(`enquiry:${s.user.id}`, 10, 86_400);
  return asUser(s, async (tx) => {
    const b = await tx.businessPartners.findOne({ _id: partnerId, status: "verified" });
    if (!b) throw notFound("This provider isn't available.");
    if (b.ownerUserId === s.user.id) throw badRequest("You can't enquire with your own business.");
    const service = input.serviceId ? await tx.partnerServices.findOne({ _id: input.serviceId, partnerId, isActive: true }) : null;
    if (input.serviceId && !service) throw badRequest("That service isn't available any more.");
    if (!input.sharePhone && !input.shareEmail) throw badRequest("Share at least one way for them to reach you, or they can only reply here.", { fieldErrors: { sharePhone: "Choose a contact" } });
    if ((input.sharePhone && !s.user.phone) || (input.shareEmail && !s.user.email)) throw badRequest("Your account doesn't have that contact detail.");
    const now = new Date();
    const e = await tx.partnerEnquiries.insertOne({
      partnerId,
      partnerName: b.businessName,
      serviceId: service?._id ?? null,
      serviceTitle: service?.title ?? null,
      userId: s.user.id,
      userName: s.user.fullName,
      contactPhone: input.sharePhone ? s.user.phone : null,
      contactEmail: input.shareEmail ? s.user.email : null,
      message: input.message,
      preferredTime: input.preferredTime,
      healthConsent: Boolean(input.healthNotes && input.healthConsent),
      healthNotes: input.healthConsent ? input.healthNotes : null,
      status: "new",
      thread: [],
      createdAt: now,
      updatedAt: now,
    });
    return { id: e._id };
  });
}

export async function myEnquiries(s: SessionInfo) {
  return asUser(s, (tx) => tx.partnerEnquiries.find({ userId: s.user.id }).sort({ updatedAt: -1 }).limit(50).toArray());
}

export async function memberReply(s: SessionInfo, enquiryId: string, text: string) {
  return asUser(s, async (tx) => {
    const r = await tx.partnerEnquiries.updateOne(
      { _id: enquiryId, userId: s.user.id, status: { $in: ["new", "responded", "booked"] } },
      { $push: { thread: { from: "member", text, at: new Date() } }, $set: { updatedAt: new Date() } },
    );
    if (r.matchedCount === 0) throw notFound("Enquiry not found or closed.");
    return { ok: true };
  });
}

export async function cancelEnquiry(s: SessionInfo, enquiryId: string) {
  return asUser(s, async (tx) => {
    const r = await tx.partnerEnquiries.updateOne({ _id: enquiryId, userId: s.user.id, status: { $in: ["new", "responded", "booked"] } }, { $set: { status: "cancelled", updatedAt: new Date() } });
    if (r.matchedCount === 0) throw notFound("Enquiry not found or already closed.");
    return { status: "cancelled" as const };
  });
}

/** One review per person per provider, only after the provider replied to their enquiry. */
export async function saveReview(s: SessionInfo, partnerId: string, input: z.output<typeof reviewSchema>) {
  return asUser(s, async (tx) => {
    const b = await tx.businessPartners.findOne({ _id: partnerId, status: "verified" });
    if (!b) throw notFound("This provider isn't available.");
    if (!(await tx.partnerEnquiries.exists({ partnerId, userId: s.user.id, status: { $in: ["responded", "booked", "closed"] } }))) {
      throw forbidden("You can review a provider after they've replied to your enquiry.");
    }
    const existing = await tx.partnerReviews.findOne({ partnerId, userId: s.user.id });
    if (existing) {
      await tx.partnerReviews.updateOne({ _id: existing._id }, { $set: { rating: input.rating, text: input.text, createdAt: new Date() } });
      if (existing.status === "published") await tx.businessPartners.updateOne({ _id: partnerId }, { $inc: { ratingSum: input.rating - existing.rating } });
    } else {
      await tx.partnerReviews.insertOne({ partnerId, userId: s.user.id, userName: publicReviewer(s.user.fullName), rating: input.rating, text: input.text, status: "published", reported: false, createdAt: new Date() });
      await tx.businessPartners.updateOne({ _id: partnerId }, { $inc: { ratingSum: input.rating, ratingCount: 1 } });
    }
    return { ok: true };
  });
}

const publicReviewer = (name: string) => {
  const parts = name.trim().split(/\s+/);
  return parts.length > 1 ? `${parts[0]} ${parts.at(-1)![0]!.toUpperCase()}.` : parts[0]!;
};

/** Providers (or anyone) can flag a review for the platform team. */
export async function reportReview(s: SessionInfo, reviewId: string) {
  await rateLimit(`review-report:${s.user.id}`, 20, 86_400);
  return asUser(s, async (tx) => {
    const r = await tx.partnerReviews.updateOne({ _id: reviewId }, { $set: { reported: true } });
    if (r.matchedCount === 0) throw notFound("Review not found.");
    return { ok: true };
  });
}

/* ---------------------------------------------------------- platform */

export function requirePlatformAdmin(s: SessionInfo) {
  if (!s.user.isPlatformAdmin) throw forbidden("Only FITO platform administrators can do that.");
}

export async function platformOverview(s: SessionInfo) {
  requirePlatformAdmin(s);
  return asUser(s, async (tx) => {
    const members = tx.unscoped("members");
    const byStatus = await tx.businessPartners.aggregate<{ _id: string; n: number }>([{ $group: { _id: "$status", n: { $sum: 1 } } }]).toArray();
    return {
      gyms: await tx.gyms.countDocuments({ "settings.demo": { $ne: true } }),
      demoGyms: await tx.gyms.countDocuments({ "settings.demo": true }),
      members: await members.countDocuments({ status: "active" }),
      users: await tx.users.countDocuments(),
      openTransfers: await tx.gymTransfers.countDocuments({ status: { $in: ["pending_current_gym", "pending_destination_gym", "pending_member_consent"] } }),
      businesses: Object.fromEntries(byStatus.map((r) => [r._id, r.n])) as Partial<Record<BusinessPartnerDoc["status"], number>>,
      reportedReviews: await tx.partnerReviews.countDocuments({ reported: true, status: "published" }),
      recentActions: await tx.unscoped("auditLogs").find({ gymId: null }).sort({ createdAt: -1 }).limit(20).toArray(),
    };
  });
}

export async function platformBusinesses(s: SessionInfo, status?: BusinessPartnerDoc["status"]) {
  requirePlatformAdmin(s);
  return asUser(s, (tx) =>
    tx.businessPartners
      .find(status ? { status } : {})
      .sort({ "verification.submittedAt": -1, updatedAt: -1 })
      .limit(200)
      .toArray(),
  );
}

export async function platformBusinessDetail(s: SessionInfo, id: string) {
  requirePlatformAdmin(s);
  return asUser(s, async (tx) => {
    const b = await tx.businessPartners.byId(id);
    if (!b) throw notFound("Business not found.");
    const owner = await tx.users.findOne({ _id: b.ownerUserId }, { projection: { fullName: 1, email: 1, phone: 1, createdAt: 1 } });
    const services = await tx.partnerServices.find({ partnerId: id }).toArray();
    const enquiries = await tx.partnerEnquiries.countDocuments({ partnerId: id });
    return { business: b, owner, services, enquiries };
  });
}

export async function decideBusiness(s: SessionInfo, id: string, input: z.output<typeof verificationDecisionSchema>) {
  requirePlatformAdmin(s);
  return asUser(s, async (tx) => {
    const b = await tx.businessPartners.byId(id);
    if (!b) throw notFound("Business not found.");
    const allowed: Record<typeof input.action, BusinessPartnerDoc["status"][]> = {
      verify: ["pending_review"],
      reject: ["pending_review"],
      suspend: ["verified"],
      reinstate: ["suspended"],
    };
    if (!allowed[input.action].includes(b.status)) throw conflict(`Can't ${input.action} a profile that is ${b.status.replace("_", " ")}.`);
    const status: BusinessPartnerDoc["status"] = { verify: "verified", reject: "rejected", suspend: "suspended", reinstate: "verified" }[input.action] as BusinessPartnerDoc["status"];
    await tx.businessPartners.updateOne(
      { _id: id, status: b.status },
      { $set: { status, "verification.reviewedByUserId": s.user.id, "verification.reviewedAt": new Date(), "verification.note": input.note, updatedAt: new Date() } },
    );
    await auditPlatform(tx, s.user.id, `business.${input.action}`, "business_partner", id, { note: input.note });
    return { status };
  });
}

export async function reportedReviews(s: SessionInfo) {
  requirePlatformAdmin(s);
  return asUser(s, async (tx) => {
    const rows = await tx.partnerReviews.find({ reported: true }).sort({ createdAt: -1 }).limit(100).toArray();
    const names = new Map((await tx.businessPartners.find({ _id: { $in: rows.map((r) => r.partnerId) } }, { projection: { businessName: 1 } }).toArray()).map((b) => [b._id, b.businessName]));
    return rows.map((r) => ({ ...r, businessName: names.get(r.partnerId) ?? "Unknown" }));
  });
}

export async function moderateReview(s: SessionInfo, reviewId: string, status: "published" | "hidden") {
  requirePlatformAdmin(s);
  return asUser(s, async (tx) => {
    const r = await tx.partnerReviews.byId(reviewId);
    if (!r) throw notFound("Review not found.");
    if (r.status !== status) {
      const sign = status === "hidden" ? -1 : 1;
      await tx.businessPartners.updateOne({ _id: r.partnerId }, { $inc: { ratingSum: sign * r.rating, ratingCount: sign } });
    }
    await tx.partnerReviews.updateOne({ _id: reviewId }, { $set: { status, reported: false } });
    await auditPlatform(tx, s.user.id, `review.${status}`, "partner_review", reviewId);
    return { status };
  });
}

/** Which workspaces this person can open (gym roles come from their gyms). */
export async function availableWorkspaces(s: SessionInfo) {
  const hasBusiness = await withScope({ userId: s.user.id }, (tx) => tx.businessPartners.exists({ ownerUserId: s.user.id }));
  return { business: hasBusiness, platform: s.user.isPlatformAdmin };
}
