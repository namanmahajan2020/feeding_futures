import test from "node:test";
import assert from "node:assert/strict";

process.env.OTP_HASH_SECRET = "test-only-secret-with-at-least-32-characters";
const { decryptOtp, encryptOtp, generateOtp, hashOtp, matchesOtp } = await import("../utils/otpCrypto.js");
const { renderDonationEmail, renderOtpEmail } = await import("./email.js");
const OtpChallenge = (await import("../models/OtpChallenge.js")).default;
const { issueOtp, verifyOtp } = await import("./otp.js");
const { completeEmailVerification } = await import("./emailVerification.js");
const { closeQueues, otpEmailQueue } = await import("../queues/emailQueues.js");

test.after(async () => closeQueues());

test("OTP generation returns a zero-padded six digit decimal code", () => {
  for (let index = 0; index < 100; index += 1) assert.match(generateOtp(), /^\d{6}$/);
});

test("OTP hashes are deterministic and do not equal the OTP", () => {
  const otp = "012345";
  assert.equal(hashOtp(otp), hashOtp(otp));
  assert.notEqual(hashOtp(otp), otp);
  assert.equal(matchesOtp(otp, hashOtp(otp)), true);
  assert.equal(matchesOtp("000000", hashOtp(otp)), false);
});

test("email templates escape user-provided content", () => {
  const otp = renderOtpEmail({ name: "<script>alert(1)</script>", otp: "654321", purpose: "login" });
  const notification = renderDonationEmail({ name: "<b>Donor</b>", eventType: "submitted", donation: { foodname: "<img src=x>", status: "Pending", _id: "abc" } });
  assert.equal(otp.html.includes("<script>"), false);
  assert.equal(notification.html.includes("<img src=x>"), false);
});

test("queued OTP payload encryption can be decrypted by the worker", () => {
  const otp = "654321";
  const encrypted = encryptOtp(otp);
  assert.equal(encrypted.ciphertext.includes(otp), false);
  assert.equal(decryptOtp(encrypted), otp);
});

function queryResult(value) {
  return {
    sort() { return this; },
    select() { return Promise.resolve(value); },
  };
}

async function withChallengeStubs(t, { active, latest = active, onConsume = async () => active } = {}) {
  const original = {
    findOne: OtpChallenge.findOne,
    findOneAndUpdate: OtpChallenge.findOneAndUpdate,
    updateOne: OtpChallenge.updateOne,
  };
  t.after(() => {
    OtpChallenge.findOne = original.findOne;
    OtpChallenge.findOneAndUpdate = original.findOneAndUpdate;
    OtpChallenge.updateOne = original.updateOne;
  });
  let findCalls = 0;
  OtpChallenge.findOne = () => queryResult(findCalls++ === 0 ? active : latest);
  OtpChallenge.findOneAndUpdate = onConsume;
  OtpChallenge.updateOne = async () => ({ modifiedCount: 1 });
}

test("correct OTP atomically consumes the active challenge", async (t) => {
  const challenge = { _id: "challenge-valid", otpHash: hashOtp("012345"), attempts: 0, consumedAt: null, expiresAt: new Date(Date.now() + 60_000) };
  let consumeFilter;
  await withChallengeStubs(t, {
    active: challenge,
    onConsume: async (filter) => { consumeFilter = filter; return { ...challenge, consumedAt: new Date() }; },
  });
  const result = await verifyOtp({ userId: "user-1", purpose: "email-verification", otp: "012345", requestId: "request-1" });
  assert.deepEqual(result, { ok: true, challengeId: "challenge-valid" });
  assert.equal(consumeFilter._id, "challenge-valid");
  assert.equal(consumeFilter.consumedAt, null);
  assert.ok(consumeFilter.expiresAt.$gt instanceof Date);
});

test("incorrect OTP increments attempts and does not consume the challenge", async (t) => {
  const challenge = { _id: "challenge-invalid", otpHash: hashOtp("012345"), attempts: 0, consumedAt: null, expiresAt: new Date(Date.now() + 60_000) };
  let incremented = false;
  await withChallengeStubs(t, { active: challenge });
  OtpChallenge.updateOne = async (_filter, update) => { incremented = update.$inc.attempts === 1; return { modifiedCount: 1 }; };
  const result = await verifyOtp({ userId: "user-1", purpose: "email-verification", otp: "999999" });
  assert.deepEqual(result, { ok: false, reason: "invalid" });
  assert.equal(incremented, true);
});

test("expired OTP is reported as expired", async (t) => {
  await withChallengeStubs(t, { active: null, latest: { _id: "challenge-expired", consumedAt: null, expiresAt: new Date(Date.now() - 1), attempts: 0 } });
  assert.deepEqual(await verifyOtp({ userId: "user-1", purpose: "email-verification", otp: "012345" }), { ok: false, reason: "expired" });
});

test("previously consumed OTP is reported as used", async (t) => {
  await withChallengeStubs(t, { active: null, latest: { _id: "challenge-used", consumedAt: new Date(), expiresAt: new Date(Date.now() + 60_000), attempts: 0 } });
  assert.deepEqual(await verifyOtp({ userId: "user-1", purpose: "email-verification", otp: "012345" }), { ok: false, reason: "used" });
});

test("resend followed by verification accepts the newly queued OTP", async (t) => {
  const original = {
    findOne: OtpChallenge.findOne,
    updateMany: OtpChallenge.updateMany,
    create: OtpChallenge.create,
    findOneAndUpdate: OtpChallenge.findOneAndUpdate,
    queueAdd: otpEmailQueue.add,
  };
  t.after(() => {
    OtpChallenge.findOne = original.findOne;
    OtpChallenge.updateMany = original.updateMany;
    OtpChallenge.create = original.create;
    OtpChallenge.findOneAndUpdate = original.findOneAndUpdate;
    otpEmailQueue.add = original.queueAdd;
  });

  OtpChallenge.findOne = () => ({ sort() { return this; }, lean: async () => null });
  OtpChallenge.updateMany = async () => ({ modifiedCount: 1 });
  OtpChallenge.create = async (data) => ({ ...data, _id: "challenge-after-resend", id: "challenge-after-resend" });
  let queuedData;
  otpEmailQueue.add = async (_name, data) => { queuedData = data; return { id: "challenge-after-resend" }; };

  await issueOtp({ user: { _id: "user-1", email: "test@example.test", name: "Test" }, purpose: "email-verification" });
  const newestOtp = decryptOtp(queuedData.encryptedOtp);
  const newest = { _id: "challenge-after-resend", otpHash: hashOtp(newestOtp), attempts: 0, consumedAt: null, expiresAt: new Date(Date.now() + 60_000) };
  OtpChallenge.findOne = () => queryResult(newest);
  OtpChallenge.findOneAndUpdate = async () => ({ ...newest, consumedAt: new Date() });

  const result = await verifyOtp({ userId: "user-1", purpose: "email-verification", otp: newestOtp });
  assert.deepEqual(result, { ok: true, challengeId: "challenge-after-resend" });
});

test("OTP queue failure invalidates the persisted challenge so retries can issue a new code", async (t) => {
  const original = {
    findOne: OtpChallenge.findOne,
    updateMany: OtpChallenge.updateMany,
    create: OtpChallenge.create,
    updateOne: OtpChallenge.updateOne,
    queueAdd: otpEmailQueue.add,
  };
  t.after(() => {
    OtpChallenge.findOne = original.findOne;
    OtpChallenge.updateMany = original.updateMany;
    OtpChallenge.create = original.create;
    OtpChallenge.updateOne = original.updateOne;
    otpEmailQueue.add = original.queueAdd;
  });
  OtpChallenge.findOne = () => ({ sort() { return this; }, lean: async () => null });
  OtpChallenge.updateMany = async () => ({ modifiedCount: 0 });
  OtpChallenge.create = async (data) => ({ ...data, _id: "challenge-queue-failure", id: "challenge-queue-failure" });
  let invalidated;
  OtpChallenge.updateOne = async (filter, update) => { invalidated = { filter, update }; return { modifiedCount: 1 }; };
  otpEmailQueue.add = async () => { throw new Error("Redis unavailable"); };

  const originalError = console.error;
  console.error = () => {};
  t.after(() => { console.error = originalError; });
  await assert.rejects(issueOtp({ user: { _id: "user-1", email: "test@example.test", name: "Test" }, purpose: "email-verification" }), /Redis unavailable/);
  assert.equal(String(invalidated.filter._id), "challenge-queue-failure");
  assert.ok(invalidated.update.$set.consumedAt instanceof Date);
});

test("confirmation enqueue failure does not undo successful account verification", async (t) => {
  const verifiedUser = { _id: "user-1", id: "user-1", emailVerified: true, name: "Test User", email: "test@example.test" };
  const userModel = { findOneAndUpdate: () => ({ lean: async () => verifiedUser }) };
  const queue = { add: async () => { throw new Error("queue unavailable"); } };
  const originalError = console.error;
  console.error = () => {};
  t.after(() => { console.error = originalError; });
  const result = await completeEmailVerification({ userId: "user-1", challengeId: "challenge-1", requestId: "request-1", userModel, queue });
  assert.deepEqual(result, { ok: true, user: verifiedUser });
});

test("legacy account without emailVerified field can be verified and authenticated", async () => {
  const verifiedUser = { _id: "legacy-user", id: "legacy-user", email: "legacy@example.test", emailVerified: true, name: "Legacy" };
  let updateFilter;
  const userModel = {
    findOneAndUpdate: (filter) => {
      updateFilter = filter;
      return { lean: async () => verifiedUser };
    },
  };
  const queue = { add: async () => ({ id: "welcome-legacy" }) };
  const result = await completeEmailVerification({ userId: "legacy-user", challengeId: "legacy-challenge", userModel, queue });
  assert.deepEqual(updateFilter.emailVerified, { $ne: true });
  assert.equal(result.ok, true);
  assert.equal(result.user.emailVerified, true);
});

test("concurrent account verification is acknowledged without sending a duplicate confirmation", async () => {
  const verifiedUser = { _id: "user-1", emailVerified: true };
  let queued = false;
  const userModel = {
    findOneAndUpdate: () => ({ lean: async () => null }),
    findById: () => ({ lean: async () => verifiedUser }),
  };
  const queue = { add: async () => { queued = true; } };
  const result = await completeEmailVerification({ userId: "user-1", challengeId: "challenge-race", userModel, queue });
  assert.deepEqual(result, { ok: true, user: verifiedUser });
  assert.equal(queued, false);
});
