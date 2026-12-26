
import { spawn } from "node:child_process";

const processes = [];

function startProcess(name, args) {
  const child = spawn(process.execPath, args, {
    stdio: "inherit",
    env: process.env,
  });

  processes.push({ name, child });

  child.on("error", (error) => {
    console.error(`[${name}] failed to start:`, error);
    shutdown(1);
  });

  child.on("exit", (code, signal) => {
    if (!shuttingDown) {
      console.error(
        `[${name}] exited unexpectedly. Code: ${code}, signal: ${signal}`
      );
      shutdown(code || 1);
    }
  });

  return child;
}

let shuttingDown = false;

async function shutdown(exitCode = 0) {
  if (shuttingDown) return;
  shuttingDown = true;

  console.log("Shutting down API and email worker...");

  for (const { child } of processes) {
    if (child.exitCode === null && !child.killed) {
      child.kill("SIGTERM");
    }
  }

  const forceKillTimer = setTimeout(() => {
    for (const { child } of processes) {
      if (child.exitCode === null && !child.killed) {
        child.kill("SIGKILL");
      }
    }
  }, 10000);

  forceKillTimer.unref();

  await Promise.all(
    processes.map(
      ({ child }) =>
        new Promise((resolve) => {
          if (child.exitCode !== null || child.signalCode !== null) {
            resolve();
          } else {
            child.once("exit", resolve);
          }
        })
    )
  );

  clearTimeout(forceKillTimer);
  process.exit(exitCode);
}

process.once("SIGTERM", () => shutdown(0));
process.once("SIGINT", () => shutdown(0));

startProcess("API", ["server.js"]);
startProcess("Email Worker", ["workers/emailWorker.js"]);
