import express from "express";
import bcrypt from "bcryptjs";
import User from "../models/User.js";
import Feedback from "../models/feedback.js";
import FoodDonation from "../models/foodDonation.js";
import DeliveryPartner from "../models/delivery.js";
import { requireAuth, signToken } from "../middleware/auth.js";
import { loginSchema, validateBody } from "../middleware/validation.js";
import { findPage, getPagination, setPaginationHeaders } from "../utils/pagination.js";
import AdminProfile from "../models/AdminProfile.js";
import { receiveImage, validateImage } from "../middleware/imageUpload.js";
import { deleteImage, replaceImage } from "../services/cloudinary.js";

const router = express.Router();

router.get("/summary", requireAuth("admin"), async (_req, res) => {
  const [donations, pendingDonations, users, feedback, recent] = await Promise.all([
    FoodDonation.countDocuments(),
    FoodDonation.countDocuments({ status: "Pending" }),
    User.countDocuments(),
    Feedback.countDocuments(),
    FoodDonation.find({}, "name foodname meal category phoneno address district quantity status createdAt")
      .sort({ createdAt: -1 }).limit(5).lean(),
  ]);
  return res.json({ donations, pendingDonations, users, feedback, recentDonations: recent });
});

router.post("/login", validateBody(loginSchema), async (req, res) => {
  const configuredEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const passwordHash = process.env.ADMIN_PASSWORD_HASH;
  if (!configuredEmail || !passwordHash) {
    return res.status(503).json({ message: "Admin login is not configured on the server" });
  }
  const emailMatches = req.body.email.toLowerCase() === configuredEmail;
  const passwordMatches = await bcrypt.compare(req.body.password, passwordHash).catch(() => false);
  if (!emailMatches || !passwordMatches) {
    return res.status(401).json({ message: "Invalid email or password" });
  }
  return res.json({ message: "Login successful", token: signToken({ id: configuredEmail, email: configuredEmail, role: "admin" }) });
});

router.use(requireAuth("admin"));

router.get("/profile", async (_req, res) => {
  const profile = await AdminProfile.findById("configured-admin").select("imageUrl").lean();
  return res.json({ imageUrl: profile?.imageUrl || "" });
});
router.put("/profile/image", receiveImage, validateImage, async (req, res) => {
  const current = await AdminProfile.findById("configured-admin").select("imagePublicId").lean();
  const expectedImage = current?.imagePublicId || "";
  const { uploaded } = await replaceImage({ buffer: req.file.buffer, folder: "feeding-futures/admin", previousPublicId: current?.imagePublicId, update: (image) => AdminProfile.findOneAndUpdate({ _id: "configured-admin", $or: [{ imagePublicId: expectedImage }, { imagePublicId: { $exists: false } }] }, { $set: { imageUrl: image.url, imagePublicId: image.publicId } }, { upsert: true, new: true }).select("imageUrl").lean() });
  return res.json({ imageUrl: uploaded.url });
});
router.delete("/profile/image", async (_req, res) => {
  const profile = await AdminProfile.findByIdAndUpdate("configured-admin", { $set: { imageUrl: "", imagePublicId: "" } }, { new: false }).select("imagePublicId");
  await deleteImage(profile?.imagePublicId).catch(() => {});
  return res.json({ imageUrl: "" });
});

router.get("/users", async (req, res) => {
  const pagination = getPagination(req, { defaultLimit: 500 });
  const result = await findPage(User, {}, pagination, { createdAt: -1 }, "-password");
  setPaginationHeaders(res, pagination, result.total);
  return res.json(result.data);
});
router.get("/delivery-partners", async (req, res) => {
  const pagination = getPagination(req, { defaultLimit: 500 });
  const result = await findPage(DeliveryPartner, {}, pagination, { createdAt: -1 }, "-password");
  setPaginationHeaders(res, pagination, result.total);
  return res.json(result.data);
});
router.get("/feedback", async (req, res) => {
  const pagination = getPagination(req, { defaultLimit: 500 });
  const result = await findPage(Feedback, {}, pagination, { createdAt: -1 });
  setPaginationHeaders(res, pagination, result.total);
  return res.json(result.data);
});
router.get("/donations", async (req, res) => {
  const pagination = getPagination(req, { defaultLimit: 500 });
  const result = await findPage(FoodDonation, {}, pagination, { createdAt: -1 });
  setPaginationHeaders(res, pagination, result.total);
  return res.json(result.data);
});

export default router;
