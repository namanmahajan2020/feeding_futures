import express from "express";
import bcrypt from "bcryptjs";
import User from "../models/User.js";
import Feedback from "../models/feedback.js";
import FoodDonation from "../models/foodDonation.js";
import DeliveryPartner from "../models/delivery.js";
import { signToken } from "../middleware/auth.js";
import { loginSchema, validateBody } from "../middleware/validation.js";

const router = express.Router();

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
router.get("/users", async (_req, res) => {
  const users = await User.find().select("-password").sort({ createdAt: -1 }).limit(500).lean();
  return res.json(users);
});
router.get("/delivery-partners", async (_req, res) => {
  const partners = await DeliveryPartner.find().select("-password").sort({ createdAt: -1 }).limit(500).lean();
  return res.json(partners);
});
router.get("/feedback", async (_req, res) => res.json(await Feedback.find().sort({ createdAt: -1 }).limit(500).lean()));
router.get("/donations", async (_req, res) => res.json(await FoodDonation.find().sort({ createdAt: -1 }).limit(500).lean()));

export default router;
