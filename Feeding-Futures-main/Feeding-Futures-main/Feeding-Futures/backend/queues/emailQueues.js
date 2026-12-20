import { Queue } from "bullmq";
import { createBullRedisConnection } from "../config/redis.js";

export const QUEUE_NAMES = Object.freeze({ otp: "otp-email-queue", notifications: "notification-email-queue" });

const queueConnection = createBullRedisConnection();
export const otpEmailQueue = new Queue(QUEUE_NAMES.otp, { connection: queueConnection, defaultJobOptions: { attempts: 4, backoff: { type: "exponential", delay: 1000 }, removeOnComplete: { age: 3600, count: 1000 }, removeOnFail: { age: 7 * 86400, count: 5000 } } });
export const notificationEmailQueue = new Queue(QUEUE_NAMES.notifications, { connection: queueConnection, defaultJobOptions: { attempts: 5, backoff: { type: "exponential", delay: 5000 }, removeOnComplete: { age: 86400, count: 5000 }, removeOnFail: { age: 14 * 86400, count: 10000 } } });

export async function closeQueues() {
  await Promise.allSettled([otpEmailQueue.close(), notificationEmailQueue.close(), queueConnection.quit()]);
}
