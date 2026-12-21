import "dotenv/config";
import { randomInt, randomUUID } from "node:crypto";
import { otpEmailQueue, closeQueues } from "../queues/emailQueues.js";
import { encryptOtp } from "../utils/otpCrypto.js";

const prefix = process.env.EMAIL_QUEUE_PREFIX || "";
if (!/^phase11-fail-[a-z0-9-]+-$/.test(prefix)) throw new Error("Set EMAIL_QUEUE_PREFIX to a unique phase11-fail-...- value");
const id = `phase11-retry-${randomUUID()}`;

try {
  await otpEmailQueue.add("send-otp", {
    email: `ff-retry-${randomUUID()}@feeding-futures.test`,
    name: "Worker Retry Check",
    encryptedOtp: encryptOtp(String(randomInt(100_000, 1_000_000))),
    purpose: "email-verification",
    requestId: id,
  }, { jobId: id });

  let state = "waiting";
  let attemptsMade = 0;
  for (let attempt = 0; attempt < 70; attempt += 1) {
    const currentJob = await otpEmailQueue.getJob(id);
    if (!currentJob) throw new Error("Retry verification job disappeared from Redis");
    state = await currentJob.getState();
    attemptsMade = currentJob.attemptsMade;
    if (state === "failed" || state === "completed") break;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  const result = { finalState: state, attemptsMade, retriesObserved: state === "failed" && attemptsMade >= 4, queuePrefix: prefix };
  console.log(JSON.stringify(result));
  if (!result.retriesObserved) process.exitCode = 1;
} finally {
  await closeQueues();
}
