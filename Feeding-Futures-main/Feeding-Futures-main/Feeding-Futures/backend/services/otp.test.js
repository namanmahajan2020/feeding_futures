import test from "node:test";
import assert from "node:assert/strict";

process.env.OTP_HASH_SECRET = "test-only-secret-with-at-least-32-characters";
const { decryptOtp, encryptOtp, generateOtp, hashOtp, matchesOtp } = await import("../utils/otpCrypto.js");
const { renderDonationEmail, renderOtpEmail } = await import("./email.js");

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
