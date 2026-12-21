import "dotenv/config";
import { sendEmail, verifyEmailTransport } from "../services/email.js";

const recipient = process.env.SMTP_TEST_RECIPIENT?.trim();
if (!recipient) {
  console.error("Set SMTP_TEST_RECIPIENT to an explicitly authorized mailbox; no email was sent.");
  process.exitCode = 2;
} else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)) {
  console.error("SMTP_TEST_RECIPIENT is not a valid email address; no email was sent.");
  process.exitCode = 2;
} else {
  try {
    await verifyEmailTransport();
    console.log(JSON.stringify({ stage: "smtp-connection-and-authentication", verified: true }));
    const result = await sendEmail({
      to: recipient,
      subject: "Feeding Futures SMTP configuration check",
      text: "This single message was sent as an explicitly requested SMTP configuration check.",
    });
    const acceptedCount = Array.isArray(result.accepted) ? result.accepted.length : 0;
    const rejectedCount = Array.isArray(result.rejected) ? result.rejected.length : 0;
    console.log(JSON.stringify({ stage: "smtp-message-acceptance", acceptedCount, rejectedCount, messageIdPresent: Boolean(result.messageId) }));
    if (acceptedCount !== 1 || rejectedCount !== 0) process.exitCode = 1;
  } catch (error) {
    console.error(JSON.stringify({ stage: "smtp-test-failed", errorName: error?.name || "Error" }));
    process.exitCode = 1;
  }
}
