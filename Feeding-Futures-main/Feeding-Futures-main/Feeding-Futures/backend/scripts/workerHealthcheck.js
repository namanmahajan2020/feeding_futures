import Redis from "ioredis";
import { assessWorkerHeartbeat, getEmailQueueConfig } from "../utils/workerReadiness.js";

const redisUrl = process.env.REDIS_URL || "redis://127.0.0.1:6379";
const redis = new Redis(redisUrl, {
  username: process.env.REDIS_USERNAME || undefined,
  password: process.env.REDIS_PASSWORD || undefined,
  connectTimeout: 3000,
  maxRetriesPerRequest: 1,
});

try {
  const heartbeat = await redis.get(getEmailQueueConfig(process.env.EMAIL_QUEUE_PREFIX || "").heartbeatKey);
  process.exitCode = assessWorkerHeartbeat(heartbeat, Date.now(), getEmailQueueConfig(process.env.EMAIL_QUEUE_PREFIX || "").queueNames).workerActive ? 0 : 1;
} catch {
  process.exitCode = 1;
} finally {
  await redis.quit().catch(() => undefined);
}
