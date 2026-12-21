import Redis from "ioredis";

const redisUrl = process.env.REDIS_URL || "redis://127.0.0.1:6379";
const redis = new Redis(redisUrl, {
  username: process.env.REDIS_USERNAME || undefined,
  password: process.env.REDIS_PASSWORD || undefined,
  connectTimeout: 3000,
  maxRetriesPerRequest: 1,
});

try {
  const heartbeat = await redis.get("feeding-futures:worker:email:heartbeat");
  const active = heartbeat && JSON.parse(heartbeat)?.workerId;
  process.exitCode = active ? 0 : 1;
} catch {
  process.exitCode = 1;
} finally {
  await redis.quit().catch(() => undefined);
}
