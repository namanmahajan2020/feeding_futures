import "dotenv/config";
import { Worker } from "bullmq";
import mongoose from "mongoose";
import { randomUUID } from "node:crypto";
import { createBullRedisConnection } from "../config/redis.js";
import { closeQueues, QUEUE_NAMES } from "../queues/emailQueues.js";
import { renderDonationEmail, renderOtpEmail, renderWelcomeEmail, sendEmail, verifyEmailTransport } from "../services/email.js";
import { enqueueDonationNotification } from "../services/notifications.js";
import FoodDonation from "../models/foodDonation.js";
import { decryptOtp } from "../utils/otpCrypto.js";

if (!process.env.MONGO_URI) throw new Error("MONGO_URI is required for the email worker");
await mongoose.connect(process.env.MONGO_URI);

const otpConnection = createBullRedisConnection();
const notificationConnection = createBullRedisConnection();
const otpWorker = new Worker(QUEUE_NAMES.otp, async (job) => {
  const message = renderOtpEmail({ ...job.data, otp: decryptOtp(job.data.encryptedOtp) });
  return sendEmail({ to: job.data.email, ...message });
}, { connection: otpConnection, concurrency: Number(process.env.OTP_WORKER_CONCURRENCY || 4) });

const notificationWorker = new Worker(QUEUE_NAMES.notifications, async (job) => {
  const message = job.name === "welcome-confirmation" ? renderWelcomeEmail(job.data) : renderDonationEmail(job.data);
  const result = await sendEmail({ to: job.data.email, ...message });
  if (job.data.donationId && job.data.eventId) {
    await FoodDonation.updateOne(
      { _id: job.data.donationId, notificationEvents: { $elemMatch: { eventId: job.data.eventId, state: "pending" } } },
      { $set: { "notificationEvents.$.state": "sent", "notificationEvents.$.sentAt": new Date() }, $inc: { "notificationEvents.$.attempts": 1 } }
    );
  }
  return result;
}, { connection: notificationConnection, concurrency: Number(process.env.NOTIFICATION_WORKER_CONCURRENCY || 2) });

const workerId = randomUUID();
let smtpReady = false;
await verifyEmailTransport().then(() => {
  smtpReady = true;
  console.log(JSON.stringify({ level: "info", event: "smtp_transport_verified" }));
}).catch((error) => {
  console.error(JSON.stringify({ level: "error", event: "smtp_transport_unavailable", errorName: error?.name || "Error" }));
});
const heartbeat = async () => {
  await otpConnection.set("feeding-futures:worker:email:heartbeat", JSON.stringify({ workerId, at: new Date().toISOString(), smtpReady }), "EX", 90);
};
await heartbeat().catch(() => undefined);
const heartbeatTimer = setInterval(() => heartbeat().catch((error) => {
  console.error(JSON.stringify({ level: "error", event: "email_worker_heartbeat_failed", errorName: error?.name || "Error" }));
}), 30000);

for (const [name, worker] of [["otp", otpWorker], ["notifications", notificationWorker]]) {
  worker.on("completed", (job) => console.log(JSON.stringify({ level: "info", event: "email_job_completed", queue: name, jobId: job.id })));
  worker.on("failed", (job, error) => console.error(JSON.stringify({ level: "error", event: "email_job_failed", queue: name, jobId: job?.id, errorName: error?.name || "Error" })));
  worker.on("error", (error) => console.error(JSON.stringify({ level: "error", event: "email_worker_error", queue: name, errorName: error?.name || "Error" })));
}

notificationWorker.on("failed", async (job) => {
  if (!job?.data?.donationId || !job?.data?.eventId || job.attemptsMade < Number(job.opts.attempts || 1)) return;
  await FoodDonation.updateOne(
    { _id: job.data.donationId, notificationEvents: { $elemMatch: { eventId: job.data.eventId, state: "pending" } } },
    { $set: { "notificationEvents.$.state": "failed", "notificationEvents.$.lastError": "Email delivery failed" }, $inc: { "notificationEvents.$.attempts": job.attemptsMade } }
  ).catch(() => undefined);
});

async function recoverPendingNotifications() {
  const donations = await FoodDonation.find({ "notificationEvents.state": "pending" }).sort({ updatedAt: 1 }).limit(100).lean();
  for (const donation of donations) {
    for (const event of donation.notificationEvents.filter((item) => item.state === "pending")) {
      await enqueueDonationNotification(donation, event);
    }
  }
}

await recoverPendingNotifications();
const recoveryTimer = setInterval(() => recoverPendingNotifications().catch((error) => {
  console.error(JSON.stringify({ level: "error", event: "notification_recovery_failed", errorName: error?.name || "Error" }));
}), 30000);

async function shutdown(signal) {
  console.log(JSON.stringify({ level: "info", event: "email_worker_shutdown", signal }));
  clearInterval(recoveryTimer);
  clearInterval(heartbeatTimer);
  await Promise.allSettled([otpWorker.close(), notificationWorker.close(), otpConnection.quit(), notificationConnection.quit(), closeQueues(), mongoose.disconnect()]);
  process.exit(0);
}
process.once("SIGINT", () => shutdown("SIGINT"));
process.once("SIGTERM", () => shutdown("SIGTERM"));
