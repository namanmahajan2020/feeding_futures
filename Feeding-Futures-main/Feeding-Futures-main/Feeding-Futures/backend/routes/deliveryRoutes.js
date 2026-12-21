import express from "express";
import bcrypt from "bcryptjs";
import DeliveryPartner from "../models/delivery.js";
import { signToken } from "../middleware/auth.js";
import { loginSchema, signupSchema, validateBody } from "../middleware/validation.js";
import { requireAuth } from "../middleware/auth.js";
import { receiveImage, validateImage } from "../middleware/imageUpload.js";
import { deleteImage, replaceImage } from "../services/cloudinary.js";

const router = express.Router();

router.get("/me/profile", requireAuth("delivery"), async (req, res) => {
  const partner = await DeliveryPartner.findById(req.auth.sub).select("name email gender location imageUrl").lean();
  if (!partner) return res.status(404).json({ message: "Delivery partner not found" });
  return res.json({ user: partner });
});

router.put("/me/image", requireAuth("delivery"), receiveImage, validateImage, async (req, res) => {
  const current = await DeliveryPartner.findById(req.auth.sub).select("imagePublicId").lean();
  if (!current) return res.status(404).json({ message: "Delivery partner not found" });
  const expectedImage = current.imagePublicId || "";
  const { uploaded } = await replaceImage({ buffer: req.file.buffer, folder: "feeding-futures/delivery-partners", previousPublicId: current.imagePublicId, update: (image) => DeliveryPartner.findOneAndUpdate({ _id: req.auth.sub, $or: [{ imagePublicId: expectedImage }, { imagePublicId: { $exists: false } }] }, { $set: { imageUrl: image.url, imagePublicId: image.publicId } }, { new: true }).select("imageUrl").lean() });
  return res.json({ imageUrl: uploaded.url });
});

router.delete("/me/image", requireAuth("delivery"), async (req, res) => {
  const partner = await DeliveryPartner.findByIdAndUpdate(req.auth.sub, { $set: { imageUrl: "", imagePublicId: "" } }, { new: false }).select("imagePublicId");
  if (!partner) return res.status(404).json({ message: "Delivery partner not found" });
  await deleteImage(partner.imagePublicId).catch(() => {});
  return res.json({ imageUrl: "" });
});

// ------------------------
// DELIVERY PARTNER SIGNUP
// ------------------------
router.post("/signup", validateBody(signupSchema), async (req, res) => {
  try {
    const { name, email, password, gender, location } = req.body;

    // Check if email already exists
    const existingPartner = await DeliveryPartner.findOne({ email });
    if (existingPartner) {
      return res.status(400).json({ message: "Email already registered" });
    }

    // Hash password
    const hashedPassword = await bcrypt.hash(password, 10);

    // Save new delivery partner
    const newPartner = new DeliveryPartner({
      name,
      email,
      password: hashedPassword,
      gender,
      location,
    });

    await newPartner.save();

    res.status(201).json({
      message: "Delivery partner registered successfully",
      token: signToken({ id: newPartner._id, email: newPartner.email, role: "delivery" }),
      user: {
        name: newPartner.name,
        email: newPartner.email,
        gender: newPartner.gender,
        location: newPartner.location,
      },
    });
  } catch (err) {
    if (err?.code === 11000) return res.status(409).json({ message: "Email already registered" });
    res.status(500).json({ message: "Error during signup" });
  }
});

// ------------------------
// DELIVERY PARTNER LOGIN
// ------------------------
router.post("/login", validateBody(loginSchema), async (req, res) => {
  try {
    const { email, password } = req.body;

    const partner = await DeliveryPartner.findOne({ email });
    if (!partner) {
      return res.status(401).json({ message: "Invalid email or password" });
    }

    const isPasswordValid = await bcrypt.compare(password, partner.password);
    if (!isPasswordValid) {
      return res.status(401).json({ message: "Invalid email or password" });
    }

    res.json({
      message: "Login successful",
      token: signToken({ id: partner._id, email: partner.email, role: "delivery" }),
      userId: String(partner._id),
      user: {
        name: partner.name,
        email: partner.email,
        gender: partner.gender,
        location: partner.location,
      },
    });
  } catch (err) {
    res.status(500).json({ message: "Error during login" });
  }
});

export default router;
