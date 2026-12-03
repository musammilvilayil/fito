import { beforeEach, describe, expect, it } from "vitest";
import { inGym } from "@/server/auth/context";
import { resolveSession, type SessionInfo } from "@/server/auth/session";
import { AppError } from "@/server/errors";
import { joinGym, registerMember } from "@/server/modules/auth/member-signup";
import {
  availableWorkspaces,
  businessDetail,
  cancelEnquiry,
  createBusiness,
  createEnquiry,
  decideBusiness,
  moderateReview,
  myBusiness,
  myEnquiries,
  partnerInbox,
  partnerReply,
  platformOverview,
  reportedReviews,
  reportReview,
  saveReview,
  saveService,
  searchBusinesses,
  submitForVerification,
  updateBusiness,
} from "@/server/modules/business/service";
import { listNotifications } from "@/server/modules/notifications/service";
import {
  businessProfileSchema,
  businessServiceSchema,
  enquirySchema,
  partnerSearchSchema,
  verificationDecisionSchema,
  verificationSubmitSchema,
} from "@/shared/schemas/business";
import { contextFor, meta, newGym, resetDb, testDb, uniquePhone } from "../support/db";

const status = (e: unknown) => (e instanceof AppError ? e.status : String(e));
const profile = (over: Record<string, unknown> = {}) =>
  businessProfileSchema.parse({
    businessName: "Kochi Sports Physio",
    category: "physiotherapist",
    description: "Sports injury rehab, mobility assessments and return-to-training plans for gym members.",
    city: "Kochi",
    serviceArea: "Ernakulam",
    phone: "+919800000001",
    email: "clinic@example.com",
    website: "https://example.com",
    credentials: "BPT, MPT (Sports)",
    ...over,
  });

async function person(name: string) {
  const r = await registerMember({ fullName: name, phone: uniquePhone(), email: null, password: "member-pass-1" }, meta);
  return { token: r.token, session: (await resolveSession(r.token))! };
}
const refresh = async (p: { token: string }) => (await resolveSession(p.token))!;

async function platformAdmin() {
  const p = await person("Platform Admin");
  await (await testDb()).collection<{ _id: string }>("users").updateOne({ _id: p.session.user.id }, { $set: { isPlatformAdmin: true } });
  return refresh(p);
}

async function verifiedBusiness(admin: SessionInfo) {
  const owner = await person("Dr Meera Pillai");
  const { id } = await createBusiness(owner.session, profile());
  await saveService(owner.session, businessServiceSchema.parse({ title: "Injury assessment", description: "45-minute assessment", priceType: "fixed", price: 800, durationMinutes: 45, mode: "in_person" }));
  await submitForVerification(owner.session, verificationSubmitSchema.parse({ documents: [{ label: "IAP registration", reference: "L-12345" }], confirm: true }));
  await decideBusiness(admin, id, verificationDecisionSchema.parse({ action: "verify" }));
  return { owner, id };
}

describe("business partners", () => {
  beforeEach(resetDb);

  it("goes from draft to verified only through the platform team", async () => {
    const admin = await platformAdmin();
    const owner = await person("Dr Meera Pillai");
    const { id } = await createBusiness(owner.session, profile());
    expect(status(await createBusiness(owner.session, profile()).catch((e) => e))).toBe(409);
    expect(await availableWorkspaces(await refresh(owner))).toEqual({ business: true, platform: false });

    // Needs a service and a registration reference before review.
    const submit = () => submitForVerification(owner.session, verificationSubmitSchema.parse({ documents: [{ label: "IAP registration", reference: "L-12345" }], confirm: true }));
    expect(status(await submit().catch((e) => e))).toBe(400);
    expect(businessServiceSchema.safeParse({ title: "Session", priceType: "fixed", mode: "online" }).success).toBe(false);
    await saveService(owner.session, businessServiceSchema.parse({ title: "Injury assessment", priceType: "fixed", price: 800, durationMinutes: 45, mode: "in_person" }));
    expect(await submit()).toEqual({ status: "pending_review" });

    // Not public until verified; members and owners can't verify.
    const member = await person("Asha Nair");
    expect(await searchBusinesses(member.session, partnerSearchSchema.parse({}))).toEqual([]);
    expect(status(await decideBusiness(owner.session, id, verificationDecisionSchema.parse({ action: "verify" })).catch((e) => e))).toBe(403);
    expect(status(await platformOverview(member.session).catch((e) => e))).toBe(403);
    expect(verificationDecisionSchema.safeParse({ action: "reject" }).success).toBe(false); // a note is required

    await decideBusiness(admin, id, verificationDecisionSchema.parse({ action: "verify" }));
    const found = await searchBusinesses(member.session, partnerSearchSchema.parse({ category: "physiotherapist" }));
    expect(found).toMatchObject([{ id, businessName: "Kochi Sports Physio", rating: null }]);
    expect(JSON.stringify(found)).not.toContain("clinic@example.com"); // contact stays private until they reply
    const overview = await platformOverview(admin);
    expect(overview.businesses).toEqual({ verified: 1 });
    expect(overview.recentActions.map((a) => a.action)).toContain("business.verify");

    // Changing identity details sends a verified profile back to review.
    expect(await updateBusiness(owner.session, profile({ description: "Updated description that is long enough to pass." }))).toEqual({ status: "verified" });
    expect(await updateBusiness(owner.session, profile({ credentials: "BPT" }))).toEqual({ status: "pending_review" });
    expect(await searchBusinesses(member.session, partnerSearchSchema.parse({}))).toEqual([]);
  });

  it("carries enquiries with only the contact and health details the member chose", async () => {
    const admin = await platformAdmin();
    const { owner, id } = await verifiedBusiness(admin);
    const { ctx: gymOwner } = await newGym("Member Gym");
    const member = await person("Asha Nair");
    await joinGym(member.session, gymOwner.gym.id);

    expect(enquirySchema.safeParse({ message: "Knee pain after squats", healthNotes: "ACL surgery 2023", healthConsent: false }).success).toBe(false);
    const detail = await businessDetail(member.session, id);
    await createEnquiry(member.session, id, enquirySchema.parse({ serviceId: detail.services[0]!.id, message: "Knee pain after squats, can I book?", sharePhone: true, healthNotes: "ACL surgery 2023", healthConsent: true }));
    await createEnquiry(member.session, id, enquirySchema.parse({ message: "Second question about pricing", sharePhone: true }));

    const inbox = await partnerInbox(owner.session);
    expect(inbox).toHaveLength(2);
    const withHealth = inbox.find((e) => e.healthNotes)!;
    expect(withHealth).toMatchObject({ contactPhone: member.session.user.phone, contactEmail: null, healthConsent: true, serviceTitle: "Injury assessment", status: "new" });
    expect(inbox.find((e) => !e.healthNotes)!.healthConsent).toBe(false);

    // Another provider sees nothing.
    const other = await person("Other Provider");
    await createBusiness(other.session, profile({ businessName: "Other Clinic" }));
    expect(await partnerInbox(other.session)).toEqual([]);

    // No review before the provider replies.
    expect(status(await saveReview(member.session, id, { rating: 5, text: "Great" }).catch((e) => e))).toBe(403);
    await partnerReply(owner.session, withHealth._id, "Yes, Tuesday 6 pm works.");
    expect((await myEnquiries(member.session)).find((e) => e._id === withHealth._id)).toMatchObject({ status: "responded", thread: [{ from: "partner", text: "Yes, Tuesday 6 pm works." }] });
    const memberCtx = await contextFor(member.token);
    expect((await inGym(memberCtx, (tx) => listNotifications(tx, memberCtx))).items[0]?.title).toBe("Kochi Sports Physio replied to your enquiry");

    // Reviews: one per person, rating kept in sync through moderation.
    await saveReview(member.session, id, { rating: 4, text: "Helpful" });
    await saveReview(member.session, id, { rating: 5, text: "Very helpful" });
    expect((await businessDetail(member.session, id)).business).toMatchObject({ rating: 5, ratingCount: 1 });
    const reviewId = (await businessDetail(member.session, id)).reviews[0]!.id;
    await reportReview(owner.session, reviewId);
    expect((await reportedReviews(admin)).map((r) => r.businessName)).toEqual(["Kochi Sports Physio"]);
    await moderateReview(admin, reviewId, "hidden");
    expect((await businessDetail(member.session, id)).business).toMatchObject({ rating: null, ratingCount: 0 });

    // The member can cancel; a cancelled enquiry can't be replied to.
    const second = inbox.find((e) => !e.healthNotes)!;
    await cancelEnquiry(member.session, second._id);
    expect(status(await partnerReply(owner.session, second._id, "Hello").catch((e) => e))).toBe(404);

    // Suspension hides the provider and stops replies.
    await decideBusiness(admin, id, verificationDecisionSchema.parse({ action: "suspend", note: "Complaints under review" }));
    expect(status(await businessDetail(member.session, id).catch((e) => e))).toBe(404);
    expect(status(await partnerReply(owner.session, withHealth._id, "Hi").catch((e) => e))).toBe(403);
    expect((await myBusiness(owner.session))!.business.status).toBe("suspended");
  });
});
