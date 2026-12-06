import "server-only";
import { env } from "../env";
import { logger } from "../logger";

/** Whether the server can send email (Resend key set). */
export function emailEnabled(): boolean {
  return Boolean(env().RESEND_API_KEY);
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** FITO's dark email layout: a heading, paragraphs and an optional button. */
export function emailLayout(opts: { heading: string; paragraphs: string[]; button?: { label: string; url: string }; footer?: string }) {
  const p = opts.paragraphs.map((t) => `<p style="font-size:15px;line-height:1.6;color:#c4c4cc;margin:0 0 12px">${esc(t)}</p>`).join("");
  const btn = opts.button
    ? `<a href="${esc(opts.button.url)}" style="display:inline-block;margin-top:8px;background:#b8f34a;color:#0a0a0a;font-weight:700;font-size:15px;text-decoration:none;padding:12px 22px;border-radius:999px">${esc(opts.button.label)}</a>`
    : "";
  return `<!doctype html><html><body style="margin:0;background:#050505;font-family:Inter,Segoe UI,Arial,sans-serif;color:#f5f5f2">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:40px 16px">
<table role="presentation" width="100%" style="max-width:480px;background:#111;border:1px solid #232323;border-radius:16px">
<tr><td style="padding:32px">
<div style="font-weight:800;font-size:20px;letter-spacing:-0.02em;color:#b8f34a">FITO</div>
<h1 style="font-size:22px;line-height:1.25;margin:20px 0 12px;color:#f5f5f2">${esc(opts.heading)}</h1>
${p}${btn}
<p style="font-size:12px;color:#7a7a84;margin:24px 0 0">${esc(opts.footer ?? "You can turn these emails off in FITO under Account → Notifications.")}</p>
</td></tr></table></td></tr></table></body></html>`;
}

/** Sends one email through Resend. Returns false (and logs) instead of throwing, for background jobs. */
export async function sendEmail(msg: { to: string; subject: string; html: string; text: string }): Promise<boolean> {
  const e = env();
  if (!e.RESEND_API_KEY) return false;
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${e.RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: e.EMAIL_FROM, to: [msg.to], subject: msg.subject, html: msg.html, text: msg.text }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) {
      logger.error("email_failed", { status: res.status, body: (await res.text().catch(() => "")).slice(0, 300) });
      return false;
    }
    return true;
  } catch (err) {
    logger.error("email_failed", { error: String(err) });
    return false;
  }
}
