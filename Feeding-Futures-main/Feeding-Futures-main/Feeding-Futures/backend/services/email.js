import nodemailer from "nodemailer";
import { UnrecoverableError } from "bullmq";

let transporter;

function getTransporter() {
  if (transporter) return transporter;
  const host = process.env.SMTP_HOST;
  const port = Number(process.env.SMTP_PORT || 587);
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;
  if (!host || !process.env.EMAIL_FROM || Boolean(user) !== Boolean(pass)) throw new UnrecoverableError("Email transport is not configured");
  transporter = nodemailer.createTransport({
    host,
    port,
    secure: process.env.SMTP_SECURE === "true",
    ...(user && pass ? { auth: { user, pass } } : {}),
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 20000,
  });
  return transporter;
}

const escapeHtml = (value = "") => String(value).replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
const brand = (title, body) => `<!doctype html><html><body style="margin:0;background:#f1f5f2;font-family:Arial,sans-serif;color:#17332a"><table role="presentation" width="100%"><tr><td align="center" style="padding:24px"><table role="presentation" style="max-width:560px;width:100%;background:#fff;border-radius:16px;padding:28px"><tr><td><p style="color:#06a36b;font-weight:700">FEEDING FUTURES</p><h1>${escapeHtml(title)}</h1>${body}<p style="color:#60766d;font-size:13px">Turning surplus food into support for our community.</p></td></tr></table></td></tr></table></body></html>`;

export function renderOtpEmail({ name, otp, purpose }) {
  const login = purpose === "login";
  const title = login ? "Your sign-in code" : "Verify your email";
  const safeName = escapeHtml(name || "there");
  const html = brand(title, `<p>Hello ${safeName},</p><p>Use this one-time code to ${login ? "sign in" : "verify your email"}:</p><p style="font-size:32px;letter-spacing:8px;font-weight:bold;color:#087f5b">${escapeHtml(otp)}</p><p>This code expires in five minutes and can only be used once.</p>`);
  return { subject: `${title} | Feeding Futures`, html, text: `Hello ${name || "there"}, your ${login ? "sign-in" : "email verification"} code is ${otp}. It expires in five minutes.` };
}

export function renderDonationEmail({ name, eventType, donation }) {
  const labels = { submitted: "Donation received", processing: "A delivery partner accepted your donation", collected: "Donation picked up" };
  const title = labels[eventType] || "Donation status update";
  const body = `<p>Hello ${escapeHtml(name || "there")},</p><p>${escapeHtml(title)}.</p><p>Donation: ${escapeHtml(donation?.foodname || "Food donation")}<br>Status: ${escapeHtml(donation?.status || "Updated")}<br>Reference: ${escapeHtml(donation?._id || "")}</p>`;
  return { subject: `${title} | Feeding Futures`, html: brand(title, body), text: `${title}. Donation ${donation?._id || ""} is ${donation?.status || "updated"}.` };
}

export function renderWelcomeEmail({ name }) {
  const title = "Email verified";
  const html = brand(title, `<p>Hello ${escapeHtml(name || "there")},</p><p>Your Feeding Futures account email is verified. You can now sign in and manage your food donations.</p>`);
  return { subject: `${title} | Feeding Futures`, html, text: `Hello ${name || "there"}, your Feeding Futures email is verified.` };
}

export async function sendEmail({ to, ...content }) {
  if (!to || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) throw new UnrecoverableError("Invalid email recipient");
  try {
    return await getTransporter().sendMail({
      from: { address: process.env.EMAIL_FROM, name: process.env.EMAIL_FROM_NAME || "Feeding Futures" },
      to,
      ...content,
    });
  } catch (error) {
    if (error instanceof UnrecoverableError) throw error;
    if (Number(error?.responseCode) >= 500) throw new UnrecoverableError("Email provider rejected the message");
    throw error;
  }
}

export async function verifyEmailTransport() {
  return getTransporter().verify();
}
