import "server-only";
import { env } from "../../env";
import { serviceUnavailable } from "../../errors";
import { logger } from "../../logger";

export type OtpChannel = "email" | "sms";
export type OtpPurpose = "signup" | "verify" | "reset";

const MINUTES = 10;

const SUBJECTS: Record<OtpPurpose, string> = {
  signup: "Your FITO sign-up code",
  verify: "Your FITO verification code",
  reset: "Your FITO password reset code",
};

const LINES: Record<OtpPurpose, string> = {
  signup: "Use this code to finish creating your FITO account.",
  verify: "Use this code to verify your contact details on FITO.",
  reset: "Use this code to reset your FITO password. If you didn't ask for this, you can ignore this email: your password hasn't changed.",
};

function emailHtml(code: string, purpose: OtpPurpose) {
  return `<!doctype html><html><body style="margin:0;background:#050505;font-family:Inter,Segoe UI,Arial,sans-serif;color:#f5f5f2">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:40px 16px">
<table role="presentation" width="100%" style="max-width:440px;background:#111;border:1px solid #232323;border-radius:16px">
<tr><td style="padding:32px">
<div style="font-weight:800;font-size:20px;letter-spacing:-0.02em;color:#b8f34a">FITO</div>
<p style="font-size:15px;line-height:1.6;color:#a1a1aa;margin:20px 0 8px">${LINES[purpose]}</p>
<div style="font-size:34px;font-weight:700;letter-spacing:0.32em;margin:16px 0;color:#f5f5f2">${code}</div>
<p style="font-size:13px;color:#8b8b94;margin:0">It expires in ${MINUTES} minutes. FITO will never ask you for this code.</p>
</td></tr></table></td></tr></table></body></html>`;
}

/** Whether a channel can actually deliver right now (or the codes go to the log). */
export function deliveryMode(channel: OtpChannel): "provider" | "log" | "fake" | "off" {
  const e = env();
  if (e.OTP_DELIVERY === "fake") return "fake";
  if (e.OTP_DELIVERY === "console") return e.NODE_ENV === "production" ? "off" : "log";
  const configured = channel === "email" ? Boolean(e.RESEND_API_KEY) : Boolean(e.MSG91_AUTH_KEY && e.MSG91_TEMPLATE_ID);
  if (configured) return "provider";
  return e.NODE_ENV === "production" ? "off" : "log";
}

async function sendEmail(to: string, code: string, purpose: OtpPurpose) {
  const e = env();
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${e.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: e.EMAIL_FROM,
      to: [to],
      subject: `${SUBJECTS[purpose]}: ${code}`,
      html: emailHtml(code, purpose),
      text: `${LINES[purpose]}\n\n${code}\n\nIt expires in ${MINUTES} minutes.`,
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) {
    logger.error("otp_email_failed", { status: res.status, body: (await res.text().catch(() => "")).slice(0, 300) });
    throw serviceUnavailable("We couldn't send the email just now. Try again in a minute.");
  }
}

async function sendSms(to: string, code: string) {
  const e = env();
  const url = new URL("https://control.msg91.com/api/v5/otp");
  url.searchParams.set("template_id", e.MSG91_TEMPLATE_ID!);
  url.searchParams.set("mobile", to.replace(/^\+/, ""));
  url.searchParams.set("otp", code);
  url.searchParams.set("otp_length", String(code.length));
  url.searchParams.set("otp_expiry", String(MINUTES));
  const res = await fetch(url, {
    method: "POST",
    headers: { authkey: e.MSG91_AUTH_KEY!, "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ OTP: code }),
    signal: AbortSignal.timeout(10_000),
  });
  // MSG91 can answer 200 with {"type":"error"}.
  const json = (await res.json().catch(() => null)) as { type?: string; message?: string } | null;
  if (!res.ok || json?.type === "error") {
    logger.error("otp_sms_failed", { status: res.status, message: json?.message?.slice(0, 200) });
    throw serviceUnavailable("We couldn't send the SMS just now. Try again in a minute.");
  }
}

/** Sends a one-time code, or prints it to the server log when no provider is set up (development). */
export async function deliverOtp(channel: OtpChannel, destination: string, code: string, purpose: OtpPurpose) {
  const mode = deliveryMode(channel);
  if (mode === "fake") return;
  if (mode === "off") {
    throw serviceUnavailable(
      channel === "email" ? "Email codes aren't set up on this server yet." : "SMS codes aren't set up on this server yet.",
    );
  }
  if (mode === "log") {
    // Development only: there is no provider, so the code goes to the terminal.
    console.info(`\n[FITO OTP] ${purpose} code for ${destination} (${channel}): ${code}\n`);
    return;
  }
  if (channel === "email") await sendEmail(destination, code, purpose);
  else await sendSms(destination, code);
}

export const OTP_MINUTES = MINUTES;
