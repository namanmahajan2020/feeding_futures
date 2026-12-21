import express from "express";
import bcrypt from "bcryptjs";
import User from "../models/User.js";
import Feedback from "../models/feedback.js";
import FoodDonation from "../models/foodDonation.js";
import DeliveryPartner from "../models/delivery.js";
import { signToken } from "../middleware/auth.js";
import { loginSchema, validateBody } from "../middleware/validation.js";
import { findPage, getPagination, setPaginationHeaders } from "../utils/pagination.js";

const router = express.Router();

router.get("/summary", async (_req, res) => {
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

// These read-only dashboard endpoints are intentionally public for the university demo.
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
