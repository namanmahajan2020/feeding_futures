import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { rateLimit } from "express-rate-limit";
import { RedisStore } from "rate-limit-redis";
import Redis from "ioredis";
import { randomUUID } from "node:crypto";

const redisUrl = process.env.RATE_LIMIT_TEST_REDIS_URL || "redis://127.0.0.1:6380";
const prefix = `feeding-futures:test-shared:${randomUUID()}:`;

test("two API-equivalent instances enforce one shared Redis rate-limit counter", async (t) => {
  const redis = new Redis(redisUrl, { maxRetriesPerRequest: 1, connectTimeout: 1500, retryStrategy: () => null });
  try { await redis.ping(); } catch { await redis.quit().catch(() => {}); t.skip(`Test Redis unavailable at ${redisUrl}`); return; }
  t.after(async () => {
    let cursor = "0";
    do { const [next, keys] = await redis.scan(cursor, "MATCH", `${prefix}*`, "COUNT", 100); cursor = next; if (keys.length) await redis.del(...keys); } while (cursor !== "0");
    await redis.quit();
  });

  async function start(instance) {
    const app = express();
    app.use(rateLimit({ windowMs: 60_000, limit: 4, standardHeaders: true, legacyHeaders: false, message: { message: "Rate limit test reached" }, passOnStoreError: false, store: new RedisStore({ prefix, sendCommand: (command, ...args) => redis.call(command, ...args) }) }));
    app.get("/probe", (_req, res) => res.json({ instance }));
    const server = await new Promise((resolve) => { const listener = app.listen(0, "127.0.0.1", () => resolve(listener)); });
    t.after(() => new Promise((resolve) => server.close(resolve)));
    return `http://127.0.0.1:${server.address().port}/probe`;
  }
  const api1 = await start("api1"); const api2 = await start("api2");
  const statuses = [];
  for (let i = 0; i < 6; i += 1) statuses.push((await fetch(i % 2 ? api2 : api1)).status);
  assert.deepEqual(statuses, [200, 200, 200, 200, 429, 429]);
});

test("Redis errors fail closed for a rate-limited endpoint", async (t) => {
  const app = express();
  app.use(rateLimit({ windowMs: 60_000, limit: 4, passOnStoreError: false, store: new RedisStore({ prefix: `${prefix}error:`, sendCommand: async () => { throw new Error("Redis unavailable"); } }) }));
  app.get("/probe", (_req, res) => res.sendStatus(200));
  const server = await new Promise((resolve) => { const listener = app.listen(0, "127.0.0.1", () => resolve(listener)); });
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const response = await fetch(`http://127.0.0.1:${server.address().port}/probe`);
  assert.equal(response.status, 500);
});
