import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import jwt from "jsonwebtoken";
import { Writable } from "node:stream";

process.env.JWT_SECRET = "cloudinary-route-test-secret-at-least-32-characters";
process.env.CLOUDINARY_CLOUD_NAME = "test-cloud";
process.env.CLOUDINARY_API_KEY = "test-key";
process.env.CLOUDINARY_API_SECRET = "test-secret";

const User = (await import("../models/User.js")).default;
const DeliveryPartner = (await import("../models/delivery.js")).default;
const FoodDonation = (await import("../models/foodDonation.js")).default;
const AdminProfile = (await import("../models/AdminProfile.js")).default;
const { v2: cloudinary } = await import("cloudinary");
const userRoutes = (await import("./userRoutes.js")).default;
const deliveryRoutes = (await import("./deliveryRoutes.js")).default;
const donationRoutes = (await import("./foodDonationRoutes.js")).default;
const adminRoutes = (await import("./adminRoutes.js")).default;
const { closeQueues } = await import("../queues/emailQueues.js");
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=", "base64");
const userId = "507f1f77bcf86cd799439011";
const userToken = jwt.sign({ sub: userId, email: "user@example.test", role: "user" }, process.env.JWT_SECRET, { expiresIn: "10m", issuer: "feeding-futures-api", audience: "feeding-futures-apps" });
const deliveryToken = jwt.sign({ sub: userId, email: "delivery@example.test", role: "delivery" }, process.env.JWT_SECRET, { expiresIn: "10m", issuer: "feeding-futures-api", audience: "feeding-futures-apps" });
const adminToken = jwt.sign({ sub: "admin@example.test", email: "admin@example.test", role: "admin" }, process.env.JWT_SECRET, { expiresIn: "10m", issuer: "feeding-futures-api", audience: "feeding-futures-apps" });
const userRoleToken = jwt.sign({ sub: userId, email: "user@example.test", role: "user" }, process.env.JWT_SECRET, { expiresIn: "10m", issuer: "feeding-futures-api", audience: "feeding-futures-apps" });
test.after(async () => closeQueues());

function query(value) { return { select() { return this; }, lean: async () => value }; }
function server(t) {
  const app = express();
  app.use("/api/users", userRoutes);
  app.use("/api/delivery", deliveryRoutes);
  app.use("/api/food-donation", donationRoutes);
  app.use("/api/admin", adminRoutes);
  const listener = app.listen(0, "127.0.0.1");
  t.after(() => new Promise((resolve) => listener.close(resolve)));
  return new Promise((resolve) => listener.once("listening", () => resolve(`http://127.0.0.1:${listener.address().port}`)));
}
async function upload(url, token, content = png, mime = "image/png") {
  const body = new FormData();
  body.append("image", new Blob([content], { type: mime }), "photo.png");
  return fetch(url, { method: "PUT", headers: token ? { authorization: `Bearer ${token}` } : {}, body });
}

test("profile upload endpoints require their own authenticated role", async (t) => {
  const base = await server(t);
  assert.equal((await upload(`${base}/api/users/me/image`, null)).status, 401);
  assert.equal((await upload(`${base}/api/delivery/me/image`, userRoleToken)).status, 403);
  assert.equal((await upload(`${base}/api/admin/profile/image`, deliveryToken)).status, 403);
  assert.equal((await upload(`${base}/api/food-donation/507f1f77bcf86cd799439019/image`, deliveryToken)).status, 403);
});

test("user profile upload validates file bytes and persists its own Cloudinary image", async (t) => {
  const original = { findById: User.findById, findOneAndUpdate: User.findOneAndUpdate, uploadStream: cloudinary.uploader.upload_stream };
  t.after(() => { User.findById = original.findById; User.findOneAndUpdate = original.findOneAndUpdate; cloudinary.uploader.upload_stream = original.uploadStream; });
  User.findById = () => ({ select(fields) { this.fields = fields; return this; }, lean: async function () { return this.fields === "emailVerified" ? { emailVerified: true } : { imagePublicId: "old-public-id" }; } });
  let update;
  User.findOneAndUpdate = (_filter, changes) => { update = changes.$set; return { select() { return this; }, lean: async () => ({ imageUrl: update.imageUrl }) }; };
  cloudinary.uploader.upload_stream = (_options, callback) => new Writable({ write(_chunk, _encoding, done) { done(); }, final(done) { callback(null, { secure_url: "https://res.cloudinary.test/user.webp", public_id: "users/new" }); done(); } });
  const base = await server(t);
  const invalid = await upload(`${base}/api/users/me/image`, userToken, Buffer.from("not an image"), "image/png");
  assert.equal(invalid.status, 415);
  const success = await upload(`${base}/api/users/me/image`, userToken);
  assert.equal(success.status, 200);
  assert.deepEqual(update, { imageUrl: "https://res.cloudinary.test/user.webp", imagePublicId: "users/new" });
});

test("oversized image upload is rejected by Multer at five MiB", async (t) => {
  const base = await server(t);
  const large = Buffer.alloc(5 * 1024 * 1024 + 1, 1);
  assert.equal((await upload(`${base}/api/delivery/me/image`, deliveryToken, large)).status, 413);
});

test("donation image cannot be replaced unless the verified user owns the donation", async (t) => {
  const original = { userFind: User.findById, donationFind: FoodDonation.findOne };
  t.after(() => { User.findById = original.userFind; FoodDonation.findOne = original.donationFind; });
  User.findById = () => query({ emailVerified: true });
  let ownerFilter;
  FoodDonation.findOne = (filter) => { ownerFilter = filter; return { select() { return this; }, lean: async () => null }; };
  const base = await server(t);
  const result = await upload(`${base}/api/food-donation/507f1f77bcf86cd799439019/image`, userToken);
  assert.equal(result.status, 404);
  assert.equal(ownerFilter.email, "user@example.test");
});

test("Admin profile endpoint requires Admin JWT and is scoped to configured admin metadata", async (t) => {
  const original = { find: AdminProfile.findById };
  t.after(() => { AdminProfile.findById = original.find; });
  let id;
  AdminProfile.findById = (value) => { id = value; return query({ imageUrl: "https://res.cloudinary.test/admin.webp" }); };
  const base = await server(t);
  assert.equal((await fetch(`${base}/api/admin/profile`)).status, 401);
  const response = await fetch(`${base}/api/admin/profile`, { headers: { authorization: `Bearer ${adminToken}` } });
  assert.equal(response.status, 200);
  assert.equal(id, "configured-admin");
  assert.equal((await response.json()).imageUrl, "https://res.cloudinary.test/admin.webp");
});
