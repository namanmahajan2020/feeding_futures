export function parseOtpVerificationResponse(data, purpose) {
  if (purpose === "email-verification") {
    if (data?.verified !== true || data?.nextStep !== "sign-in") {
      throw new Error(data?.message || "The server did not confirm email verification. Please try again.");
    }
    return { type: "sign-in", message: data.message || "Email verified. Please sign in." };
  }

  if (purpose === "login") {
    if (typeof data?.token !== "string" || !data.token || !data.user || typeof data.user !== "object") {
      throw new Error(data?.message || "The server returned an incomplete sign-in response.");
    }
    return { type: "login", token: data.token, user: data.user };
  }

  throw new Error("The verification request has expired. Please sign in again.");
}
