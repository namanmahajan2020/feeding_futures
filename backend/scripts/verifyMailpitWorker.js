import "dotenv/config";
import { randomInt, randomUUID } from "node:crypto";
import { otpEmailQueue, closeQueues } from "../queues/emailQueues.js";
import { encryptOtp } from "../utils/otpCrypto.js";

const prefix = process.env.EMAIL_QUEUE_PREFIX || "";
const mailpitApiUrl = process.env.MAILPIT_API_URL;
if (!/^phase11-test-[a-z0-9-]+-$/.test(prefix)) throw new Error("Set EMAIL_QUEUE_PREFIX to a unique phase11-test-...- value");
if (!mailpitApiUrl) throw new Error("MAILPIT_API_URL must point to the development Mailpit API");
const recipient = `ff-worker-${randomUUID()}@feeding-futures.test`;
const code = String(randomInt(100_000, 1_000_000));
const jobId = `phase11-mailpit-${randomUUID()}`;

try {
  await otpEmailQueue.add("send-otp", {
    email: recipient,
    name: "Worker Integration",
    encryptedOtp: encryptOtp(code),
    purpose: "email-verification",
    requestId: jobId,
  }, { jobId });

  let summary;
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const response = await fetch(`${mailpitApiUrl.replace(/\/$/, "")}/messages`);
    if (!response.ok) throw new Error(`Mailpit API returned HTTP ${response.status}`);
    const payload = await response.json();
    const messages = payload.messages || payload;
    summary = Array.isArray(messages) ? messages.find((item) => JSON.stringify(item).includes(recipient)) : undefined;
    if (summary) break;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }

  let detail;
  if (summary?.ID || summary?.Id || summary?.id) {
    const id = summary.ID || summary.Id || summary.id;
    const response = await fetch(`${mailpitApiUrl.replace(/\/$/, "")}/message/${encodeURIComponent(id)}`);
    if (!response.ok) throw new Error(`Mailpit message API returned HTTP ${response.status}`);
    detail = await response.json();
  }
  const body = `${detail?.Text || detail?.text || ""}\n${detail?.HTML || detail?.html || ""}`;
  const result = {
    delivered: Boolean(summary),
    recipientMatch: JSON.stringify(summary || {}).includes(recipient),
    subjectMatch: String(detail?.Subject || detail?.subject || summary?.Subject || "").includes("Verify your email | Feeding Futures"),
    bodyContainsGeneratedOtp: body.includes(code),
    isolatedQueuePrefix: prefix,
  };
  console.log(JSON.stringify(result));
  if (Object.entries(result).some(([key, value]) => key !== "isolatedQueuePrefix" && value !== true)) process.exitCode = 1;
} finally {
  await closeQueues();
}
