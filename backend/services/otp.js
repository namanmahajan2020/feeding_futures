import OtpChallenge from "../models/OtpChallenge.js";
import { otpEmailQueue } from "../queues/emailQueues.js";
import { encryptOtp, generateOtp, hashOtp, matchesOtp } from "../utils/otpCrypto.js";

const log = (event, fields = {}) => console.log(JSON.stringify({ level: "info", event, ...fields }));

const OTP_TTL_MS = 5 * 60 * 1000;
const RESEND_COOLDOWN_MS = 60 * 1000;
const MAX_ATTEMPTS = 5;

function addWithTimeout(queue, name, data, options) {
  let timer;
  return Promise.race([
    queue.add(name, data, options),
    new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("Email queue did not confirm within 8 seconds")), 8000); }),
  ]).finally(() => clearTimeout(timer));
}

export async function issueOtp({ user, purpose, requestId }) {
  const latest = await OtpChallenge.findOne({ userId: user._id, purpose, consumedAt: null, createdAt: { $gt: new Date(Date.now() - RESEND_COOLDOWN_MS) } }).sort({ createdAt: -1 }).lean();
  if (latest) return { cooldown: true };

  const otp = generateOtp();
  const expiresAt = new Date(Date.now() + OTP_TTL_MS);
  await OtpChallenge.updateMany({ userId: user._id, purpose, consumedAt: null }, { $set: { consumedAt: new Date() } });
  let challenge;
  try {
    challenge = await OtpChallenge.create({ userId: user._id, email: user.email, purpose, otpHash: hashOtp(otp), expiresAt, attempts: 0 });
    log("otp_generated", { requestId, challengeId: String(challenge._id), purpose });
    await addWithTimeout(otpEmailQueue, "send-otp", { email: user.email, name: user.name, encryptedOtp: encryptOtp(otp), purpose, requestId }, { jobId: `otp-${challenge.id}`, priority: 1 });
    log("otp_job_queued", { requestId, challengeId: String(challenge._id), jobId: `otp-${challenge.id}`, purpose });
  } catch (error) {
    if (error?.code === 11000) return { cooldown: true };
    if (challenge) {
      await OtpChallenge.updateOne(
        { _id: challenge._id, consumedAt: null },
        { $set: { consumedAt: new Date() } }
      ).catch(() => undefined);
      console.error(JSON.stringify({ level: "error", event: "otp_queue_failed_challenge_invalidated", requestId, challengeId: String(challenge._id), purpose, errorName: error?.name || "Error" }));
    }
    throw error;
  }
  return { queued: true, expiresAt };
}

export async function verifyOtp({ userId, purpose, otp, requestId }) {
  const now = new Date();
  const challenge = await OtpChallenge.findOne({ userId, purpose, consumedAt: null, expiresAt: { $gt: now }, attempts: { $lt: MAX_ATTEMPTS } }).sort({ createdAt: -1 }).select("+otpHash");
  if (!challenge) {
    const latest = await OtpChallenge.findOne({ userId, purpose }).sort({ createdAt: -1 }).select("+otpHash");
    if (latest?.consumedAt) {
      console.warn(JSON.stringify({ level: "warn", event: "otp_verification_rejected", requestId, challengeId: String(latest._id), reason: "used", purpose }));
      return { ok: false, reason: "used" };
    }
    if (latest?.expiresAt && latest.expiresAt <= now) {
      console.warn(JSON.stringify({ level: "warn", event: "otp_verification_rejected", requestId, challengeId: String(latest._id), reason: "expired", purpose }));
      return { ok: false, reason: "expired" };
    }
    if (latest && latest.attempts >= MAX_ATTEMPTS) {
      console.warn(JSON.stringify({ level: "warn", event: "otp_verification_rejected", requestId, challengeId: String(latest._id), reason: "attempts-exhausted", purpose }));
      return { ok: false, reason: "attempts-exhausted" };
    }
    return { ok: false, reason: "invalid" };
  }
  if (!matchesOtp(otp, challenge.otpHash)) {
    await OtpChallenge.updateOne({ _id: challenge._id, consumedAt: null, attempts: { $lt: MAX_ATTEMPTS } }, { $inc: { attempts: 1 } });
    console.warn(JSON.stringify({ level: "warn", event: "otp_verification_rejected", requestId, challengeId: String(challenge._id), reason: "invalid", purpose }));
    return { ok: false, reason: "invalid" };
  }
  const consumed = await OtpChallenge.findOneAndUpdate({ _id: challenge._id, otpHash: challenge.otpHash, consumedAt: null, expiresAt: { $gt: now }, attempts: { $lt: MAX_ATTEMPTS } }, { $set: { consumedAt: now } }, { new: true });
  if (!consumed) return { ok: false, reason: "used" };
  console.log(JSON.stringify({ level: "info", event: "otp_verified_and_consumed", requestId, challengeId: String(challenge._id), purpose }));
  return { ok: true, challengeId: String(challenge._id) };
}
