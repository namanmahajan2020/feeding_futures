export const WORKER_HEARTBEAT_TTL_SECONDS = 90;
export const WORKER_HEARTBEAT_INTERVAL_MS = 30_000;

export function getEmailQueueConfig(prefix = "") {
  const safePrefix = String(prefix).trim();
  if (safePrefix && !/^[a-zA-Z0-9:_-]+$/.test(safePrefix)) {
    throw new Error("Email queue prefix may contain only letters, numbers, colon, underscore, and hyphen");
  }
  return {
    queueNames: Object.freeze({
      otp: `${safePrefix}otp-email-queue`,
      notifications: `${safePrefix}notification-email-queue`,
    }),
    heartbeatKey: safePrefix ? `${safePrefix}feeding-futures:worker:email:heartbeat` : "feeding-futures:worker:email:heartbeat",
  };
}

export function assessWorkerHeartbeat(rawHeartbeat, now = Date.now(), expectedQueueNames = getEmailQueueConfig().queueNames) {
  let heartbeat;
  try {
    heartbeat = typeof rawHeartbeat === "string" ? JSON.parse(rawHeartbeat) : rawHeartbeat;
  } catch {
    heartbeat = null;
  }

  const timestamp = Date.parse(heartbeat?.at || "");
  const ageMs = Number.isFinite(timestamp) ? now - timestamp : Infinity;
  const queuesMatch = heartbeat?.queueNames?.otp === expectedQueueNames.otp
    && heartbeat?.queueNames?.notifications === expectedQueueNames.notifications;
  const workerActive = Boolean(
    heartbeat?.workerId
    && heartbeat?.redisReady === true
    && heartbeat?.queuesReady === true
    && queuesMatch
    && ageMs >= -5_000
    && ageMs <= WORKER_HEARTBEAT_TTL_SECONDS * 1_000
  );

  return {
    workerActive,
    smtpReady: workerActive && heartbeat.smtpReady === true,
    emailDeliveryReady: workerActive && heartbeat.smtpReady === true,
    heartbeatAgeMs: workerActive ? Math.max(0, ageMs) : null,
  };
}
