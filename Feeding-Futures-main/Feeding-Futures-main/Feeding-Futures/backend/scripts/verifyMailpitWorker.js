import "dotenv/config";
import { otpEmailQueue, closeQueues } from "../queues/emailQueues.js";
import { encryptOtp } from "../utils/otpCrypto.js";

const recipient = "ff-worker-check@feeding-futures.test";
const code = "814726";
try {
  await otpEmailQueue.add("send-otp", {
    email: recipient,
    name: "Worker Integration",
    encryptedOtp: encryptOtp(code),
    purpose: "email-verification",
    requestId: "mailpit-integration",
  }, { jobId: `manual-mailpit-${Date.now()}` });

  let message;
  for (let attempt = 0; attempt < 30; attempt += 1) {
    const response = await fetch("http://127.0.0.1:8026/api/v1/messages");
    const payload = await response.json();
    const messages = payload.messages || payload;
    message = Array.isArray(messages) ? messages.find((item) => JSON.stringify(item).includes(recipient)) : undefined;
    if (message) break;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  const text = JSON.stringify(message || {});
  const result = { delivered: Boolean(message), recipientMatch: text.includes(recipient), subjectMatch: text.includes("Verify your email"), bodyContainsTestOtp: text.includes(code) };
  console.log(JSON.stringify(result));
  if (!message || !result.subjectMatch || !result.bodyContainsTestOtp) process.exitCode = 1;
} finally {
  await closeQueues();
}
