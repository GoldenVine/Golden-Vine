// Sends the client their aftercare email after they complete a consent form,
// from the studio's own address (contact@goldenvinepiercing.co.uk, hosted by
// IONOS). Replaces the old EmailJS setup.
//
// Settings (Netlify → Project configuration → Environment variables):
//   STUDIO_EMAIL           the address emails come from and replies go to
//   STUDIO_EMAIL_PASSWORD  that mailbox's password
//   STUDIO_SMTP_HOST       optional, defaults to smtp.ionos.co.uk
import nodemailer from "nodemailer";
import { AFTERCARE_EMAILS, REVIEW_BOX_HTML, REVIEW_URL } from "../lib/aftercare";
import { rewardsEmailBlock } from "../lib/loyalty";
import { findMember } from "../lib/loyalty-store";

interface HandlerEvent {
  httpMethod: string;
  headers: Record<string, string | undefined>;
  body: string | null;
  isBase64Encoded?: boolean;
}

interface HandlerResponse {
  statusCode: number;
  headers?: Record<string, string>;
  body: string;
}

const ALLOWED_HOSTS = [
  /^(www\.)?goldenvinepiercing\.co\.uk$/,
  /^([a-z0-9-]+--)?goldenvine\.netlify\.app$/,
  /^localhost(:\d+)?$/,
];

const EMAIL_PATTERN = /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[^\s@<>()[\]\\,;:"]+$/;

function json(statusCode: number, body: Record<string, unknown>): HandlerResponse {
  return { statusCode, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
}

function hostAllowed(headers: HandlerEvent["headers"]) {
  const source = headers.origin || headers.referer || "";
  try {
    return ALLOWED_HOSTS.some((pattern) => pattern.test(new URL(source).host));
  } catch {
    return false;
  }
}

// Put the rewards card just under the "Loved your visit?" review box, so the
// review button stays first. Falls back to the top if the box isn't found.
function afterReviewBox(html: string, inner: string) {
  const start = html.indexOf("Loved your visit?");
  const end = start === -1 ? -1 : html.indexOf("</div>", html.indexOf("</a>", start));
  if (end === -1) return inner + html;
  const cut = end + "</div>".length;
  return html.slice(0, cut) + inner + html.slice(cut);
}

function afterReviewText(text: string, inner: string) {
  const cut = text.indexOf("\n\n");
  return cut === -1 ? `${inner}\n${text}` : `${text.slice(0, cut)}\n\n${inner}${text.slice(cut + 2)}`;
}

export const handler = async (event: HandlerEvent): Promise<HandlerResponse> => {
  if (event.httpMethod !== "POST") return json(405, { error: "Method not allowed" });
  if (!hostAllowed(event.headers)) return json(403, { error: "Not allowed" });

  // Trim stray spaces or line breaks picked up when pasting into Netlify.
  const from = process.env.STUDIO_EMAIL?.trim();
  const pass = process.env.STUDIO_EMAIL_PASSWORD?.replace(/^\s+|\s+$/g, "");
  const host = process.env.STUDIO_SMTP_HOST?.trim() || "smtp.ionos.co.uk";
  if (!from || !pass) return json(503, { error: "Aftercare email is not set up yet" });

  let payload: { formType?: string; email?: string; name?: string; botField?: string; rewards?: boolean };
  try {
    const raw = event.isBase64Encoded ? Buffer.from(event.body || "", "base64").toString("utf8") : event.body || "";
    payload = JSON.parse(raw);
  } catch {
    return json(400, { error: "Invalid request" });
  }

  // Spam trap: real visitors never fill this hidden field.
  if (payload.botField) return json(200, { ok: true });

  const to = (payload.email || "").trim();
  if (!EMAIL_PATTERN.test(to) || to.length > 254) return json(400, { error: "Invalid email address" });

  const name = (payload.name || "").replace(/[\r\n<>"]/g, "").trim().slice(0, 120);

  // Golden Vine Rewards members get their points in the email. The balance is
  // read from the rewards records here, never taken from the request.
  const member = payload.rewards || payload.formType === "purchase" ? await findMember(event, to) : null;
  const block = member ? rewardsEmailBlock(member) : null;
  const wrap = (inner: string) =>
    `<div style="font-family: Georgia, 'Times New Roman', serif; color: #2f3b26; max-width: 600px; margin: 0 auto; line-height: 1.5;">${inner}</div>`;

  let email: { subject: string; html: string; text: string };
  if (payload.formType === "purchase") {
    if (!block) return json(404, { error: "Not a rewards member" });
    const first = name.split(" ")[0];
    email = {
      subject: "Your Golden Vine Rewards points",
      html: wrap(`${REVIEW_BOX_HTML}<p>Thank you for shopping with us${first ? `, ${first}` : ""}. Here's where your Golden Vine Rewards points stand.</p>${block.html}<p>If you have any questions about your points, just reply to this email or pop into the studio.</p><p>Best regards,</p><p>The Golden Vine Team</p>`),
      text: `Loved your visit? We'd be so grateful if you could take a minute to leave us a review. It really helps a small studio like ours.\nLeave us a Google review: ${REVIEW_URL}\n\nThank you for shopping with us${first ? `, ${first}` : ""}. Here's where your Golden Vine Rewards points stand.\n\n${block.text}\nIf you have any questions about your points, just reply to this email or pop into the studio.\n\nBest regards,\nThe Golden Vine Team\n`,
    };
  } else {
    const base = AFTERCARE_EMAILS[payload.formType || "piercing"] || AFTERCARE_EMAILS.piercing;
    email = block
      ? { subject: base.subject, html: afterReviewBox(base.html, block.html), text: afterReviewText(base.text, block.text) }
      : base;
  }

  const transporter = nodemailer.createTransport({ host, port: 465, secure: true, auth: { user: from, pass } });

  try {
    await transporter.sendMail({
      from: `Golden Vine <${from}>`,
      replyTo: from,
      to: name ? { name, address: to } : to,
      subject: email.subject,
      html: email.html,
      text: email.text,
    });
  } catch (error) {
    console.error("Aftercare email failed", error);
    // Report only the error type (e.g. EAUTH = wrong password), never details.
    const err = error as { code?: string; response?: string };
    // The mail server's reply (e.g. "535 Authentication credentials invalid")
    // never contains the password, so it is safe to return for diagnosis.
    return json(502, {
      error: "The aftercare email could not be sent",
      code: err.code || "UNKNOWN",
      server: (err.response || "").slice(0, 200),
      sender: from,
    });
  }

  return json(200, { ok: true });
};
