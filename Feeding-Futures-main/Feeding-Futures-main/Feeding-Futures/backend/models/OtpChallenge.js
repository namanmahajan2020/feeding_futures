import mongoose from "mongoose";

const otpChallengeSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  email: { type: String, required: true, lowercase: true, trim: true },
  purpose: { type: String, enum: ["email-verification", "login"], required: true },
  otpHash: { type: String, required: true, select: false },
  expiresAt: { type: Date, required: true },
  attempts: { type: Number, default: 0, min: 0, max: 5 },
  consumedAt: { type: Date, default: null },
  createdAt: { type: Date, default: Date.now },
});

otpChallengeSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
otpChallengeSchema.index({ userId: 1, purpose: 1, createdAt: -1 });
otpChallengeSchema.index({ userId: 1, purpose: 1 }, { unique: true, partialFilterExpression: { consumedAt: null } });

export default mongoose.model("OtpChallenge", otpChallengeSchema);
