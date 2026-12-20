import test from "node:test";
import assert from "node:assert/strict";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import DeliveryPartner from "../models/delivery.js";
import adminRoutes from "./adminRoutes.js";
import deliveryRoutes from "./deliveryRoutes.js";

function loginHandler(router) {
  const layer = router.stack.find((item) => item.route?.path === "/login" && item.route?.methods?.post);
  assert.ok(layer, "login route exists");
  return layer.route.stack.at(-1).handle;
}

function responseRecorder() {
  return {
    statusCode: 200,
    body: undefined,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
}

test("admin login continues issuing an admin token", async (t) => {
  const prior = { secret: process.env.JWT_SECRET, email: process.env.ADMIN_EMAIL, hash: process.env.ADMIN_PASSWORD_HASH };
  t.after(() => {
    if (prior.secret === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = prior.secret;
    if (prior.email === undefined) delete process.env.ADMIN_EMAIL; else process.env.ADMIN_EMAIL = prior.email;
    if (prior.hash === undefined) delete process.env.ADMIN_PASSWORD_HASH; else process.env.ADMIN_PASSWORD_HASH = prior.hash;
  });
  process.env.JWT_SECRET = "auth-compatibility-test-secret-at-least-32-characters";
  process.env.ADMIN_EMAIL = "admin@example.test";
  process.env.ADMIN_PASSWORD_HASH = await bcrypt.hash("admin-test-password", 4);
  const res = responseRecorder();
  await loginHandler(adminRoutes)({ body: { email: process.env.ADMIN_EMAIL, password: "admin-test-password" } }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(jwt.verify(res.body.token, process.env.JWT_SECRET).role, "admin");
});

test("delivery login continues issuing a delivery token", async (t) => {
  const priorSecret = process.env.JWT_SECRET;
  const priorFindOne = DeliveryPartner.findOne;
  t.after(() => {
    if (priorSecret === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = priorSecret;
    DeliveryPartner.findOne = priorFindOne;
  });
  process.env.JWT_SECRET = "auth-compatibility-test-secret-at-least-32-characters";
  const partner = {
    _id: "delivery-test-id",
    email: "delivery@example.test",
    name: "Test Delivery",
    gender: "Other",
    location: "Chennai",
    password: await bcrypt.hash("delivery-test-password", 4),
  };
  DeliveryPartner.findOne = async () => partner;
  const res = responseRecorder();
  await loginHandler(deliveryRoutes)({ body: { email: partner.email, password: "delivery-test-password" } }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(jwt.verify(res.body.token, process.env.JWT_SECRET).role, "delivery");
});
