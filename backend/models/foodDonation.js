// models/foodDonation.js

import mongoose from "mongoose";

const foodDonationSchema = new mongoose.Schema({
  foodname: { type: String, required: true },
  meal: { type: String, enum: ['veg', 'Non-veg'], required: true },
  category: { type: String, enum: ['raw-food', 'cooked-food', 'packed-food'], required: true },
  quantity: { type: String, required: true },
  phoneno: { type: String, required: true },
  district: { type: String, required: true },
  address: { type: String, required: true },
  name: { type: String, required: true },
  email: { type: String, required: true },
  status: { type: String, default: "Pending", enum: ["Pending", "Collected", "Processing"] }, // ✅ must be inside schema
  rating: { type: Number, default: 0 },
  imageUrl: { type: String, default: "" },
  imagePublicId: { type: String, default: "" },
  deliveryPartner: { type: String, default: "" },
  idempotencyKey: { type: String, select: false },
  statusHistory: [{
    _id: false,
    status: { type: String, enum: ["Pending", "Processing", "Collected"], required: true },
    actorRole: { type: String, enum: ["user", "delivery", "system"], required: true },
    actorEmail: { type: String, required: true },
    changedAt: { type: Date, default: Date.now, required: true },
  }],
  notificationEvents: [{
    _id: false,
    eventId: { type: String, required: true },
    eventType: { type: String, enum: ["submitted", "processing", "collected"], required: true },
    status: { type: String, enum: ["Pending", "Processing", "Collected"], required: true },
    recipient: { type: String, required: true },
    state: { type: String, enum: ["pending", "sent", "failed"], default: "pending", required: true },
    attempts: { type: Number, default: 0 },
    lastError: { type: String, default: "" },
    createdAt: { type: Date, default: Date.now },
    sentAt: { type: Date, default: null },
  }],
}, {
  timestamps: true
});

foodDonationSchema.index({ email: 1, createdAt: -1 });
foodDonationSchema.index({ status: 1, deliveryPartner: 1, createdAt: -1 });
foodDonationSchema.index({ deliveryPartner: 1, createdAt: -1 });
foodDonationSchema.index({ createdAt: -1 });
foodDonationSchema.index(
  { email: 1, idempotencyKey: 1 },
  { unique: true, partialFilterExpression: { idempotencyKey: { $type: "string" } } }
);


const FoodDonation = mongoose.model("FoodDonation", foodDonationSchema);

export default FoodDonation;
