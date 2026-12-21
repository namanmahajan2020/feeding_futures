import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import jwt from "jsonwebtoken";

process.env.JWT_SECRET = "delivery-ownership-test-secret-at-least-32-chars";
const FoodDonation = (await import("../models/foodDonation.js")).default;
const User = (await import("../models/User.js")).default;
const { notificationEmailQueue, closeQueues } = await import("../queues/emailQueues.js");
const { default: routes } = await import("./foodDonationRoutes.js");
test.after(async () => closeQueues());

const A = "partner-a@example.test";
const B = "partner-b@example.test";
const ids = { free: "507f1f77bcf86cd799439011", a: "507f1f77bcf86cd799439012", b: "507f1f77bcf86cd799439013", collected: "507f1f77bcf86cd799439014" };
const mkToken = (email, role = "delivery", expiresIn = "10m") => jwt.sign({ sub: email, email, role }, process.env.JWT_SECRET, { expiresIn, issuer: "feeding-futures-api", audience: "feeding-futures-apps" });

async function setup(t, donations) {
  const original = { find: FoodDonation.find, count: FoodDonation.countDocuments, findOne: FoodDonation.findOne, update: FoodDonation.findOneAndUpdate, user: User.findById, add: notificationEmailQueue.add };
  t.after(() => { FoodDonation.find = original.find; FoodDonation.countDocuments = original.count; FoodDonation.findOne = original.findOne; FoodDonation.findOneAndUpdate = original.update; User.findById = original.user; notificationEmailQueue.add = original.add; });
  let lastAtomicFilter;
  const matches = (d, filter) => (!filter.email || d.email === filter.email) && (!filter.$or || filter.$or.some((clause) => Object.entries(clause).every(([k, v]) => d[k] === v)));
  FoodDonation.find = (filter) => ({ sort() { return this; }, skip() { return this; }, limit() { return this; }, lean: async () => donations.filter((d) => matches(d, filter)) });
  FoodDonation.countDocuments = async (filter) => donations.filter((d) => matches(d, filter)).length;
  FoodDonation.findOne = async (filter) => donations.find((d) => d._id === filter._id && (filter.$or || []).some((clause) => Object.entries(clause).every(([k, v]) => d[k] === v))) || null;
  FoodDonation.findOneAndUpdate = async (filter, update) => {
    lastAtomicFilter = filter;
    const d = donations.find((item) => item._id === filter._id && item.status === filter.status && item.deliveryPartner === filter.deliveryPartner);
    if (!d) return null;
    Object.assign(d, update.$set);
    return d;
  };
  User.findById = () => ({ select: () => ({ lean: async () => ({ emailVerified: true }) }) });
  notificationEmailQueue.add = async () => ({ id: "test-job" });
  const app = express(); app.use(express.json()); app.use("/api/food-donation", routes);
  const server = await new Promise((resolve) => { const listener = app.listen(0, "127.0.0.1", () => resolve(listener)); });
  t.after(() => new Promise((resolve) => server.close(resolve)));
  return { base: `http://127.0.0.1:${server.address().port}/api/food-donation`, getAtomicFilter: () => lastAtomicFilter };
}

function fixture() { return [
  { _id: ids.free, status: "Pending", deliveryPartner: "", email: "user@example.test" },
  { _id: ids.a, status: "Processing", deliveryPartner: A, email: "donor-a@example.test" },
  { _id: ids.b, status: "Processing", deliveryPartner: B, email: "donor-b@example.test" },
  { _id: ids.collected, status: "Collected", deliveryPartner: A, email: "donor-collected@example.test" },
]; }

test("GET orders returns unassigned Pending and own assigned records only for each partner", async (t) => {
  const state = await setup(t, fixture());
  for (const [email, expected] of [[A, [ids.free, ids.a, ids.collected]], [B, [ids.free, ids.b]]]) {
    const response = await fetch(state.base, { headers: { authorization: `Bearer ${mkToken(email)}` } });
    assert.equal(response.status, 200);
    assert.deepEqual((await response.json()).map((d) => d._id).sort(), expected.sort());
  }
});

test("GET orders rejects missing/invalid/expired tokens and preserves user/admin behavior", async (t) => {
  const state = await setup(t, fixture());
  assert.equal((await fetch(state.base)).status, 401);
  assert.equal((await fetch(state.base, { headers: { authorization: "Bearer bad" } })).status, 401);
  assert.equal((await fetch(state.base, { headers: { authorization: `Bearer ${mkToken(A, "delivery", -1)}` } })).status, 401);
  assert.equal((await fetch(state.base, { headers: { authorization: `Bearer ${mkToken("user@example.test", "user")}` } })).status, 200);
  const userResponse = await fetch(state.base, { headers: { authorization: `Bearer ${mkToken("user@example.test", "user")}` } });
  assert.deepEqual((await userResponse.json()).map((d) => d._id), [ids.free]);
  assert.equal((await fetch(state.base, { headers: { authorization: `Bearer ${mkToken("admin@example.test", "admin")}` } })).status, 200);
});

test("status update denies other partner, ignores submitted partner identity, and atomically assigns JWT identity", async (t) => {
  const donations = fixture(); const state = await setup(t, donations);
  const denied = await fetch(`${state.base}/${ids.b}/status`, { method: "PUT", headers: { authorization: `Bearer ${mkToken(A)}`, "content-type": "application/json" }, body: JSON.stringify({ status: "Collected", deliveryPartner: A }) });
  assert.equal(denied.status, 404);
  const claimed = await fetch(`${state.base}/${ids.free}/status`, { method: "PUT", headers: { authorization: `Bearer ${mkToken(A)}`, "content-type": "application/json" }, body: JSON.stringify({ status: "Processing", deliveryPartner: B }) });
  assert.equal(claimed.status, 200);
  assert.equal(donations[0].deliveryPartner, A);
  assert.equal(state.getAtomicFilter().deliveryPartner, "");
  assert.equal(state.getAtomicFilter().status, "Pending");
});

test("status update rejects unauthorized roles, invalid transitions, and a concurrent lost claim", async (t) => {
  const donations = fixture(); const state = await setup(t, donations);
  const send = (auth, id, body) => fetch(`${state.base}/${id}/status`, { method: "PUT", headers: { ...(auth ? { authorization: auth } : {}), "content-type": "application/json" }, body: JSON.stringify(body) });
  assert.equal((await send(null, ids.free, { status: "Processing" })).status, 401);
  assert.equal((await send(`Bearer ${mkToken("user@example.test", "user")}`, ids.free, { status: "Processing" })).status, 403);
  assert.equal((await send(`Bearer ${mkToken(A)}`, ids.free, { status: "Collected" })).status, 409);
  FoodDonation.findOneAndUpdate = async () => null;
  assert.equal((await send(`Bearer ${mkToken(B)}`, ids.free, { status: "Processing" })).status, 409);
});

test("rating is restricted to completed orders assigned to the authenticated partner", async (t) => {
  const donations = fixture(); const state = await setup(t, donations);
  let filter;
  FoodDonation.findOneAndUpdate = async (query) => { filter = query; return donations.find((d) => d._id === query._id && d.deliveryPartner === query.deliveryPartner && d.status === query.status) || null; };
  const request = (email, id, rating) => fetch(`${state.base}/rate/${id}`, { method: "PUT", headers: { authorization: `Bearer ${mkToken(email)}`, "content-type": "application/json" }, body: JSON.stringify({ rating, deliveryPartner: B }) });
  assert.equal((await request(A, ids.b, 5)).status, 404);
  assert.equal(filter.deliveryPartner, A);
  assert.equal((await request(A, ids.a, 5)).status, 404);
  assert.equal((await request(A, ids.collected, 5)).status, 200);
  assert.equal(filter.status, "Collected");
  assert.equal((await request(A, ids.collected, 8)).status, 400);
});
