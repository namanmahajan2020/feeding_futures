
import "dotenv/config";
import { Worker } from "bullmq";
import mongoose from "mongoose";
import { randomUUID } from "node:crypto";

import { createBullRedisConnection } from "../config/redis.js";
import {
  closeQueues,
  QUEUE_NAMES,
  WORKER_HEARTBEAT_KEY
} from "../queues/emailQueues.js";
import {
  WORKER_HEARTBEAT_INTERVAL_MS,
  WORKER_HEARTBEAT_TTL_SECONDS
} from "../utils/workerReadiness.js";
import {
  renderDonationEmail,
  renderOtpEmail,
  renderWelcomeEmail,
  sendEmail,
  verifyEmailTransport
} from "../services/email.js";
import { enqueueDonationNotification } from "../services/notifications.js";
import FoodDonation from "../models/foodDonation.js";
import { decryptOtp } from "../utils/otpCrypto.js";

// Validate required configuration.
if (!process.env.MONGO_URI) {
  throw new Error("MONGO_URI is required for the email worker");
}

// Connect to MongoDB.
await mongoose.connect(process.env.MONGO_URI);

const otpConnection = createBullRedisConnection();
const notificationConnection = createBullRedisConnection();

// OTP email worker.
const otpWorker = new Worker(
  QUEUE_NAMES.otp,
  async (job) => {
    console.log(JSON.stringify({
      level: "info",
      event: "email_job_received",
      queue: "otp",
      jobId: job.id,
      requestId: job.data.requestId
    }));

    const message = renderOtpEmail({
      ...job.data,
      otp: decryptOtp(job.data.encryptedOtp)
    });

    console.log(JSON.stringify({
      level: "info",
      event: "email_sending_started",
      queue: "otp",
      jobId: job.id,
      requestId: job.data.requestId
    }));

    try {
      const result = await sendEmail({
        to: job.data.email,
        ...message
      });

      console.log(JSON.stringify({
        level: "info",
        event: "email_sending_succeeded",
        queue: "otp",
        jobId: job.id,
        requestId: job.data.requestId,
        messageId: result.messageId
      }));

      return result;
    } catch (error) {
      console.error(JSON.stringify({
        level: "error",
        event: "email_sending_failed",
        queue: "otp",
        jobId: job.id,
        requestId: job.data.requestId,
        errorName: error?.name || "Error"
      }));

      throw error;
    }
  },
  {
    connection: otpConnection,
    concurrency: Number(process.env.OTP_WORKER_CONCURRENCY || 4)
  }
);

// Notification email worker.
const notificationWorker = new Worker(
  QUEUE_NAMES.notifications,
  async (job) => {
    console.log(JSON.stringify({
      level: "info",
      event: "email_job_received",
      queue: "notifications",
      jobId: job.id
    }));

    const message =
      job.name === "welcome-confirmation"
        ? renderWelcomeEmail(job.data)
        : renderDonationEmail(job.data);

    console.log(JSON.stringify({
      level: "info",
      event: "email_sending_started",
      queue: "notifications",
      jobId: job.id
    }));

    let result;

    try {
      result = await sendEmail({
        to: job.data.email,
        ...message
      });

      console.log(JSON.stringify({
        level: "info",
        event: "email_sending_succeeded",
        queue: "notifications",
        jobId: job.id,
        messageId: result.messageId
      }));
    } catch (error) {
      console.error(JSON.stringify({
        level: "error",
        event: "email_sending_failed",
        queue: "notifications",
        jobId: job.id,
        errorName: error?.name || "Error"
      }));

      throw error;
    }

    if (job.data.donationId && job.data.eventId) {
      await FoodDonation.updateOne(
        {
          _id: job.data.donationId,
          notificationEvents: {
            $elemMatch: {
              eventId: job.data.eventId,
              state: "pending"
            }
          }
        },
        {
          $set: {
            "notificationEvents.$.state": "sent",
            "notificationEvents.$.sentAt": new Date()
          },
          $inc: {
            "notificationEvents.$.attempts": 1
          }
        }
      );
    }

    return result;
  },
  {
    connection: notificationConnection,
    concurrency: Number(
      process.env.NOTIFICATION_WORKER_CONCURRENCY || 2
    )
  }
);

// Worker identity and SMTP readiness.
const workerId = randomUUID();
let smtpReady = false;

// Wait for Redis and workers.
await Promise.all([
  otpWorker.waitUntilReady(),
  notificationWorker.waitUntilReady()
]);

await Promise.all([
  otpConnection.ping(),
  notificationConnection.ping()
]);

// Verify SMTP and log diagnostic details if it fails.
await verifyEmailTransport()
  .then(() => {
    smtpReady = true;

    console.log(JSON.stringify({
      level: "info",
      event: "smtp_transport_verified"
    }));
  })
  .catch((error) => {
    console.error(JSON.stringify({
      level: "error",
      event: "smtp_transport_unavailable",
      errorName: error?.name || "Error",
      errorCode: error?.code || null,
      responseCode: error?.responseCode || null,
      command: error?.command || null,
      message: error?.message || "Unknown SMTP error"
    }));
  });

// Worker heartbeat.
const heartbeat = async () => {
  await otpConnection.set(
    WORKER_HEARTBEAT_KEY,
    JSON.stringify({
      workerId,
      at: new Date().toISOString(),
      redisReady:
        otpConnection.status === "ready" &&
        notificationConnection.status === "ready",
      queuesReady:
        otpWorker.isRunning() &&
        notificationWorker.isRunning(),
      queueNames: QUEUE_NAMES,
      smtpReady
    }),
    "EX",
    WORKER_HEARTBEAT_TTL_SECONDS
  );
};

await heartbeat().catch(() => undefined);

const heartbeatTimer = setInterval(() => {
  heartbeat().catch((error) => {
    console.error(JSON.stringify({
      level: "error",
      event: "email_worker_heartbeat_failed",
      errorName: error?.name || "Error"
    }));
  });
}, WORKER_HEARTBEAT_INTERVAL_MS);

// Worker event listeners.
for (const [name, worker] of [
  ["otp", otpWorker],
  ["notifications", notificationWorker]
]) {
  worker.on("completed", (job) => {
    console.log(JSON.stringify({
      level: "info",
      event: "email_job_completed",
      queue: name,
      jobId: job.id
    }));
  });

  worker.on("failed", (job, error) => {
    const permanentlyFailed =
      !job ||
      job.attemptsMade >= Number(job.opts.attempts || 1);

    console.error(JSON.stringify({
      level: "error",
      event: permanentlyFailed
        ? "email_job_permanently_failed"
        : "email_job_retry_started",
      queue: name,
      jobId: job?.id,
      attemptsMade: job?.attemptsMade,
      errorName: error?.name || "Error"
    }));
  });

  worker.on("error", (error) => {
    console.error(JSON.stringify({
      level: "error",
      event: "email_worker_error",
      queue: name,
      errorName: error?.name || "Error"
    }));
  });
}

// Mark donation notifications as failed after final retry.
notificationWorker.on("failed", async (job) => {
  if (
    !job?.data?.donationId ||
    !job?.data?.eventId ||
    job.attemptsMade < Number(job.opts.attempts || 1)
  ) {
    return;
  }

  await FoodDonation.updateOne(
    {
      _id: job.data.donationId,
      notificationEvents: {
        $elemMatch: {
          eventId: job.data.eventId,
          state: "pending"
        }
      }
    },
    {
      $set: {
        "notificationEvents.$.state": "failed",
        "notificationEvents.$.lastError": "Email delivery failed"
      },
      $inc: {
        "notificationEvents.$.attempts": job.attemptsMade
      }
    }
  ).catch(() => undefined);
});

// Recover pending donation notifications.
async function recoverPendingNotifications() {
  const donations = await FoodDonation.find({
    "notificationEvents.state": "pending"
  })
    .sort({ updatedAt: 1 })
    .limit(100)
    .lean();

  for (const donation of donations) {
    for (const event of donation.notificationEvents.filter(
      (item) => item.state === "pending"
    )) {
      await enqueueDonationNotification(donation, event);
    }
  }
}

if (process.env.SKIP_NOTIFICATION_RECOVERY !== "true") {
  await recoverPendingNotifications();
}

const recoveryTimer =
  process.env.SKIP_NOTIFICATION_RECOVERY === "true"
    ? null
    : setInterval(() => {
        recoverPendingNotifications().catch((error) => {
          console.error(JSON.stringify({
            level: "error",
            event: "notification_recovery_failed",
            errorName: error?.name || "Error"
          }));
        });
      }, 30000);

// Graceful shutdown.
let shuttingDown = false;

async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;

  console.log(JSON.stringify({
    level: "info",
    event: "email_worker_shutdown",
    signal
  }));

  if (recoveryTimer) {
    clearInterval(recoveryTimer);
  }

  clearInterval(heartbeatTimer);

  const results = await Promise.allSettled([
    otpWorker.close(),
    notificationWorker.close(),
    otpConnection.quit(),
    notificationConnection.quit(),
    closeQueues(),
    mongoose.disconnect()
  ]);

  const failures = results.filter(
    (result) => result.status === "rejected"
  );

  if (failures.length > 0) {
    console.error(JSON.stringify({
      level: "error",
      event: "email_worker_shutdown_errors",
      count: failures.length
    }));

    process.exitCode = 1;
  }
}

process.once("SIGINT", () => shutdown("SIGINT"));
process.once("SIGTERM", () => shutdown("SIGTERM"));
