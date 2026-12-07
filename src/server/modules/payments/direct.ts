import "server-only";
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import type { z } from "zod";
import { sellMembershipSchema } from "@/shared/schemas/billing";
import type { upiClaimSchema, upiSettingsSchema } from "@/shared/schemas/direct-pay";
import { bankForVpa, upiPayLink } from "@/shared/upi";
import { inGym, requirePermission, type GymContext } from "../../auth/context";
import { withScope, withoutTransaction, type Tx } from "../../db/scope";
import type { GymDirectPay, GymDoc } from "../../db/types";
import { env } from "../../env";
import { badRequest, conflict, forbidden, notFound } from "../../errors";
import { logger } from "../../logger";
import { audit } from "../audit";
import { createMembership } from "../memberships/service";
import { notifyMember, notifyStaff } from "../notifications/service";
import { GatewayError, paymentGateway, type GatewayOrder, type GatewayPayment } from "./gateway";
import { insertPayment } from "./service";

/*
 * Members pay the gym directly, so the money never passes through FITO:
 *
 *  - "Connect your Razorpay" (Razorpay Partners OAuth). The owner signs in
 *    to the gym's own Razorpay account; FITO gets a token to create orders
 *    on that account. Razorpay settles to the gym's bank on the gym's own
 *    schedule. Payments confirm automatically (signature + fetch, webhook).
 *  - UPI ID. The owner enters the gym's UPI ID; members pay it from any UPI
 *    app with a fixed amount, then enter the 12-digit UPI reference. Staff
 *    tick it off against their bank app. No fees at all.
 *
 * FITO takes no fee on either.
 */

const AUTH_BASE = "https://auth.razorpay.com";
const CALLBACK_PATH = "/api/v1/payments/direct/razorpay/callback";

export function oauthConfigured() {
  const e = env();
  return Boolean(e.RAZORPAY_OAUTH_CLIENT_ID && e.RAZORPAY_OAUTH_CLIENT_SECRET);
}

function oauthCreds() {
  const e = env();
  if (!e.RAZORPAY_OAUTH_CLIENT_ID || !e.RAZORPAY_OAUTH_CLIENT_SECRET) throw badRequest("Connecting Razorpay isn't set up on this server yet.");
  return { clientId: e.RAZORPAY_OAUTH_CLIENT_ID, clientSecret: e.RAZORPAY_OAUTH_CLIENT_SECRET, mode: e.RAZORPAY_OAUTH_MODE };
}

export function callbackUrl() {
  return new URL(CALLBACK_PATH, env().APP_URL).toString();
}

/* ---------------------------------------------------- token encryption */

function tokenKey() {
  return createHash("sha256").update(`fito-direct-pay|${oauthCreds().clientSecret}`).digest();
}

export function sealToken(plain: string) {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", tokenKey(), iv);
  const enc = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return [iv, c.getAuthTag(), enc].map((b) => b.toString("base64url")).join(".");
}

export function openToken(sealed: string) {
  const [iv, tag, enc] = sealed.split(".").map((p) => Buffer.from(p, "base64url"));
  if (!iv || !tag || !enc) throw new Error("bad token");
  const d = createDecipheriv("aes-256-gcm", tokenKey(), iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(enc), d.final()]).toString("utf8");
}

const sha = (s: string) => createHash("sha256").update(s).digest("hex");

function safeEqual(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/* ------------------------------------------------------------- settings */

function emptyDirect(): GymDirectPay {
  return { method: null, razorpay: null, upi: null, pendingState: null, updatedAt: new Date() };
}

async function loadGym(tx: Tx, gymId: string) {
  const gym = await tx.gyms.findOne({ _id: gymId });
  if (!gym) throw notFound("Gym not found.");
  return gym;
}

/** How members pay this gym in the app right now. */
export type PayMode = "razorpay" | "upi" | "route" | "off";

export function payModeFor(gym: Pick<GymDoc, "directPay" | "payouts">): PayMode {
  const d = gym.directPay;
  if (d?.method === "upi" && d.upi) return "upi";
  if (d?.method === "razorpay" && d.razorpay && oauthConfigured()) return "razorpay";
  const p = gym.payouts;
  if (paymentGateway() && p?.status === "active" && p.razorpayAccountId) return "route";
  return "off";
}

/** What the owner sees (never the tokens). */
export function directView(gym: Pick<GymDoc, "directPay" | "payouts">) {
  const d = gym.directPay;
  return {
    mode: payModeFor(gym),
    method: d?.method ?? null,
    oauthAvailable: oauthConfigured(),
    routeActive: gym.payouts?.status === "active",
    razorpay: d?.razorpay ? { accountId: d.razorpay.accountId, mode: d.razorpay.mode, connectedAt: d.razorpay.connectedAt } : null,
    upi: d?.upi ? { vpa: d.upi.vpa, payeeName: d.upi.payeeName, verifiedName: d.upi.verifiedName, bank: bankForVpa(d.upi.vpa) } : null,
  };
}
export type DirectView = ReturnType<typeof directView>;

/** Asks Razorpay whose UPI ID this is (with FITO's own keys). Null when it can't tell. */
async function lookupVpaName(vpa: string): Promise<{ valid: boolean; name: string | null } | null> {
  const e = env();
  if (e.PAYMENTS_PROVIDER !== "razorpay" || !e.RAZORPAY_KEY_ID || !e.RAZORPAY_KEY_SECRET) return null;
  try {
    const res = await fetch("https://api.razorpay.com/v1/payments/validate/vpa", {
      method: "POST",
      headers: { authorization: `Basic ${Buffer.from(`${e.RAZORPAY_KEY_ID}:${e.RAZORPAY_KEY_SECRET}`).toString("base64")}`, "content-type": "application/json" },
      body: JSON.stringify({ vpa }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return null;
    const j = (await res.json()) as { success?: boolean; customer_name?: string | null };
    return { valid: Boolean(j.success), name: j.customer_name ?? null };
  } catch {
    return null;
  }
}

/** Checks a UPI ID before saving it: the bank behind it and, when Razorpay can tell, the account holder's name. */
export async function checkUpiId(ctx: GymContext, vpa: string) {
  requirePermission(ctx, "gym.manage");
  const looked = await lookupVpaName(vpa);
  if (looked && !looked.valid) throw badRequest("That UPI ID doesn't exist. Check it in your UPI app.", { fieldErrors: { vpa: "UPI ID not found" } });
  return { vpa, bank: bankForVpa(vpa), name: looked?.name ?? null, checked: Boolean(looked) };
}

export async function saveUpi(ctx: GymContext, input: z.output<typeof upiSettingsSchema>) {
  const checked = await checkUpiId(ctx, input.vpa);
  return inGym(ctx, async (tx) => {
    const gym = await loadGym(tx, ctx.gym.id);
    const d = gym.directPay ?? emptyDirect();
    const now = new Date();
    const next: GymDirectPay = {
      ...d,
      method: "upi",
      upi: { vpa: input.vpa, payeeName: input.payeeName, verifiedName: checked.name, setAt: now, setByUserId: ctx.user.id },
      updatedAt: now,
    };
    await tx.gyms.updateOne({ _id: gym._id }, { $set: { directPay: next, updatedAt: now } });
    await audit(tx, ctx, "direct_pay.upi", "gym", gym._id, { vpa: input.vpa });
    return directView({ ...gym, directPay: next });
  });
}

export async function setPayMethod(tx: Tx, ctx: GymContext, method: "razorpay" | "upi" | "route") {
  requirePermission(ctx, "gym.manage");
  const gym = await loadGym(tx, ctx.gym.id);
  const d = gym.directPay ?? emptyDirect();
  if (method === "upi" && !d.upi) throw badRequest("Add your UPI ID first.");
  if (method === "razorpay" && !d.razorpay) throw badRequest("Connect your Razorpay account first.");
  if (method === "route" && gym.payouts?.status !== "active") throw badRequest("Payments through FITO aren't set up for this gym.");
  const now = new Date();
  const next: GymDirectPay = { ...d, method: method === "route" ? null : method, updatedAt: now };
  await tx.gyms.updateOne({ _id: gym._id }, { $set: { directPay: next, updatedAt: now } });
  await audit(tx, ctx, "direct_pay.method", "gym", gym._id, { method });
  return directView({ ...gym, directPay: next });
}

export async function removeUpi(tx: Tx, ctx: GymContext) {
  requirePermission(ctx, "gym.manage");
  const gym = await loadGym(tx, ctx.gym.id);
  const d = gym.directPay ?? emptyDirect();
  const next: GymDirectPay = { ...d, upi: null, method: d.method === "upi" ? null : d.method, updatedAt: new Date() };
  await tx.gyms.updateOne({ _id: gym._id }, { $set: { directPay: next } });
  await audit(tx, ctx, "direct_pay.upi_remove", "gym", gym._id);
  return directView({ ...gym, directPay: next });
}

/* ------------------------------------------------------- Razorpay OAuth */

/** Step 1: the URL of Razorpay's sign-in page for this gym's owner. */
export async function startRazorpayConnect(tx: Tx, ctx: GymContext) {
  requirePermission(ctx, "gym.manage");
  const { clientId } = oauthCreds();
  const state = randomBytes(24).toString("base64url");
  const gym = await loadGym(tx, ctx.gym.id);
  const d = gym.directPay ?? emptyDirect();
  await tx.gyms.updateOne(
    { _id: gym._id },
    { $set: { directPay: { ...d, pendingState: { hash: sha(state), userId: ctx.user.id, expiresAt: new Date(Date.now() + 15 * 60_000) } } } },
  );
  const url = new URL(`${AUTH_BASE}/authorize`);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("redirect_uri", callbackUrl());
  url.searchParams.set("scope", "read_write");
  url.searchParams.set("state", `${ctx.gym.id}.${state}`);
  return { url: url.toString() };
}

type TokenResponse = { access_token: string; refresh_token: string; public_token: string; expires_in: number; razorpay_account_id?: string };

async function tokenCall(body: Record<string, string>): Promise<TokenResponse> {
  const res = await fetch(`${AUTH_BASE}/token`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });
  const text = await res.text();
  if (!res.ok) {
    logger.warn("razorpay_oauth_token_failed", { status: res.status, body: text.slice(0, 200) });
    throw new GatewayError("Razorpay didn't accept the sign-in. Try connecting again.", res.status);
  }
  return JSON.parse(text) as TokenResponse;
}

/** Step 2: Razorpay sent the owner back with ?code&state. */
export async function finishRazorpayConnect(ctx: GymContext, input: { code: string; state: string }) {
  requirePermission(ctx, "gym.manage");
  const { clientId, clientSecret, mode } = oauthCreds();
  const [gymId, state] = input.state.split(".", 2);
  if (gymId !== ctx.gym.id || !state) throw forbidden("This sign-in was started for another gym. Switch to that gym and try again.");
  const pending = await inGym(ctx, async (tx) => (await loadGym(tx, ctx.gym.id)).directPay?.pendingState ?? null);
  if (!pending || pending.expiresAt < new Date() || pending.userId !== ctx.user.id || !safeEqual(pending.hash, sha(state))) {
    throw forbidden("This Razorpay sign-in expired. Start again from Online payments.");
  }
  const t = await tokenCall({ client_id: clientId, client_secret: clientSecret, grant_type: "authorization_code", redirect_uri: callbackUrl(), code: input.code, mode });
  const accountId = t.razorpay_account_id;
  if (!accountId) throw badRequest("Razorpay didn't say which account was connected. Try again.");
  return inGym(ctx, async (tx) => {
    const gym = await loadGym(tx, ctx.gym.id);
    const other = await tx.gyms.findOne({ _id: { $ne: gym._id }, "directPay.razorpay.accountId": accountId }, { projection: { name: 1 } });
    if (other) throw conflict(`That Razorpay account is already connected to ${other.name}.`);
    const now = new Date();
    const next: GymDirectPay = {
      ...(gym.directPay ?? emptyDirect()),
      method: "razorpay",
      pendingState: null,
      razorpay: {
        accountId,
        accessTokenEnc: sealToken(t.access_token),
        refreshTokenEnc: sealToken(t.refresh_token),
        publicToken: t.public_token,
        expiresAt: new Date(now.getTime() + t.expires_in * 1000),
        mode,
        connectedAt: now,
        connectedByUserId: ctx.user.id,
      },
      updatedAt: now,
    };
    await tx.gyms.updateOne({ _id: gym._id }, { $set: { directPay: next, updatedAt: now } });
    await audit(tx, ctx, "direct_pay.razorpay_connect", "gym", gym._id, { accountId, mode });
    return directView({ ...gym, directPay: next });
  });
}

export async function disconnectRazorpay(ctx: GymContext) {
  requirePermission(ctx, "gym.manage");
  const gym = await inGym(ctx, (tx) => loadGym(tx, ctx.gym.id));
  const r = gym.directPay?.razorpay;
  if (r && oauthConfigured()) {
    const { clientId, clientSecret } = oauthCreds();
    try {
      await fetch(`${AUTH_BASE}/revoke`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ client_id: clientId, client_secret: clientSecret, token_type_hint: "access_token", token: openToken(r.accessTokenEnc) }),
        signal: AbortSignal.timeout(10_000),
      });
    } catch (err) {
      logger.warn("razorpay_oauth_revoke_failed", { error: (err as Error).message });
    }
  }
  return inGym(ctx, async (tx) => {
    const fresh = await loadGym(tx, ctx.gym.id);
    const d = fresh.directPay ?? emptyDirect();
    const next: GymDirectPay = { ...d, razorpay: null, method: d.method === "razorpay" ? null : d.method, updatedAt: new Date() };
    await tx.gyms.updateOne({ _id: fresh._id }, { $set: { directPay: next } });
    await audit(tx, ctx, "direct_pay.razorpay_disconnect", "gym", fresh._id);
    return directView({ ...fresh, directPay: next });
  });
}

/** Razorpay told us the gym revoked FITO's access from its dashboard. */
export async function razorpayRevoked(accountId: string) {
  await withoutTransaction({}, async (tx) => {
    const gym = await tx.gyms.findOne({ "directPay.razorpay.accountId": accountId });
    if (!gym?.directPay) return;
    const d = gym.directPay;
    await tx.gyms.updateOne({ _id: gym._id }, { $set: { directPay: { ...d, razorpay: null, method: d.method === "razorpay" ? null : d.method, updatedAt: new Date() } } });
    logger.info("razorpay_oauth_revoked", { gymId: gym._id });
  });
}

/** A usable access token, refreshed when it's within a week of expiring. */
async function accessToken(gymId: string) {
  const gym = await withScope({ gymId }, (tx) => loadGym(tx, gymId));
  const r = gym.directPay?.razorpay;
  if (!r) throw badRequest(`${gym.name}'s Razorpay account isn't connected any more. Please pay at the front desk.`);
  if (r.expiresAt.getTime() - Date.now() > 7 * 86_400_000) return { token: openToken(r.accessTokenEnc), publicToken: r.publicToken, accountId: r.accountId };
  const { clientId, clientSecret } = oauthCreds();
  const t = await tokenCall({ client_id: clientId, client_secret: clientSecret, grant_type: "refresh_token", refresh_token: openToken(r.refreshTokenEnc) });
  const now = new Date();
  await withScope({ gymId }, (tx) =>
    tx.gyms.updateOne(
      { _id: gymId },
      {
        $set: {
          "directPay.razorpay.accessTokenEnc": sealToken(t.access_token),
          "directPay.razorpay.refreshTokenEnc": sealToken(t.refresh_token),
          "directPay.razorpay.publicToken": t.public_token,
          "directPay.razorpay.expiresAt": new Date(now.getTime() + t.expires_in * 1000),
        },
      },
    ),
  );
  return { token: t.access_token, publicToken: t.public_token, accountId: r.accountId };
}

async function directCall<T>(token: string, path: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const res = await fetch(`https://api.razorpay.com${path}`, {
    method: init?.method ?? "GET",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: init?.body ? JSON.stringify(init.body) : undefined,
    signal: AbortSignal.timeout(15_000),
  });
  const text = await res.text();
  if (!res.ok) {
    let description = text.slice(0, 200);
    try {
      description = (JSON.parse(text) as { error?: { description?: string } }).error?.description ?? description;
    } catch {
      /* not JSON */
    }
    logger.warn("razorpay_direct_error", { path: path.replace(/[A-Za-z0-9_]{14,}/g, ":id"), status: res.status, description });
    throw new GatewayError(description, res.status);
  }
  return JSON.parse(text) as T;
}

/** Orders, payments and signatures on the gym's own Razorpay account. */
export async function directGateway(gymId: string) {
  const { token, publicToken, accountId } = await accessToken(gymId);
  const { clientSecret } = oauthCreds();
  return {
    publicKey: publicToken,
    accountId,
    async createOrder(input: { amountPaise: number; receipt: string; notes: Record<string, string> }): Promise<GatewayOrder> {
      const o = await directCall<{ id: string; amount: number }>(token, "/v1/orders", {
        method: "POST",
        body: { amount: input.amountPaise, currency: "INR", receipt: input.receipt.slice(0, 40), notes: input.notes },
      });
      return { id: o.id, amountPaise: o.amount };
    },
    async fetchPayment(paymentId: string): Promise<GatewayPayment> {
      const p = await directCall<{ id: string; order_id: string | null; status: string; amount: number; method: string | null; fee: number | null }>(
        token,
        `/v1/payments/${encodeURIComponent(paymentId)}`,
      );
      const status = p.status === "captured" || p.status === "authorized" || p.status === "failed" ? p.status : "other";
      return { id: p.id, orderId: p.order_id, status, amountPaise: p.amount, method: p.method, feePaise: p.fee ?? null };
    },
    /** For OAuth, Razorpay signs the checkout with the partner app's client secret. */
    verifyCheckout(input: { orderId: string; paymentId: string; signature: string }) {
      const expected = createHmac("sha256", clientSecret).update(`${input.orderId}|${input.paymentId}`).digest("hex");
      return safeEqual(expected, input.signature);
    },
  };
}

export function verifyDirectWebhook(rawBody: string, signature: string | null) {
  const secret = env().RAZORPAY_OAUTH_WEBHOOK_SECRET;
  if (!secret || !signature) return false;
  return safeEqual(createHmac("sha256", secret).update(rawBody).digest("hex"), signature);
}

/* ----------------------------------------------------------- UPI claims */

type PricedItem = { amountPaise: number; membershipId: string | null; planId: string | null; description: string };

/** The member's UPI screen: the gym's UPI ID and a fixed-amount pay link. */
export function upiPayment(gym: Pick<GymDoc, "directPay" | "name">, item: PricedItem, memberCode: string | null) {
  const upi = gym.directPay?.upi;
  if (!upi) throw badRequest(`${gym.name} hasn't added a UPI ID yet. Please pay at the front desk.`);
  const note = `${item.description}${memberCode ? ` ${memberCode}` : ""}`;
  return {
    vpa: upi.vpa,
    payeeName: upi.payeeName,
    amountPaise: item.amountPaise,
    note,
    link: upiPayLink({ vpa: upi.vpa, payeeName: upi.payeeName, amountPaise: item.amountPaise, note }),
  };
}

export async function createUpiClaim(
  tx: Tx,
  ctx: GymContext & { memberId: string },
  input: z.output<typeof upiClaimSchema>,
  priced: PricedItem,
) {
  const gym = await loadGym(tx, ctx.gym.id);
  if (payModeFor(gym) !== "upi" || !gym.directPay?.upi) throw badRequest(`${gym.name} doesn't take UPI payments in the app right now. Please pay at the front desk.`);
  const dup = await tx.upiClaims.findOne({ utr: input.utr, status: { $ne: "rejected" } });
  if (dup) throw conflict("That UPI reference was already sent. The gym will confirm it soon.", { fieldErrors: { utr: "Already sent" } });
  const open = await tx.upiClaims.countDocuments({ memberId: ctx.memberId, status: "pending" });
  if (open >= 5) throw badRequest("You have 5 UPI payments waiting for the gym to confirm. Please wait for those first.");
  const id = randomUUID();
  const now = new Date();
  await tx.upiClaims.insertOne({
    _id: id,
    memberId: ctx.memberId,
    userId: ctx.user.id,
    purpose: input.purpose,
    membershipId: priced.membershipId,
    planId: priced.planId,
    description: priced.description,
    amountPaise: priced.amountPaise,
    vpa: gym.directPay.upi.vpa,
    utr: input.utr,
    status: "pending",
    paymentId: null,
    decidedByStaffId: null,
    decidedAt: null,
    rejectReason: null,
    createdAt: now,
  } as never);
  const member = await tx.members.findOne({ _id: ctx.memberId }, { projection: { fullName: 1 } });
  await notifyStaff(tx, ctx.gym.id, ["owner", "manager", "receptionist"], {
    type: "payment.upi_claim",
    title: `${member?.fullName ?? "A member"} paid ₹${(priced.amountPaise / 100).toLocaleString("en-IN")} by UPI`,
    body: `Check UPI ref ${input.utr} in your bank app, then confirm it in FITO.`,
    link: "/payments/online",
  });
  await audit(tx, ctx, "upi_claim.create", "upi_claim", id, { amount: priced.amountPaise, utr: input.utr });
  return { id, status: "pending" as const };
}

export async function myUpiClaims(tx: Tx, ctx: GymContext & { memberId: string }) {
  const rows = await tx.upiClaims.find({ memberId: ctx.memberId }).sort({ createdAt: -1 }).limit(10).toArray();
  return rows.map((r) => ({ id: r._id, description: r.description, amountPaise: r.amountPaise, utr: r.utr, status: r.status, rejectReason: r.rejectReason, createdAt: r.createdAt }));
}

export async function listUpiClaims(tx: Tx, ctx: GymContext) {
  requirePermission(ctx, "payments.view");
  const rows = await tx.upiClaims.find({}).sort({ status: 1, createdAt: -1 }).limit(60).toArray();
  const names = new Map(
    (await tx.members.find({ _id: { $in: [...new Set(rows.map((r) => r.memberId))] } }, { projection: { fullName: 1, memberCode: 1 } }).toArray()).map((m) => [m._id, m]),
  );
  return rows
    .sort((a, b) => (a.status === "pending" ? 0 : 1) - (b.status === "pending" ? 0 : 1) || b.createdAt.getTime() - a.createdAt.getTime())
    .map((r) => ({
      id: r._id,
      memberId: r.memberId,
      memberName: names.get(r.memberId)?.fullName ?? "Member",
      memberCode: names.get(r.memberId)?.memberCode ?? "",
      description: r.description,
      amountPaise: r.amountPaise,
      vpa: r.vpa,
      utr: r.utr,
      status: r.status,
      rejectReason: r.rejectReason,
      createdAt: r.createdAt,
    }));
}
export type UpiClaimRow = Awaited<ReturnType<typeof listUpiClaims>>[number];

/** Staff confirm (records the payment, or creates the renewal) or reject a UPI payment. */
export async function decideUpiClaim(tx: Tx, ctx: GymContext, claimId: string, decision: { decision: "confirm" } | { decision: "reject"; reason: string }) {
  requirePermission(ctx, "payments.record");
  const claim = await tx.upiClaims.findOne({ _id: claimId });
  if (!claim) throw notFound("UPI payment not found.");
  if (claim.status !== "pending") throw conflict("Someone already handled this UPI payment.");
  const now = new Date();
  const amount = `₹${(claim.amountPaise / 100).toLocaleString("en-IN")}`;
  if (decision.decision === "reject") {
    await tx.upiClaims.updateOne({ _id: claim._id, status: "pending" }, { $set: { status: "rejected", rejectReason: decision.reason, decidedAt: now, decidedByStaffId: ctx.staffId } });
    await notifyMember(tx, ctx, claim.memberId, {
      type: "payment.upi_rejected",
      title: `The gym couldn't find your UPI payment of ${amount}`,
      body: `${decision.reason} UPI ref ${claim.utr}.`,
      link: "/me/pay",
    });
    await audit(tx, ctx, "upi_claim.reject", "upi_claim", claim._id, { reason: decision.reason });
    return { status: "rejected" as const };
  }

  let membershipId = claim.membershipId;
  if (claim.purpose === "renewal") {
    const hasAny = await tx.memberships.exists({ memberId: claim.memberId });
    const created = await createMembership(
      tx,
      ctx,
      sellMembershipSchema.parse({ memberId: claim.memberId, planId: claim.planId, chargeAdmission: !hasAny, payNow: false }),
    );
    membershipId = created.membership.id;
  }
  if (!membershipId) throw badRequest("This UPI payment has no membership to pay.");
  const recorded = await insertPayment(tx, ctx, {
    memberId: claim.memberId,
    membershipId,
    amountPaise: claim.amountPaise,
    method: "upi",
    reference: claim.utr,
    notes: `Paid by UPI to ${claim.vpa} from the FITO app.`,
    paidOn: null,
  });
  await tx.upiClaims.updateOne({ _id: claim._id }, { $set: { status: "confirmed", paymentId: recorded.id, membershipId, decidedAt: now, decidedByStaffId: ctx.staffId } });
  await notifyMember(tx, ctx, claim.memberId, { type: "payment.online", title: `Payment received: ${amount}`, body: `Receipt ${recorded.receiptNumber}.`, link: "/me/profile" });
  await audit(tx, ctx, "upi_claim.confirm", "upi_claim", claim._id, { paymentId: recorded.id });
  return { status: "confirmed" as const, paymentId: recorded.id, receiptNumber: recorded.receiptNumber };
}
