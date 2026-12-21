import { createHash } from "node:crypto";

const PAGINATION_HEADERS = ["X-Total-Count", "X-Page", "X-Page-Size"];

export function createRedisJsonCache({ redis, namespace, ttlSeconds = 10, logger = console }) {
  return async function redisJsonCache(req, res, next) {
    const keyDigest = createHash("sha256").update(req.originalUrl).digest("hex");
    const key = `feeding-futures:cache:${namespace}:${keyDigest}`;
    try {
      const cached = await redis.get(key);
      if (cached) {
        const payload = JSON.parse(cached);
        if (payload?.status === 200 && Array.isArray(payload.headers) && Object.hasOwn(payload, "body")) {
          for (const [name, value] of payload.headers) res.setHeader(name, value);
          res.setHeader("X-Data-Cache", "HIT");
          return res.status(200).json(payload.body);
        }
      }
    } catch (error) {
      logger.warn(JSON.stringify({ level: "warn", event: "redis_cache_read_bypassed", namespace, errorName: error?.name || "Error" }));
    }

    res.setHeader("X-Data-Cache", "MISS");
    const sendJson = res.json.bind(res);
    res.json = (body) => {
      if (res.statusCode === 200) {
        const headers = PAGINATION_HEADERS
          .map((name) => [name, res.getHeader(name)])
          .filter(([, value]) => value !== undefined);
        const payload = JSON.stringify({ status: res.statusCode, headers, body });
        redis.set(key, payload, "EX", ttlSeconds).catch((error) => {
          logger.warn(JSON.stringify({ level: "warn", event: "redis_cache_write_bypassed", namespace, errorName: error?.name || "Error" }));
        });
      }
      return sendJson(body);
    };
    return next();
  };
}

export async function invalidateRedisJsonCache({ redis, namespace, logger = console }) {
  const pattern = `feeding-futures:cache:${namespace}:*`;
  let cursor = "0";
  try {
    do {
      const [nextCursor, keys] = await redis.scan(cursor, "MATCH", pattern, "COUNT", 100);
      cursor = nextCursor;
      if (keys.length) await redis.del(...keys);
    } while (cursor !== "0");
    return true;
  } catch (error) {
    logger.warn(JSON.stringify({ level: "warn", event: "redis_cache_invalidation_bypassed", namespace, errorName: error?.name || "Error" }));
    return false;
  }
}
