import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import jwt from "jsonwebtoken";
import { createHash } from "node:crypto";
import { createRedisJsonCache } from "../middleware/redisJsonCache.js";
import { createAdminReadCacheMiddleware } from "../middleware/adminReadCache.js";

process.env.JWT_SECRET = "admin-route-test-secret-at-least-32-characters";
const { default: router } = await import("./adminRoutes.js");
const User = (await import("../models/User.js")).default;
const Partner = (await import("../models/delivery.js")).default;
const Feedback = (await import("../models/feedback.js")).default;
const Donation = (await import("../models/foodDonation.js")).default;

const paths = ["/api/admin/summary", "/api/admin/users", "/api/admin/delivery-partners", "/api/admin/feedback", "/api/admin/donations"];
const token = (role, expiresIn = "10m") => jwt.sign({ sub: "admin-test", email: "admin@example.test", role }, process.env.JWT_SECRET, { expiresIn, issuer: "feeding-futures-api", audience: "feeding-futures-apps" });
const cacheReads = [];
const cache = Object.fromEntries(["summary", "users", "deliveryPartners", "feedback", "donations"].map((key) => [key, async (_req, res, next) => { cacheReads.push(key); return next(); }]));

function queryRows(rows) { return { sort() { return this; }, skip() { return this; }, limit() { return this; }, lean: async () => rows }; }
async function start(t) {
  const originals = [User.countDocuments, User.find, Partner.countDocuments, Partner.find, Feedback.countDocuments, Feedback.find, Donation.countDocuments, Donation.find];
  User.countDocuments = async () => 2; Partner.countDocuments = async () => 2; Feedback.countDocuments = async () => 2; Donation.countDocuments = async () => 2;
  User.find = () => queryRows([{ id: "user-1" }]); Partner.find = () => queryRows([{ id: "partner-1" }]); Feedback.find = () => queryRows([{ id: "feedback-1" }]); Donation.find = () => queryRows([{ id: "donation-1" }]);
  t.after(() => [User.countDocuments, User.find, Partner.countDocuments, Partner.find, Feedback.countDocuments, Feedback.find, Donation.countDocuments, Donation.find] = originals);
  const app = express(); app.use(createAdminReadCacheMiddleware(cache)); app.use("/api/admin", router);
  const server = await new Promise((resolve) => { const listener = app.listen(0, "127.0.0.1", () => resolve(listener)); });
  t.after(() => new Promise((resolve) => server.close(resolve)));
  return `http://127.0.0.1:${server.address().port}`;
}

test("all Admin data routes reject missing, malformed, invalid, expired and non-Admin tokens before cache", async (t) => {
  const base = await start(t); cacheReads.length = 0;
  const cases = [[null, 401], ["Bearer broken", 401], [`Bearer ${token("admin")}x`, 401], [`Bearer ${token("admin", -1)}`, 401], [`Bearer ${token("user")}`, 403], [`Bearer ${token("delivery")}`, 403]];
  for (const path of paths) for (const [authorization, status] of cases) {
    const response = await fetch(`${base}${path}`, { headers: authorization ? { authorization } : {} });
    assert.equal(response.status, status, `${path} with ${authorization ? "token" : "no token"}`);
  }
  assert.equal(cacheReads.length, 0, "unauthorized requests never consult Redis cache");
});

test("valid Admin JWT reaches every protected endpoint and cache", async (t) => {
  const base = await start(t); cacheReads.length = 0;
  for (const path of paths) {
    const response = await fetch(`${base}${path}`, { headers: { authorization: `Bearer ${token("admin")}` } });
    assert.equal(response.status, 200, path);
    assert.ok(cacheReads.length > 0, `${path} consulted its cache after authorization`);
  }
});

test("seeded Redis Admin cache is inaccessible without Admin authorization", async (t) => {
  process.env.JWT_SECRET = "admin-route-test-secret-at-least-32-characters";
  const originalUrl = "/api/admin/donations?page=1&limit=25";
  const digest = createHash("sha256").update(originalUrl).digest("hex");
  const key = `feeding-futures:cache:admin-donations:${digest}`;
  const entries = new Map([[key, JSON.stringify({ status: 200, headers: [["X-Total-Count", "1"]], body: [{ secretDemoData: "cached-admin-record" }] })]]);
  let dbReads = 0;
  const app = express();
  app.use(createAdminReadCacheMiddleware({ donations: createRedisJsonCache({ redis: { get: async (k) => entries.get(k) || null, set: async () => {} }, namespace: "admin-donations" }) }));
  app.get("/api/admin/donations", (_req, res) => { dbReads += 1; res.json([]); });
  const server = await new Promise((resolve) => { const listener = app.listen(0, "127.0.0.1", () => resolve(listener)); });
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}${originalUrl}`;

  const missing = await fetch(base);
  assert.equal(missing.status, 401);
  assert.doesNotMatch(await missing.text(), /cached-admin-record/);
  const nonAdmin = await fetch(base, { headers: { authorization: `Bearer ${token("user")}` } });
  assert.equal(nonAdmin.status, 403);
  assert.doesNotMatch(await nonAdmin.text(), /cached-admin-record/);
  const admin = await fetch(base, { headers: { authorization: `Bearer ${token("admin")}` } });
  assert.equal(admin.status, 200);
  assert.equal(admin.headers.get("x-data-cache"), "HIT");
  assert.match(await admin.text(), /cached-admin-record/);
  assert.equal(dbReads, 0);
});
