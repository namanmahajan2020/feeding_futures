export function getAuthRequestErrorMessage(error) {
  const response = error?.response;
  if (!response) return "Unable to connect to the server. Please try again.";
  if (typeof response.data?.message === "string" && response.data.message.trim()) return response.data.message;
  if (typeof response.data?.error === "string" && response.data.error.trim()) return response.data.error;
  if (Array.isArray(response.data?.errors) && response.data.errors.length) {
    const first = response.data.errors[0];
    if (typeof first?.message === "string" && first.message.trim()) return `${first.field ? `${first.field}: ` : ""}${first.message}`;
  }
  if (response.status === 400) return "Please check the information and try again.";
  if (response.status === 401) return "Incorrect email or password. Please try again.";
  if (response.status === 403) return "You are not allowed to complete this request.";
  if (response.status === 429) return "Too many requests. Please wait and try again.";
  if (response.status >= 500) return "The server could not complete the request. Please try again.";
  return "The server returned an unexpected response. Please try again.";
}

export async function requestOtpChallenge(request) {
  let response;
  try {
    response = await request();
  } catch (error) {
    throw new Error(getAuthRequestErrorMessage(error));
  }
  return parseOtpChallengeResponse(response?.status, response?.data);
}

export async function requestOtpResend(request) {
  let response;
  try {
    response = await request();
  } catch (error) {
    throw new Error(getAuthRequestErrorMessage(error));
  }
  if (response?.status !== 202 || typeof response.data?.message !== "string" || !Number.isFinite(response.data?.cooldownSeconds)) {
    throw new Error("The server returned an unexpected resend response. Please try again.");
  }
  return response.data;
}

export function parseOtpChallengeResponse(status, data) {
  if (status !== 202) {
    throw new Error(typeof data?.message === "string" && data.message.trim()
      ? data.message
      : "The server returned an unexpected authentication response. Please try again.");
  }
  if (data?.requiresOtp !== true || !["email-verification", "login"].includes(data?.purpose)) {
    throw new Error(data?.message || "Unable to start authentication. Please try again.");
  }
  return { purpose: data.purpose, message: data.message || "Enter the code sent to your email." };
}

export function parseOtpVerificationResponse(data, purpose, status = 200) {
  if (status !== 200) throw new Error("The server returned an unexpected verification response. Please try again.");
  if (!["email-verification", "login"].includes(purpose)) {
    throw new Error("The verification request has expired. Please sign in again.");
  }

  if (typeof data?.token !== "string" || !data.token || !data.user || typeof data.user !== "object") {
    throw new Error(data?.message || "The server returned an incomplete sign-in response.");
  }
  if (purpose === "email-verification" && data.verified !== true) {
    throw new Error(data?.message || "The server did not confirm email verification. Please try again.");
  }
  return { type: "authenticated", token: data.token, user: data.user };
}

export function completeOtpAuthentication({ data, purpose, status = 200, sessionStorage, localStorage, navigate }) {
  const outcome = parseOtpVerificationResponse(data, purpose, status);
  sessionStorage.setItem("authToken", outcome.token);
  localStorage.setItem("name", outcome.user.name);
  localStorage.setItem("email", outcome.user.email);
  localStorage.setItem("gender", outcome.user.gender || "");
  localStorage.setItem("location", outcome.user.location || "");
  navigate("/", { replace: true });
  return outcome;
}
