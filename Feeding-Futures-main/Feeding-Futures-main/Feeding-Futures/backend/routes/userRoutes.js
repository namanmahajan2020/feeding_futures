import express from "express";
import bcrypt from "bcryptjs";
import User from "../models/User.js";
import OtpChallenge from "../models/OtpChallenge.js";
import { signToken } from "../middleware/auth.js";
import { issueOtp, verifyOtp } from "../services/otp.js";
import { loginSchema, otpRequestSchema, otpVerifySchema, signupSchema, validateBody } from "../middleware/validation.js";
import { notificationEmailQueue } from "../queues/emailQueues.js";

const router = express.Router();
const genericOtpMessage = "If the account can continue, an email will be sent when a code request is accepted. Check your inbox, including spam, or wait before requesting another code.";
const publicUser = (user) => ({ _id: user._id, name: user.name, email: user.email, gender: user.gender, location: user.location, emailVerified: true, createdAt: user.createdAt });

router.post("/signup", validateBody(signupSchema), async (req, res) => {
  const { name, email, password, gender, location } = req.body;
  try {
    let user = await User.findOne({ email });
    if (!user) {
      user = await User.create({ name, email, password, gender, location, emailVerified: false });
    } else if (user.emailVerified) {
      return res.status(202).json({ message: genericOtpMessage, requiresOtp: true, purpose: "email-verification" });
    }
    await issueOtp({ user, purpose: "email-verification", requestId: req.requestId });
    return res.status(202).json({ message: genericOtpMessage, requiresOtp: true, purpose: "email-verification" });
  } catch (error) {
    if (error?.code === 11000) return res.status(202).json({ message: genericOtpMessage, requiresOtp: true, purpose: "email-verification" });
    throw error;
  }
});

router.post("/login", validateBody(loginSchema), async (req, res) => {
  const { email, password } = req.body;
  const user = await User.findOne({ email });
  const passwordMatches = user
    ? await bcrypt.compare(password, user.password)
    : await bcrypt.compare(password, "$2a$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy").catch(() => false);
  if (!user || !passwordMatches) return res.status(202).json({ message: genericOtpMessage, requiresOtp: true, purpose: "login" });
  const purpose = user.emailVerified ? "login" : "email-verification";
  await issueOtp({ user, purpose, requestId: req.requestId });
  return res.status(202).json({ message: genericOtpMessage, requiresOtp: true, purpose });
});

router.post("/otp/resend", validateBody(otpRequestSchema), async (req, res) => {
  const user = await User.findOne({ email: req.body.email });
  const allowed = user && ((req.body.purpose === "email-verification" && !user.emailVerified) || (req.body.purpose === "login" && user.emailVerified));
  if (allowed) {
    const pendingChallenge = await OtpChallenge.exists({ userId: user._id, purpose: req.body.purpose, consumedAt: null, expiresAt: { $gt: new Date() }, attempts: { $lt: 5 } });
    if (pendingChallenge) await issueOtp({ user, purpose: req.body.purpose, requestId: req.requestId });
  }
  return res.status(202).json({ message: genericOtpMessage, cooldownSeconds: 60 });
});

router.post("/otp/verify", validateBody(otpVerifySchema), async (req, res) => {
  const user = await User.findOne({ email: req.body.email });
  if (!user) return res.status(400).json({ message: "The code is invalid or expired" });
  const purpose = req.body.purpose;
  if ((purpose === "email-verification" && user.emailVerified) || (purpose === "login" && !user.emailVerified)) {
    return res.status(400).json({ message: "The code is invalid or expired" });
  }
  const result = await verifyOtp({ userId: user._id, purpose, otp: req.body.otp });
  if (!result.ok) return res.status(400).json({ message: "The code is invalid or expired" });

  if (purpose === "email-verification") {
    await User.updateOne({ _id: user._id, emailVerified: false }, { $set: { emailVerified: true, emailVerifiedAt: new Date() } });
    await notificationEmailQueue.add("welcome-confirmation", {
      email: user.email,
      name: user.name,
      eventType: "verified",
      donation: { foodname: "Your account", status: "Email verified" },
    }, { jobId: `welcome-${user.id}`, priority: 10 });
  }
  const refreshed = await User.findById(user._id).lean();
  if (!refreshed?.emailVerified) return res.status(409).json({ message: "Email verification could not be completed. Please retry." });
  return res.json({ message: purpose === "email-verification" ? "Email verified" : "Login successful", token: signToken({ id: user._id, email: user.email, role: "user" }), user: publicUser(refreshed) });
});

export default router;
