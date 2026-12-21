import Redis from "ioredis";

const redisUrl = process.env.REDIS_URL || "redis://127.0.0.1:6379";

const connectionOptions = {
  username: process.env.REDIS_USERNAME || undefined,
  password: process.env.REDIS_PASSWORD || undefined,
  maxRetriesPerRequest: null,
  enableReadyCheck: true,
  retryStrategy: (attempt) => Math.min(attempt * 250, 5000),
  lazyConnect: true,
};

export function createBullRedisConnection() {
  const client = process.env.REDIS_URL
    ? new Redis(redisUrl, connectionOptions)
    : new Redis({ ...connectionOptions, host: process.env.REDIS_HOST || "127.0.0.1", port: Number(process.env.REDIS_PORT || 6379) });
  client.on("error", (error) => console.error(JSON.stringify({ level: "error", event: "redis_connection_error", errorName: error?.name || "Error" })));
  return client;
}

export function createRateLimitRedisConnection() {
  const options = { ...connectionOptions, maxRetriesPerRequest: 1 };
  const client = process.env.REDIS_URL
    ? new Redis(redisUrl, options)
    : new Redis({ ...options, host: process.env.REDIS_HOST || "127.0.0.1", port: Number(process.env.REDIS_PORT || 6379) });
  client.on("error", (error) => console.error(JSON.stringify({ level: "error", event: "rate_limit_redis_error", errorName: error?.name || "Error" })));
  return client;
}
