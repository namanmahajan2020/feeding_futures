import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import jwt from "jsonwebtoken";

process.env.JWT_SECRET = "user-otp-route-test-secret-with-at-least-32-chars";
process.env.OTP_HASH_SECRET = "user-otp-route-test-hash-secret-with-32-characters";

const User = (await import("../models/User.js")).default;
const OtpChallenge = (await import("../models/OtpChallenge.js")).default;
const { notificationEmailQueue, closeQueues } = await import("../queues/emailQueues.js");
const { hashOtp } = await import("../utils/otpCrypto.js");
const { default: userRoutes } = await import("./userRoutes.js");

test.after(async () => closeQueues());

function queryFor(value) {
  return {
    sort() { return this; },
    select() { return Promise.resolve(value); },
  };
}

async function withUserRouteStubs(t, { user, challenge, latest = null, verifiedUser, onConsume = async () => challenge }) {
  const original = {
    userFindOne: User.findOne,
    userFindOneAndUpdate: User.findOneAndUpdate,
    userFindById: User.findById,
    challengeFindOne: OtpChallenge.findOne,
    challengeFindOneAndUpdate: OtpChallenge.findOneAndUpdate,
    queueAdd: notificationEmailQueue.add,
  };
  t.after(() => {
    User.findOne = original.userFindOne;
    User.findOneAndUpdate = original.userFindOneAndUpdate;
    User.findById = original.userFindById;
    OtpChallenge.findOne = original.challengeFindOne;
    OtpChallenge.findOneAndUpdate = original.challengeFindOneAndUpdate;
    notificationEmailQueue.add = original.queueAdd;
  });

  User.findOne = async () => user;
  User.findOneAndUpdate = () => ({ lean: async () => verifiedUser });
  User.findById = () => ({ lean: async () => verifiedUser });
  OtpChallenge.findOne = (filter) => queryFor(filter?.expiresAt ? challenge : latest);
  OtpChallenge.findOneAndUpdate = onConsume;
  notificationEmailQueue.add = async () => ({ id: "welcome-test" });

  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { req.requestId = "route-test-request"; next(); });
  app.use("/api/users", userRoutes);
  const server = await new Promise((resolve) => {
    const listener = app.listen(0, "127.0.0.1", () => resolve(listener));
  });
  t.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));
  return `http://127.0.0.1:${server.address().port}/api/users/otp/verify`;
}

test("valid registration OTP route verifies the account and returns a user JWT", async (t) => {
  const otp = "583104";
  const user = { _id: "registration-route-user", email: "route@example.test", emailVerified: false };
  const verifiedUser = { ...user, id: user._id, emailVerified: true, name: "Route Test", gender: "Other", location: "Chennai", createdAt: new Date() };
  const challenge = { _id: "registration-route-challenge", otpHash: hashOtp(otp), attempts: 0, consumedAt: null, expiresAt: new Date(Date.now() + 60_000) };
  const url = await withUserRouteStubs(t, { user, challenge, verifiedUser, onConsume: async () => ({ ...challenge, consumedAt: new Date() }) });
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: user.email, purpose: "email-verification", otp }),
  });
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.verified, true);
  assert.equal(body.user.emailVerified, true);
  assert.equal(jwt.verify(body.token, process.env.JWT_SECRET, { issuer: "feeding-futures-api", audience: "feeding-futures-apps" }).role, "user");
});

test("expired registration OTP route returns an error without a token", async (t) => {
  const user = { _id: "expired-route-user", email: "expired@example.test", emailVerified: false };
  const expired = { _id: "expired-route-challenge", otpHash: hashOtp("583104"), attempts: 0, consumedAt: null, expiresAt: new Date(Date.now() - 1000) };
  const url = await withUserRouteStubs(t, { user, challenge: null, latest: expired, verifiedUser: null });
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: user.email, purpose: "email-verification", otp: "583104" }),
  });
  const body = await response.json();
  assert.equal(response.status, 400);
  assert.match(body.message, /expired/i);
  assert.equal(body.token, undefined);
});
