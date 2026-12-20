import dotenv from "dotenv";
import mongoose from "mongoose";
import FoodDonation from "../models/foodDonation.js";
import User from "../models/User.js";
import DeliveryPartner from "../models/delivery.js";
import Feedback from "../models/feedback.js";
import OtpChallenge from "../models/OtpChallenge.js";

dotenv.config();

if (!process.env.MONGO_URI) throw new Error("MONGO_URI is not configured");

try {
  await mongoose.connect(process.env.MONGO_URI);
  const [duplicateUserEmails, duplicateDeliveryEmails] = await Promise.all([
    User.aggregate([{ $group: { _id: "$email", count: { $sum: 1 } } }, { $match: { count: { $gt: 1 } } }, { $count: "duplicates" }]),
    DeliveryPartner.aggregate([{ $group: { _id: "$email", count: { $sum: 1 } } }, { $match: { count: { $gt: 1 } } }, { $count: "duplicates" }]),
  ]);
  if (duplicateUserEmails.length || duplicateDeliveryEmails.length) {
    throw new Error("Duplicate account emails exist; resolve them before creating unique indexes");
  }
  await Promise.all([
    User.createIndexes(),
    DeliveryPartner.createIndexes(),
    FoodDonation.createIndexes(),
    Feedback.createIndexes(),
    OtpChallenge.createIndexes(),
  ]);
  console.log("Application indexes are ready");
} finally {
  await mongoose.disconnect();
}
