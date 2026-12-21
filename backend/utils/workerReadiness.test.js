import test from "node:test";
import assert from "node:assert/strict";
import { assessWorkerHeartbeat, getEmailQueueConfig } from "./workerReadiness.js";

const now = Date.parse("2026-12-21T10:00:00.000Z");
const readyHeartbeat = {
  workerId: "test-worker",
  at: new Date(now).toISOString(),
  redisReady: true,
  queuesReady: true,
  smtpReady: true,
  queueNames: getEmailQueueConfig().queueNames,
};

test("default and isolated email queue names are deterministic", () => {
  assert.deepEqual(getEmailQueueConfig().queueNames, {
    otp: "otp-email-queue",
    notifications: "notification-email-queue",
  });
  assert.equal(getEmailQueueConfig("phase-test-").queueNames.otp, "phase-test-otp-email-queue");
  assert.throws(() => getEmailQueueConfig("bad prefix"), /queue prefix/);
});

test("worker readiness requires a recent Redis-ready worker with matching queues", () => {
  assert.equal(assessWorkerHeartbeat(JSON.stringify(readyHeartbeat), now).workerActive, true);
  assert.equal(assessWorkerHeartbeat(null, now).workerActive, false);
  assert.equal(assessWorkerHeartbeat("not-json", now).workerActive, false);
  assert.equal(assessWorkerHeartbeat(JSON.stringify({ ...readyHeartbeat, queuesReady: false }), now).workerActive, false);
  assert.equal(assessWorkerHeartbeat(JSON.stringify({ ...readyHeartbeat, redisReady: false }), now).workerActive, false);
  assert.equal(assessWorkerHeartbeat(JSON.stringify({ ...readyHeartbeat, queueNames: { otp: "wrong", notifications: "wrong" } }), now).workerActive, false);
  assert.equal(assessWorkerHeartbeat(JSON.stringify({ ...readyHeartbeat, at: new Date(now - 91_000).toISOString() }), now).workerActive, false);
});

test("SMTP degradation is separate from worker queue readiness", () => {
  const degraded = assessWorkerHeartbeat(JSON.stringify({ ...readyHeartbeat, smtpReady: false }), now);
  assert.equal(degraded.workerActive, true);
  assert.equal(degraded.smtpReady, false);
  assert.equal(degraded.emailDeliveryReady, false);
});

test("isolated worker health checks can validate their matching queue names", () => {
  const isolated = getEmailQueueConfig("phase-test-");
  const heartbeat = { ...readyHeartbeat, queueNames: isolated.queueNames };
  assert.equal(assessWorkerHeartbeat(JSON.stringify(heartbeat), now, isolated.queueNames).workerActive, true);
  assert.equal(assessWorkerHeartbeat(JSON.stringify(heartbeat), now).workerActive, false);
});
