import test from "node:test";
import assert from "node:assert/strict";
import { parseOtpVerificationResponse } from "./otpVerificationResponse.js";

test("registration verification response switches to sign in without requiring a token", () => {
  assert.deepEqual(parseOtpVerificationResponse({ verified: true, nextStep: "sign-in", message: "Email verified. Please sign in." }, "email-verification"), {
    type: "sign-in",
    message: "Email verified. Please sign in.",
  });
});

test("incomplete successful HTTP response is handled as an error", () => {
  assert.throws(() => parseOtpVerificationResponse({ message: "Email verified" }, "email-verification"), /Email verified/);
});

test("login verification requires token and user", () => {
  assert.deepEqual(parseOtpVerificationResponse({ token: "test-token", user: { name: "Test" } }, "login"), {
    type: "login",
    token: "test-token",
    user: { name: "Test" },
  });
  assert.throws(() => parseOtpVerificationResponse({ token: "test-token" }, "login"), /incomplete sign-in response/);
});

test("unknown OTP response purpose is rejected", () => {
  assert.throws(() => parseOtpVerificationResponse({}, "unknown"), /request has expired/);
});
