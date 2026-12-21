import { notificationEmailQueue } from "../queues/emailQueues.js";

function addWithTimeout(queue, name, data, options) {
  let timer;
  return Promise.race([
    queue.add(name, data, options),
    new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("Email queue did not confirm within 8 seconds")), 8000); }),
  ]).finally(() => clearTimeout(timer));
}

export async function enqueueDonationNotification(donation, event) {
  try {
    await addWithTimeout(notificationEmailQueue, "donation-status", {
      eventId: event.eventId,
      donationId: String(donation._id),
      email: event.recipient,
      name: donation.name,
      eventType: event.eventType,
      donation: {
        _id: String(donation._id),
        foodname: donation.foodname,
        status: event.status || donation.status,
        district: donation.district,
      },
    }, { jobId: `notification-${event.eventId}`, priority: 10 });
    return true;
  } catch (error) {
    console.error(JSON.stringify({ level: "error", event: "donation_notification_enqueue_failed", eventId: event.eventId, errorName: error?.name || "Error" }));
    return false;
  }
}
