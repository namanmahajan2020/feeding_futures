
import { UnrecoverableError } from "bullmq";

const BREVO_API_URL = "https://api.brevo.com/v3/smtp/email";
const REQUEST_TIMEOUT_MS = 20000;

function getBrevoConfig() {
  const apiKey = process.env.BREVO_API_KEY;
  const senderEmail = process.env.EMAIL_FROM;
  const senderName = process.env.EMAIL_FROM_NAME || "Feeding Futures";

  if (!apiKey || !senderEmail) {
    throw new UnrecoverableError(
      "Brevo API key or sender email is not configured"
    );
  }

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(senderEmail)) {
    throw new UnrecoverableError("Invalid sender email configuration");
  }

  return { apiKey, senderEmail, senderName };
}

// Verify required configuration.
// This checks configuration only, not whether Brevo accepts the API key.
export async function verifyEmailTransport() {
  const config = getBrevoConfig();

  return {
    configured: true,
    provider: "Brevo API",
    sender: config.senderEmail
  };
}

const escapeHtml = (value = "") =>
  String(value).replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[char]);

const brand = (title, body) =>
  `<!doctype html><html><body style="margin:0;background:#f1f5f2;font-family:Arial,sans-serif;color:#17332a"><table role="presentation" width="100%"><tr><td align="center" style="padding:24px"><table role="presentation" style="max-width:560px;width:100%;background:#fff;border-radius:16px;padding:28px"><tr><td><p style="color:#06a36b;font-weight:700">FEEDING FUTURES</p><h1>${escapeHtml(title)}</h1>${body}<p style="color:#60766d;font-size:13px">Turning surplus food into support for our community.</p></td></tr></table></td></tr></table></body></html>`;

export function renderOtpEmail({ name, otp, purpose }) {
  const login = purpose === "login";
  const title = login ? "Your sign-in code" : "Verify your email";
  const safeName = escapeHtml(name || "there");

  const html = brand(
    title,
    `<p>Hello ${safeName},</p><p>Use this one-time code to ${login ? "sign in" : "verify your email"}:</p><p style="font-size:32px;letter-spacing:8px;font-weight:bold;color:#087f5b">${escapeHtml(otp)}</p><p>This code expires in five minutes and can only be used once.</p>`
  );

  return {
    subject: `${title} | Feeding Futures`,
    html,
    text: `Hello ${name || "there"}, your ${login ? "sign-in" : "email verification"} code is ${otp}. It expires in five minutes.`
  };
}

export function renderDonationEmail({ name, eventType, donation }) {
  const labels = {
    submitted: "Donation received",
    processing: "A delivery partner accepted your donation",
    collected: "Donation picked up"
  };

  const title = labels[eventType] || "Donation status update";

  const body =
    `<p>Hello ${escapeHtml(name || "there")},</p>` +
    `<p>${escapeHtml(title)}.</p>` +
    `<p>Donation: ${escapeHtml(donation?.foodname || "Food donation")}<br>` +
    `Status: ${escapeHtml(donation?.status || "Updated")}<br>` +
    `Reference: ${escapeHtml(donation?._id || "")}</p>`;

  return {
    subject: `${title} | Feeding Futures`,
    html: brand(title, body),
    text: `${title}. Donation ${donation?._id || ""} is ${donation?.status || "updated"}.`
  };
}

export function renderWelcomeEmail({ name }) {
  const title = "Email verified";

  const html = brand(
    title,
    `<p>Hello ${escapeHtml(name || "there")},</p><p>Your Feeding Futures account email is verified. You can now sign in and manage your food donations.</p>`
  );

  return {
    subject: `${title} | Feeding Futures`,
    html,
    text: `Hello ${name || "there"}, your Feeding Futures email is verified.`
  };
}

// Send email through Brevo HTTPS API.
export async function sendEmail({ to, subject, html, text }) {
  if (!to || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
    throw new UnrecoverableError("Invalid email recipient");
  }

  if (!subject || (!html && !text)) {
    throw new UnrecoverableError("Email subject and content are required");
  }

  const { apiKey, senderEmail, senderName } = getBrevoConfig();

  let response;

  try {
    response = await fetch(BREVO_API_URL, {
      method: "POST",
      headers: {
        "accept": "application/json",
        "api-key": apiKey,
        "content-type": "application/json"
      },
      body: JSON.stringify({
        sender: {
          name: senderName,
          email: senderEmail
        },
        to: [{ email: to }],
        subject,
        ...(html ? { htmlContent: html } : {}),
        ...(text ? { textContent: text } : {})
      }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
    });
  } catch (error) {
    // Network and timeout errors remain retryable by BullMQ.
    throw error;
  }

  const responseText = await response.text();

  let result = {};

  try {
    result = responseText ? JSON.parse(responseText) : {};
  } catch {
    result = {};
  }

  if (!response.ok) {
    const status = response.status;

    const errorMessage =
      result.message ||
      result.code ||
      `Brevo API request failed with HTTP ${status}`;

    // Permanent client errors should not be retried,
    // except rate limits and request timeouts.
    if (
      status >= 400 &&
      status < 500 &&
      status !== 408 &&
      status !== 429
    ) {
      throw new UnrecoverableError(
        `Brevo rejected the email: ${errorMessage}`
      );
    }

    // Rate limits and server errors remain retryable.
    const error = new Error(`Brevo API error: ${errorMessage}`);
    error.statusCode = status;
    throw error;
  }

  return {
    messageId: result.messageId || null,
    response: result
  };
}
