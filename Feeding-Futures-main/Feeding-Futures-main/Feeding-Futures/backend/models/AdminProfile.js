import mongoose from "mongoose";

const adminProfileSchema = new mongoose.Schema({
  _id: { type: String, default: "configured-admin" },
  imageUrl: { type: String, default: "" },
  imagePublicId: { type: String, default: "" },
}, { timestamps: true, versionKey: false });

export default mongoose.models.AdminProfile || mongoose.model("AdminProfile", adminProfileSchema);
