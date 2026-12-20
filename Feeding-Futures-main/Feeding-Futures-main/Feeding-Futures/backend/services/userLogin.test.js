import test from "node:test";
import assert from "node:assert/strict";
import { beginUserLogin } from "./userLogin.js";
import { closeQueues } from "../queues/emailQueues.js";

test.after(async () => closeQueues());

test("wrong password returns 401 and never issues an OTP", async () => {
  let otpIssued = false;
  const result = await beginUserLogin({
    email: "user@example.test",
    password: "wrong-password",
    userModel: { findOne: async () => ({ _id: "user-1", password: "stored-hash", emailVerified: true }) },
    comparePassword: async () => false,
    otpIssuer: async () => { otpIssued = true; },
  });
  assert.equal(result.status, 401);
  assert.deepEqual(result.body, { message: "Incorrect email or password. Please try again." });
  assert.equal(otpIssued, false);
});

test("unknown email receives the same 401 and does not issue an OTP", async () => {
  let comparedAgainstDummyHash = false;
  let otpIssued = false;
  const result = await beginUserLogin({
    email: "missing@example.test",
    password: "wrong-password",
    userModel: { findOne: async () => null },
    comparePassword: async (_password, hash) => { comparedAgainstDummyHash = hash.startsWith("$2"); return false; },
    otpIssuer: async () => { otpIssued = true; },
  });
  assert.equal(result.status, 401);
  assert.deepEqual(result.body, { message: "Incorrect email or password. Please try again." });
  assert.equal(comparedAgainstDummyHash, true);
  assert.equal(otpIssued, false);
});

test("correct password queues a login OTP", async () => {
  let issuedPurpose;
  const user = { _id: "user-1", password: "stored-hash", emailVerified: true };
  const result = await beginUserLogin({
    email: "user@example.test",
    password: "correct-password",
    requestId: "request-1",
    userModel: { findOne: async () => user },
    comparePassword: async () => true,
    otpIssuer: async ({ purpose }) => { issuedPurpose = purpose; return { queued: true }; },
  });
  assert.equal(issuedPurpose, "login");
  assert.equal(result.status, 202);
  assert.equal(result.body.requiresOtp, true);
  assert.equal(result.body.purpose, "login");
});

test("correct password for an unverified account starts email verification", async () => {
  let issuedPurpose;
  const result = await beginUserLogin({
    email: "user@example.test",
    password: "correct-password",
    userModel: { findOne: async () => ({ _id: "user-1", password: "stored-hash", emailVerified: false }) },
    comparePassword: async () => true,
    otpIssuer: async ({ purpose }) => { issuedPurpose = purpose; return { queued: true }; },
  });
  assert.equal(issuedPurpose, "email-verification");
  assert.equal(result.status, 202);
  assert.equal(result.body.purpose, "email-verification");
});
