import "dotenv/config";
import { closeQueues, notificationEmailQueue, otpEmailQueue, QUEUE_NAMES } from "../queues/emailQueues.js";

const states = ["waiting", "active", "delayed", "failed", "completed"];
const sampleLimitPerState = 200;

function classifyJob(name) {
  if (name === "send-otp") return "OTP";
  if (name === "welcome-confirmation") return "registration-confirmation";
  return "donation-or-order-notification";
}

async function inspectQueue(kind, queue) {
  const counts = await queue.getJobCounts(...states);
  const jobsByTypeInSample = {};
  const ageMinutesByState = {};

  for (const state of states) {
    const count = Number(counts[state] || 0);
    if (!count) continue;

    const jobs = await queue.getJobs([state], 0, Math.min(count - 1, sampleLimitPerState - 1), false);
    for (const job of jobs) {
      const type = classifyJob(job.name);
      jobsByTypeInSample[type] = (jobsByTypeInSample[type] || 0) + 1;
      const ageMinutes = Math.max(0, Math.round((Date.now() - Number(job.timestamp || Date.now())) / 60_000));
      ageMinutesByState[state] ||= { sampled: 0, oldestMinutes: 0 };
      ageMinutesByState[state].sampled += 1;
      ageMinutesByState[state].oldestMinutes = Math.max(ageMinutesByState[state].oldestMinutes, ageMinutes);
    }
  }

  return { queue: QUEUE_NAMES[kind], counts, jobsByTypeInSample, ageMinutesByState, sampleLimitPerState };
}

try {
  const report = await Promise.all([
    inspectQueue("otp", otpEmailQueue),
    inspectQueue("notifications", notificationEmailQueue),
  ]);
  console.log(JSON.stringify(report));
} finally {
  await closeQueues();
}
