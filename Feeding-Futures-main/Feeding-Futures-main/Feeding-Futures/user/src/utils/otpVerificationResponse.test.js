import test from "node:test";
import assert from "node:assert/strict";
import { completeOtpAuthentication, getAuthRequestErrorMessage, parseOtpChallengeResponse, parseOtpVerificationResponse, requestOtpChallenge, requestOtpResend } from "./otpVerificationResponse.js";

test("correct password challenge response opens login OTP verification", () => {
  assert.deepEqual(parseOtpChallengeResponse(202, { requiresOtp: true, purpose: "login", message: "Check your inbox." }), {
    purpose: "login",
    message: "Check your inbox.",
  });
});

test("wrong password response is rejected before opening OTP verification", () => {
  assert.throws(() => parseOtpChallengeResponse(401, { message: "Incorrect email or password. Please try again." }), /Incorrect email or password/);
});

test("rejected 401 login request preserves the backend credentials message", async () => {
  await assert.rejects(requestOtpChallenge(async () => {
    throw { response: { status: 401, data: { message: "Incorrect email or password. Please try again." } } };
  }), /Incorrect email or password\. Please try again\./);
});

test("backend unavailable leaves challenge response unavailable and maps the connection error", async () => {
  let challenge;
  await assert.rejects(async () => {
    challenge = await requestOtpChallenge(async () => { throw { code: "ECONNREFUSED" }; });
  }, /Unable to connect to the server\. Please try again\./);
  assert.equal(challenge, undefined);
});

test("resolved 401 and malformed success responses do not create a challenge", async () => {
  await assert.rejects(requestOtpChallenge(async () => ({ status: 401, data: { message: "Incorrect email or password. Please try again." } })), /Incorrect email or password/);
  await assert.rejects(requestOtpChallenge(async () => ({ status: 202, data: { message: "queued" } })), /queued/);
});

test("OTP challenge is accepted only after a valid 202 response", async () => {
  assert.deepEqual(await requestOtpChallenge(async () => ({ status: 202, data: { requiresOtp: true, purpose: "email-verification", message: "Check your inbox." } })), {
    purpose: "email-verification",
    message: "Check your inbox.",
  });
});

test("resend failure does not return a success message", async () => {
  await assert.rejects(requestOtpResend(async () => { throw { response: { status: 500, data: { message: "Email queue unavailable" } } }; }), /Email queue unavailable/);
});

test("HTTP status errors map to safe messages", () => {
  assert.equal(getAuthRequestErrorMessage({ response: { status: 429, data: {} } }), "Too many requests. Please wait and try again.");
  assert.equal(getAuthRequestErrorMessage({ response: { status: 500, data: {} } }), "The server could not complete the request. Please try again.");
});

test("registration verification response authenticates the user", () => {
  assert.deepEqual(parseOtpVerificationResponse({ verified: true, token: "signup-token", user: { name: "Test" } }, "email-verification"), {
    type: "authenticated",
    token: "signup-token",
    user: { name: "Test" },
  });
});

test("successful registration stores the session and redirects to the user dashboard", () => {
  const session = new Map();
  const profile = new Map();
  const navigations = [];
  completeOtpAuthentication({
    data: { verified: true, token: "signup-token", user: { name: "Test", email: "test@example.test", gender: "Other", location: "Chennai" } },
    purpose: "email-verification",
    sessionStorage: { setItem: (key, value) => session.set(key, value) },
    localStorage: { setItem: (key, value) => profile.set(key, value) },
    navigate: (...args) => navigations.push(args),
  });
  assert.equal(session.get("authToken"), "signup-token");
  assert.equal(profile.get("email"), "test@example.test");
  assert.deepEqual(navigations, [["/", { replace: true }]]);
});

test("incomplete or unverified registration response is rejected", () => {
  assert.throws(() => parseOtpVerificationResponse({ verified: true, message: "Email verified" }, "email-verification"), /Email verified/);
  assert.throws(() => parseOtpVerificationResponse({ token: "token", user: { name: "Test" } }, "email-verification"), /confirm email verification/);
});

test("login verification requires token and user", () => {
  assert.deepEqual(parseOtpVerificationResponse({ token: "test-token", user: { name: "Test" } }, "login"), {
    type: "authenticated",
    token: "test-token",
    user: { name: "Test" },
  });
  assert.throws(() => parseOtpVerificationResponse({ token: "test-token" }, "login"), /incomplete sign-in response/);
});

test("unknown OTP response purpose is rejected", () => {
  assert.throws(() => parseOtpVerificationResponse({}, "unknown"), /request has expired/);
});

test("invalid or expired OTP API errors cannot authenticate", () => {
  assert.throws(() => parseOtpVerificationResponse({ message: "This code has expired." }, "email-verification"), /This code has expired/);
  assert.throws(() => parseOtpVerificationResponse({ message: "The code is invalid." }, "email-verification"), /The code is invalid/);
});

test("invalid registration verification stores no session and does not redirect", () => {
  let stored = false;
  let navigated = false;
  assert.throws(() => completeOtpAuthentication({
    data: { message: "This code has expired." },
    purpose: "email-verification",
    sessionStorage: { setItem: () => { stored = true; } },
    localStorage: { setItem: () => { stored = true; } },
    navigate: () => { navigated = true; },
  }), /This code has expired/);
  assert.equal(stored, false);
  assert.equal(navigated, false);
});
