import express from "express";
import mongoose from "mongoose";
import FoodDonation from "../models/foodDonation.js";
import User from "../models/User.js";
import { requireAuth } from "../middleware/auth.js";
import { donationSchema, donationStatusSchema, ratingSchema, validateBody } from "../middleware/validation.js";
import { findPage, getPagination, setPaginationHeaders } from "../utils/pagination.js";
import { randomUUID } from "node:crypto";
import { enqueueDonationNotification } from "../services/notifications.js";
import { receiveImage, validateImage } from "../middleware/imageUpload.js";
import { deleteImage, replaceImage } from "../services/cloudinary.js";

const router = express.Router();
router.use(requireAuth("user", "delivery", "admin"));

router.post("/", requireAuth("user"), validateBody(donationSchema), async (req, res) => {
  const donor = await User.findById(req.auth.sub).select("name email").lean();
  if (!donor) return res.status(401).json({ message: "Account is no longer available. Sign in again." });
  const idempotencyKey = req.get("Idempotency-Key")?.trim();
  if (idempotencyKey && (idempotencyKey.length > 128 || !/^[\w-]+$/.test(idempotencyKey))) {
    return res.status(400).json({ message: "Invalid idempotency key" });
  }
  if (idempotencyKey) {
    const previous = await FoodDonation.findOne({ email: donor.email, idempotencyKey });
    if (previous) return res.status(200).json({ message: "Donation was already submitted", donation: previous });
  }

  try {
    const notificationEvent = { eventId: randomUUID(), eventType: "submitted", status: "Pending", recipient: donor.email, state: "pending" };
    const donation = await FoodDonation.create({
      ...req.body,
      name: donor.name,
      email: donor.email,
      status: "Pending",
      ...(idempotencyKey ? { idempotencyKey } : {}),
      statusHistory: [{ status: "Pending", actorRole: "user", actorEmail: donor.email }],
      notificationEvents: [notificationEvent],
    });
    await enqueueDonationNotification(donation, notificationEvent);
    return res.status(201).json({ message: "Donation submitted successfully", donation });
  } catch (error) {
    if (error?.code === 11000 && idempotencyKey) {
      const previous = await FoodDonation.findOne({ email: donor.email, idempotencyKey });
      if (previous) return res.status(200).json({ message: "Donation was already submitted", donation: previous });
    }
    throw error;
  }
});

router.get("/mine", requireAuth("user"), async (req, res) => {
  const pagination = getPagination(req, { defaultLimit: 100, maxLimit: 200 });
  const result = await findPage(FoodDonation, { email: req.auth.email }, pagination, { createdAt: -1 });
  setPaginationHeaders(res, pagination, result.total);
  return res.json(result.data);
});

router.put("/:id/image", requireAuth("user"), receiveImage, validateImage, async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: "Invalid donation id" });
  const current = await FoodDonation.findOne({ _id: req.params.id, email: req.auth.email }).select("imagePublicId").lean();
  if (!current) return res.status(404).json({ message: "Donation not found" });
  const expectedImage = current.imagePublicId || "";
  const { uploaded } = await replaceImage({ buffer: req.file.buffer, folder: "feeding-futures/donations", previousPublicId: current.imagePublicId, update: (image) => FoodDonation.findOneAndUpdate({ _id: req.params.id, email: req.auth.email, $or: [{ imagePublicId: expectedImage }, { imagePublicId: { $exists: false } }] }, { $set: { imageUrl: image.url, imagePublicId: image.publicId } }, { new: true }).select("imageUrl").lean() });
  return res.json({ imageUrl: uploaded.url });
});

router.delete("/:id/image", requireAuth("user", "admin"), async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: "Invalid donation id" });
  const filter = req.auth.role === "admin" ? { _id: req.params.id } : { _id: req.params.id, email: req.auth.email };
  const donation = await FoodDonation.findOneAndUpdate(filter, { $set: { imageUrl: "", imagePublicId: "" } }, { new: false }).select("imagePublicId");
  if (!donation) return res.status(404).json({ message: "Donation not found" });
  await deleteImage(donation.imagePublicId).catch(() => {});
  return res.json({ imageUrl: "" });
});

router.post("/get", requireAuth("user"), async (req, res) => {
  const pagination = getPagination(req, { defaultLimit: 100, maxLimit: 200 });
  const result = await findPage(FoodDonation, { email: req.auth.email }, pagination, { createdAt: -1 });
  setPaginationHeaders(res, pagination, result.total);
  return res.json(result.data);
});

router.get("/", async (req, res) => {
  const filter = req.auth.role === "delivery"
    ? { $or: [{ status: "Pending", deliveryPartner: "" }, { deliveryPartner: req.auth.email }] }
    : req.auth.role === "user" ? { email: req.auth.email } : {};
  const pagination = getPagination(req, { defaultLimit: 200, maxLimit: 500 });
  const result = await findPage(FoodDonation, filter, pagination, { createdAt: -1 });
  setPaginationHeaders(res, pagination, result.total);
  return res.json(result.data);
});

router.put("/:id/status", requireAuth("delivery"), validateBody(donationStatusSchema), async (req, res) => {
  const { status } = req.body;
  if (!["Processing", "Collected"].includes(status)) return res.status(400).json({ message: "Invalid status" });
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: "Invalid donation id" });
  const current = await FoodDonation.findOne({ _id: req.params.id, $or: [{ deliveryPartner: req.auth.email }, { status: "Pending", deliveryPartner: "" }] });
  if (!current) return res.status(404).json({ message: "Donation not found or already assigned" });
  if (current.status === status && current.deliveryPartner === req.auth.email) {
    return res.json(current);
  }
  const validTransition = (current.status === "Pending" && status === "Processing") || (current.status === "Processing" && status === "Collected" && current.deliveryPartner === req.auth.email);
  if (!validTransition) return res.status(409).json({ message: "Invalid donation status transition" });
  const filter = { _id: current._id, status: current.status, deliveryPartner: current.deliveryPartner };
  const notificationEvent = { eventId: randomUUID(), eventType: status.toLowerCase(), status, recipient: current.email, state: "pending" };
  const updated = await FoodDonation.findOneAndUpdate(
    filter,
    {
      $set: { status, deliveryPartner: req.auth.email },
      $push: {
        statusHistory: { status, actorRole: "delivery", actorEmail: req.auth.email, changedAt: new Date() },
        notificationEvents: notificationEvent,
      },
    },
    { new: true, runValidators: true }
  );
  if (!updated) return res.status(409).json({ message: "Donation was updated by another request. Refresh and try again." });
  await enqueueDonationNotification(updated, notificationEvent);
  return res.json(updated);
});

router.put("/rate/:id", requireAuth("delivery"), validateBody(ratingSchema), async (req, res) => {
  const rating = Number(req.body.rating);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) return res.status(400).json({ message: "Rating must be an integer from 1 to 5" });
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: "Invalid donation id" });
  const donation = await FoodDonation.findOneAndUpdate({ _id: req.params.id, deliveryPartner: req.auth.email, status: "Collected" }, { rating }, { new: true, runValidators: true });
  if (!donation) return res.status(404).json({ message: "Completed donation not found" });
  return res.json({ message: "Rating updated successfully", donation });
});

export default router;
