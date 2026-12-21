import express from "express";
import User from "../models/User.js";
import OtpChallenge from "../models/OtpChallenge.js";
import { requireAuth, signToken } from "../middleware/auth.js";
import { issueOtp, verifyOtp } from "../services/otp.js";
import { completeEmailVerification } from "../services/emailVerification.js";
import { beginUserLogin } from "../services/userLogin.js";
import { loginSchema, otpRequestSchema, otpVerifySchema, signupSchema, validateBody } from "../middleware/validation.js";
import { receiveImage, validateImage } from "../middleware/imageUpload.js";
import { deleteImage, replaceImage } from "../services/cloudinary.js";

const router = express.Router();
const genericOtpMessage = "If the account can continue, an email will be sent when a code request is accepted. Check your inbox, including spam, or wait before requesting another code.";
const duplicateEmailMessage = "An account with this email already exists. Please sign in or use another email address.";
const publicUser = (user) => ({ _id: user._id, name: user.name, email: user.email, gender: user.gender, location: user.location, emailVerified: true, createdAt: user.createdAt });

router.get("/me/profile", requireAuth("user"), async (req, res) => {
  const user = await User.findById(req.auth.sub).select("name email gender location imageUrl").lean();
  if (!user) return res.status(404).json({ message: "User not found" });
  return res.json({ user });
});

router.put("/me/image", requireAuth("user"), receiveImage, validateImage, async (req, res) => {
  const current = await User.findById(req.auth.sub).select("imagePublicId").lean();
  if (!current) return res.status(404).json({ message: "User not found" });
  const expectedImage = current.imagePublicId || "";
  const { uploaded } = await replaceImage({ buffer: req.file.buffer, folder: "feeding-futures/users", previousPublicId: current.imagePublicId, update: (image) => User.findOneAndUpdate({ _id: req.auth.sub, $or: [{ imagePublicId: expectedImage }, { imagePublicId: { $exists: false } }] }, { $set: { imageUrl: image.url, imagePublicId: image.publicId } }, { new: true }).select("imageUrl").lean() });
  return res.json({ imageUrl: uploaded.url });
});

router.delete("/me/image", requireAuth("user"), async (req, res) => {
  const user = await User.findByIdAndUpdate(req.auth.sub, { $set: { imageUrl: "", imagePublicId: "" } }, { new: false }).select("imagePublicId");
  if (!user) return res.status(404).json({ message: "User not found" });
  await deleteImage(user.imagePublicId).catch(() => {});
  return res.json({ imageUrl: "" });
});

router.post("/signup", validateBody(signupSchema), async (req, res) => {
  const { name, email, password, gender, location } = req.body;
  try {
    let user = await User.findOne({ email });
    if (!user) {
      user = await User.create({ name, email, password, gender, location, emailVerified: false });
    } else if (user.emailVerified) {
      return res.status(409).json({ message: duplicateEmailMessage });
    }
    await issueOtp({ user, purpose: "email-verification", requestId: req.requestId });
    return res.status(202).json({ message: genericOtpMessage, requiresOtp: true, purpose: "email-verification" });
  } catch (error) {
    if (error?.code === 11000) {
      const existing = await User.findOne({ email });
      if (existing && !existing.emailVerified) {
        await issueOtp({ user: existing, purpose: "email-verification", requestId: req.requestId });
        return res.status(202).json({ message: genericOtpMessage, requiresOtp: true, purpose: "email-verification" });
      }
      return res.status(409).json({ message: duplicateEmailMessage });
    }
    throw error;
  }
});

router.post("/login", validateBody(loginSchema), async (req, res) => {
  const result = await beginUserLogin({ ...req.body, requestId: req.requestId });
  return res.status(result.status).json(result.body);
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
  if (purpose === "email-verification" && user.emailVerified) {
    return res.status(400).json({ message: "This email is already verified. Please sign in." });
  }
  if (purpose === "login" && !user.emailVerified) {
    return res.status(400).json({ message: "Verify your email before signing in." });
  }
  const result = await verifyOtp({ userId: user._id, purpose, otp: req.body.otp, requestId: req.requestId });
  if (!result.ok) {
    const message = result.reason === "expired"
      ? "This code has expired. Request a new code."
      : result.reason === "used"
        ? "This code has already been used. Request a new code."
        : result.reason === "attempts-exhausted"
          ? "Too many incorrect attempts. Request a new code."
        : "The code is invalid. Check it and try again.";
    return res.status(400).json({ message });
  }

  if (purpose === "email-verification") {
    const completion = await completeEmailVerification({ userId: user._id, challengeId: result.challengeId, requestId: req.requestId });
    if (!completion.ok) return res.status(409).json({ message: "Email verification could not be completed. Please retry." });
    const verifiedUser = completion.user;
    return res.json({
      message: "Email verified",
      verified: true,
      token: signToken({ id: verifiedUser._id, email: verifiedUser.email, role: "user" }),
      user: publicUser(verifiedUser),
    });
  }
  const refreshed = await User.findById(user._id).lean();
  if (!refreshed?.emailVerified) return res.status(409).json({ message: "Your email is not verified. Please verify it before signing in." });
  return res.json({ message: purpose === "email-verification" ? "Email verified" : "Login successful", token: signToken({ id: user._id, email: user.email, role: "user" }), user: publicUser(refreshed) });
});

export default router;
