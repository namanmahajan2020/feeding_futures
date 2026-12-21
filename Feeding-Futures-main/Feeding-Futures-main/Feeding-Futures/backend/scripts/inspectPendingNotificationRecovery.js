import "dotenv/config";
import mongoose from "mongoose";
import FoodDonation from "../models/foodDonation.js";

if (!process.env.MONGO_URI) throw new Error("MONGO_URI is required for the read-only notification recovery inspection");

try {
  await mongoose.connect(process.env.MONGO_URI, { readPreference: "primary" });
  const [pendingDonationCount, eventGroups] = await Promise.all([
    FoodDonation.countDocuments({ "notificationEvents.state": "pending" }).maxTimeMS(15_000),
    FoodDonation.aggregate([
      { $unwind: "$notificationEvents" },
      { $match: { "notificationEvents.state": "pending" } },
      {
        $group: {
          _id: "$notificationEvents.eventType",
          eventCount: { $sum: 1 },
          oldestCreatedAt: { $min: "$notificationEvents.createdAt" },
          olderThanFiveMinutes: {
            $sum: { $cond: [{ $lt: ["$notificationEvents.createdAt", new Date(Date.now() - 5 * 60_000)] }, 1, 0] },
          },
          olderThanOneDay: {
            $sum: { $cond: [{ $lt: ["$notificationEvents.createdAt", new Date(Date.now() - 24 * 60 * 60_000)] }, 1, 0] },
          },
        },
      },
      { $sort: { _id: 1 } },
    ]).option({ maxTimeMS: 15_000 }),
  ]);

  const eventTypes = eventGroups.map(({ _id, eventCount, oldestCreatedAt, olderThanFiveMinutes, olderThanOneDay }) => ({
    eventType: _id,
    count: eventCount,
    oldestAgeMinutes: oldestCreatedAt ? Math.max(0, Math.round((Date.now() - new Date(oldestCreatedAt).getTime()) / 60_000)) : null,
    olderThanFiveMinutes,
    olderThanOneDay,
  }));
  console.log(JSON.stringify({ pendingDonationCount, pendingEventCount: eventGroups.reduce((total, item) => total + item.eventCount, 0), eventTypes }));
} finally {
  await mongoose.disconnect().catch(() => undefined);
}
