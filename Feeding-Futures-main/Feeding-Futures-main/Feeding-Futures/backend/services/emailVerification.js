import User from "../models/User.js";
import { notificationEmailQueue } from "../queues/emailQueues.js";

const log = (level, event, fields) => {
  const write = level === "error" ? console.error : console.log;
  write(JSON.stringify({ level, event, ...fields }));
};

export async function completeEmailVerification({ userId, challengeId, requestId, userModel = User, queue = notificationEmailQueue }) {
  const verifiedAt = new Date();
  let user = await userModel.findOneAndUpdate(
    // `$ne: true` also matches legacy accounts created before emailVerified
    // was added to the schema (where MongoDB has no field value at all).
    { _id: userId, emailVerified: { $ne: true } },
    { $set: { emailVerified: true, emailVerifiedAt: verifiedAt } },
    { new: true, runValidators: true }
  ).lean();

  if (!user?.emailVerified) {
    // Another valid verification request may have committed the account between
    // the route's initial read and this conditional update. Treat that state as
    // verified, without enqueueing a second confirmation message.
    user = await userModel.findById(userId).lean();
    if (user?.emailVerified) {
      log("info", "otp_account_already_verified", { requestId, challengeId });
      return { ok: true, user };
    }
    log("warn", "otp_account_verification_not_applied", { requestId, challengeId });
    return { ok: false };
  }

  log("info", "otp_account_verified", { requestId, challengeId });
  try {
    await queue.add("welcome-confirmation", {
      email: user.email,
      name: user.name,
      eventType: "verified",
      donation: { foodname: "Your account", status: "Email verified" },
    }, { jobId: `welcome-${user.id}`, priority: 10 });
    log("info", "verification_confirmation_queued", { requestId, challengeId });
  } catch (error) {
    // Account verification is already committed. Notification failure must not turn
    // a successful verification into an API failure or consume the user's OTP twice.
    log("error", "verification_confirmation_enqueue_failed", {
      requestId,
      challengeId,
      errorName: error?.name || "Error",
    });
  }

  return { ok: true, user };
}
