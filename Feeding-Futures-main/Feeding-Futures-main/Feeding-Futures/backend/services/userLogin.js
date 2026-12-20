import bcrypt from "bcryptjs";
import User from "../models/User.js";
import { issueOtp } from "./otp.js";

const INVALID_CREDENTIALS_MESSAGE = "Incorrect email or password. Please try again.";
const GENERIC_OTP_MESSAGE = "If the account can continue, an email will be sent when a code request is accepted. Check your inbox, including spam, or wait before requesting another code.";
const DUMMY_PASSWORD_HASH = "$2a$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy";

export async function beginUserLogin({ email, password, requestId, userModel = User, comparePassword = bcrypt.compare, otpIssuer = issueOtp }) {
  const user = await userModel.findOne({ email });
  const passwordMatches = user
    ? await comparePassword(password, user.password)
    : await comparePassword(password, DUMMY_PASSWORD_HASH).catch(() => false);

  if (!user || !passwordMatches) {
    return { status: 401, body: { message: INVALID_CREDENTIALS_MESSAGE } };
  }

  const purpose = user.emailVerified ? "login" : "email-verification";
  await otpIssuer({ user, purpose, requestId });
  return { status: 202, body: { message: GENERIC_OTP_MESSAGE, requiresOtp: true, purpose } };
}
