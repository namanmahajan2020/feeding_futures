import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { createRedisJsonCache, invalidateRedisJsonCache } from "./redisJsonCache.js";

async function listen(app, t) {
  const server = await new Promise((resolve) => {
    const listener = app.listen(0, "127.0.0.1", () => resolve(listener));
  });
  t.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));
  return `http://127.0.0.1:${server.address().port}`;
}

test("Redis cache stores successful JSON responses with pagination headers and serves hits", async (t) => {
  const entries = new Map();
  const redis = {
    get: async (key) => entries.get(key) ?? null,
    set: async (key, value, mode, ttl) => { entries.set(key, value); assert.equal(mode, "EX"); assert.equal(ttl, 10); },
  };
  let databaseReads = 0;
  const app = express();
  app.get("/api/admin/donations", createRedisJsonCache({ redis, namespace: "admin-donations" }), (_req, res) => {
    databaseReads += 1;
    res.set("X-Total-Count", "4").set("X-Page", "1").set("X-Page-Size", "2").json([{ id: "donation-1" }]);
  });
  const base = await listen(app, t);
  const first = await fetch(`${base}/api/admin/donations?page=1&limit=2`);
  const firstBody = await first.json();
  await new Promise((resolve) => setImmediate(resolve));
  const second = await fetch(`${base}/api/admin/donations?page=1&limit=2`);
  const secondBody = await second.json();
  assert.equal(first.headers.get("x-data-cache"), "MISS");
  assert.equal(second.headers.get("x-data-cache"), "HIT");
  assert.equal(second.headers.get("x-total-count"), "4");
  assert.equal(second.headers.get("x-page-size"), "2");
  assert.deepEqual(firstBody, [{ id: "donation-1" }]);
  assert.deepEqual(secondBody, firstBody);
  assert.equal(databaseReads, 1);
});

test("query variants use separate Redis cache keys", async (t) => {
  const entries = new Map();
  const redis = { get: async (key) => entries.get(key) ?? null, set: async (key, value) => { entries.set(key, value); } };
  let reads = 0;
  const app = express();
  app.get("/api/admin/users", createRedisJsonCache({ redis, namespace: "admin-users" }), (_req, res) => res.json([{ read: ++reads }]));
  const base = await listen(app, t);
  await fetch(`${base}/api/admin/users?page=1`);
  await fetch(`${base}/api/admin/users?page=2`);
  assert.equal(reads, 2);
});

test("Redis read failure bypasses cache and serves the API response", async (t) => {
  const redis = { get: async () => { throw new Error("Redis unavailable"); }, set: async () => {} };
  const warnings = [];
  const app = express();
  app.get("/api/admin/feedback", createRedisJsonCache({ redis, namespace: "admin-feedback", logger: { warn: (message) => warnings.push(message) } }), (_req, res) => res.json([{ id: "feedback-1" }]));
  const base = await listen(app, t);
  const response = await fetch(`${base}/api/admin/feedback`);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("x-data-cache"), "MISS");
  assert.deepEqual(await response.json(), [{ id: "feedback-1" }]);
  assert.equal(warnings.length, 1);
});

test("cache invalidation clears only the requested namespace", async () => {
  const entries = new Map([["feeding-futures:cache:admin-users:a", "1"], ["feeding-futures:cache:admin-users:b", "2"], ["feeding-futures:cache:admin-summary:c", "3"]]);
  const redis = {
    scan: async (_cursor, _match, pattern) => ["0", [...entries.keys()].filter((key) => {
      const prefix = pattern.slice(0, -1);
      return key.startsWith(prefix);
    })],
    del: async (...keys) => keys.forEach((key) => entries.delete(key)),
  };
  assert.equal(await invalidateRedisJsonCache({ redis, namespace: "admin-users" }), true);
  assert.deepEqual([...entries.keys()], ["feeding-futures:cache:admin-summary:c"]);
});

test("cache invalidation failure is logged safely and does not throw", async () => {
  const warnings = [];
  const redis = { scan: async () => { throw new Error("unavailable"); } };
  assert.equal(await invalidateRedisJsonCache({ redis, namespace: "admin-donations", logger: { warn: (message) => warnings.push(message) } }), false);
  assert.equal(warnings.length, 1);
});
