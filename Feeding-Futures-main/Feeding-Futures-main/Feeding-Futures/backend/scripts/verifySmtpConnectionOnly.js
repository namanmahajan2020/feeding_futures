import "dotenv/config";
import { verifyEmailTransport } from "../services/email.js";

try {
  await verifyEmailTransport();
  console.log(JSON.stringify({ connection: "verified", authentication: "verified", messageSent: false }));
} catch (error) {
  console.error(JSON.stringify({ connection: "failed", authentication: "not verified", messageSent: false, errorName: error?.name || "Error" }));
  process.exitCode = 1;
}
