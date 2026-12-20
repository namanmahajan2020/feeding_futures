import dotenv from "dotenv";
import mongoose from "mongoose";
import FoodDonation from "../models/foodDonation.js";

dotenv.config();

if (!process.env.MONGO_URI) throw new Error("MONGO_URI is not configured");

try {
  await mongoose.connect(process.env.MONGO_URI);
  await FoodDonation.createIndexes();
  console.log("Food donation indexes are ready");
} finally {
  await mongoose.disconnect();
}
