import "server-only";
import { createHash } from "node:crypto";
import { hashToken, randomToken } from "../../auth/crypto";
import { createSession } from "../../auth/session";
import { withoutTransaction, withScope } from "../../db/scope";
import { env } from "../../env";
import { badRequest, serviceUnavailable } from "../../errors";
import { logger } from "../../logger";

/**
 * Sign in with Google (OpenID Connect, authorization code flow with PKCE).
 * No SDK: two HTTPS calls to Google. The ID token comes straight from
 * Google's token endpoint over TLS, authenticated with the client secret,
 * so its claims are checked (issuer, audience, expiry, nonce) without
 * fetching Google's signing keys, as Google's OIDC guide allows.
 */

const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
export const GOOGLE_STATE_COOKIE = "fito_google_state";
export const GOOGLE_SIGNUP_COOKIE = "fito_google_signup";

export type GoogleIntent = "login" | "signup" | "register";

export function googleEnabled() {
  const e = env();
  return Boolean(e.GOOGLE_CLIENT_ID && e.GOOGLE_CLIENT_SECRET);
}

export function googleRedirectUri() {
  return `${env().APP_URL}/api/v1/auth/google/callback`;
}

const b64url = (buf: Buffer) => buf.toString("base64url");

/** The Google consent URL plus the state to keep in a short-lived HttpOnly cookie. */
export function googleAuthStart(intent: GoogleIntent, next: string | null) {
  if (!googleEnabled()) throw serviceUnavailable("Google sign-in isn't set up on this server yet.");
  const state = randomToken(24);
  const nonce = randomToken(24);
  const verifier = randomToken(48);
  const challenge = b64url(createHash("sha256").update(verifier).digest());
  const url = new URL(AUTH_URL);
  url.search = new URLSearchParams({
    client_id: env().GOOGLE_CLIENT_ID!,
    redirect_uri: googleRedirectUri(),
    response_type: "code",
    scope: "openid email profile",
    state,
    nonce,
    code_challenge: challenge,
    code_challenge_method: "S256",
    prompt: "select_account",
  }).toString();
  const cookie = JSON.stringify({ state, nonce, verifier, intent, next });
  return { url: url.toString(), cookie };
}

export type GoogleClaims = { sub: string; email: string; emailVerified: boolean; name: string | null };

/** Validates the ID token's claims (exported for tests). */
export function readIdToken(idToken: string, expect: { clientId: string; nonce: string; now?: number }): GoogleClaims {
  const parts = idToken.split(".");
  if (parts.length !== 3) throw badRequest("Google sign-in failed. Try again.");
  let c: Record<string, unknown>;
  try {
    c = JSON.parse(Buffer.from(parts[1]!, "base64url").toString("utf8"));
  } catch {
    throw badRequest("Google sign-in failed. Try again.");
  }
  const now = Math.floor((expect.now ?? Date.now()) / 1000);
  const issOk = c.iss === "https://accounts.google.com" || c.iss === "accounts.google.com";
  const audOk = c.aud === expect.clientId || (Array.isArray(c.aud) && c.aud.includes(expect.clientId));
  if (!issOk || !audOk || typeof c.exp !== "number" || c.exp < now - 60 || c.nonce !== expect.nonce || typeof c.sub !== "string") {
    throw badRequest("Google sign-in failed. Try again.");
  }
  if (typeof c.email !== "string") throw badRequest("Your Google account didn't share an email address.");
  return {
    sub: c.sub,
    email: c.email.toLowerCase(),
    emailVerified: c.email_verified === true || c.email_verified === "true",
    name: typeof c.name === "string" ? c.name.slice(0, 120) : null,
  };
}

async function exchangeCode(code: string, verifier: string): Promise<string> {
  const e = env();
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: e.GOOGLE_CLIENT_ID!,
      client_secret: e.GOOGLE_CLIENT_SECRET!,
      redirect_uri: googleRedirectUri(),
      grant_type: "authorization_code",
      code_verifier: verifier,
    }),
    signal: AbortSignal.timeout(10_000),
  });
  const json = (await res.json().catch(() => null)) as { id_token?: string; error?: string } | null;
  if (!res.ok || !json?.id_token) {
    logger.warn("google_token_failed", { status: res.status, error: json?.error });
    throw badRequest("Google sign-in failed. Try again.");
  }
  return json.id_token;
}

export type GoogleOutcome =
  | { kind: "session"; token: string; expiresAt: Date; userId: string }
  /** No FITO account yet: a verified-email proof for the sign-up form. */
  | { kind: "signup"; proof: string };

/**
 * Finishes the Google round trip. An account already linked to this Google
 * account, or with the same (Google-verified) email, is signed in; the
 * Google account is linked to it and the email marked verified. Otherwise
 * the person continues to sign-up with their email already verified.
 */
export async function googleCallback(
  input: { code: string; state: string; cookie: string | undefined },
  meta: { ip: string; userAgent: string | null },
): Promise<GoogleOutcome & { intent: GoogleIntent; next: string | null }> {
  let saved: { state: string; nonce: string; verifier: string; intent: GoogleIntent; next: string | null };
  try {
    saved = JSON.parse(input.cookie ?? "");
  } catch {
    throw badRequest("Your Google sign-in took too long. Try again.");
  }
  if (!saved?.state || saved.state !== input.state) throw badRequest("Your Google sign-in took too long. Try again.");

  const idToken = await exchangeCode(input.code, saved.verifier);
  const claims = readIdToken(idToken, { clientId: env().GOOGLE_CLIENT_ID!, nonce: saved.nonce });
  if (!claims.emailVerified) throw badRequest("Verify your email with Google first, then try again.");

  const projection = { _id: 1, googleSub: 1, emailVerifiedAt: 1 };
  const user = await withoutTransaction({}, async (tx) => {
    return (
      (await tx.users.findOne({ googleSub: claims.sub }, { projection })) ??
      (await tx.users.findOne({ email: claims.email }, { projection }))
    );
  });

  if (user && user.googleSub !== claims.sub && !user.emailVerifiedAt) {
    // Someone could have registered this email before FITO checked emails.
    // Linking it to Google would hand them the owner's account, so the owner
    // proves the password first and verifies the email in Account.
    throw badRequest(
      "A FITO account already uses this email. Sign in with your password once, verify your email under Account, then Google sign-in will work.",
    );
  }

  if (user) {
    const now = new Date();
    await withScope({ userId: user._id }, (tx) =>
      tx.users.updateOne(
        { _id: user._id, $or: [{ googleSub: null }, { googleSub: { $exists: false } }, { googleSub: claims.sub }] },
        { $set: { googleSub: claims.sub, emailVerifiedAt: now, updatedAt: now } },
      ),
    );
    const session = await createSession(user._id, meta);
    logger.info("login_google", { userId: user._id });
    return { kind: "session", ...session, userId: user._id, intent: saved.intent, next: saved.next };
  }

  // New person: keep a verified-email proof the sign-up form uses.
  const proof = randomToken();
  const now = new Date();
  await withoutTransaction({}, (tx) =>
    tx.otpCodes.insertOne({
      _id: randomToken(18),
      purpose: "google",
      channel: "email",
      destination: claims.email,
      userId: null,
      codeHash: hashToken(randomToken()),
      attempts: 0,
      expiresAt: now,
      verifiedAt: now,
      proofHash: hashToken(proof),
      consumedAt: null,
      googleSub: claims.sub,
      fullName: claims.name,
      createdAt: now,
    }),
  );
  return { kind: "signup", proof, intent: saved.intent, next: saved.next };
}

/** The Google details waiting for sign-up (shown on the form, email locked). */
export async function pendingGoogleSignup(proof: string | undefined) {
  if (!proof || proof.length < 20) return null;
  const doc = await withoutTransaction({}, (tx) =>
    tx.otpCodes.findOne({
      proofHash: hashToken(proof),
      purpose: "google",
      consumedAt: null,
      verifiedAt: { $gt: new Date(Date.now() - 30 * 60_000) },
    }),
  );
  if (!doc) return null;
  return { email: doc.destination, fullName: doc.fullName ?? "", proof };
}
