import "dotenv/config";
import express from "express";
import mongoose from "mongoose";
import cors from "cors";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import { RedisStore } from "rate-limit-redis";
import { createHash, randomUUID } from "node:crypto";
import { createRateLimitRedisConnection } from "./config/redis.js";
import { closeQueues, notificationEmailQueue, otpEmailQueue } from "./queues/emailQueues.js";
import { createRedisJsonCache, invalidateRedisJsonCache } from "./middleware/redisJsonCache.js";

import userRoutes from "./routes/userRoutes.js";
import feedbackRoutes from "./routes/feedbackRoutes.js";
import foodDonationRoutes from "./routes/foodDonationRoutes.js";
import adminRoutes from "./routes/adminRoutes.js";
import deliveryRoutes from "./routes/deliveryRoutes.js";

const app = express();
app.set("trust proxy", Number(process.env.TRUST_PROXY_HOPS || 1));
const rateLimitRedis = createRateLimitRedisConnection();

app.use((req, res, next) => {
  req.requestId = randomUUID();
  res.setHeader("X-Request-ID", req.requestId);
  if (process.env.API_INSTANCE_ID) {
    res.setHeader("X-API-Instance", process.env.API_INSTANCE_ID);
  }
  const startedAt = Date.now();
  res.on("finish", () => {
    const entry = {
      level: res.statusCode >= 500 ? "error" : "info",
      event: "http_request",
      requestId: req.requestId,
      ...(process.env.API_INSTANCE_ID ? { instanceId: process.env.API_INSTANCE_ID } : {}),
      method: req.method,
      path: req.path,
      status: res.statusCode,
      durationMs: Date.now() - startedAt,
    };
    console.log(JSON.stringify(entry));
    if (res.statusCode >= 200 && res.statusCode < 300 && !["GET", "HEAD", "OPTIONS"].includes(req.method)) {
      const path = req.path;
      const namespaces = path === "/api/users/signup" ? ["admin-users", "admin-summary"]
        : path === "/api/delivery/signup" ? ["admin-delivery-partners"]
          : path === "/api/feedback" ? ["admin-feedback", "admin-summary"]
            : path === "/api/food-donation" || path.startsWith("/api/food-donation/") ? ["admin-donations", "admin-summary"]
              : [];
      for (const namespace of namespaces) {
        void invalidateRedisJsonCache({ redis: rateLimitRedis, namespace });
      }
    }
  });
  next();
});

const DEFAULT_ALLOWED_ORIGINS = [
  "http://localhost:5173",
  "http://localhost:5174",
  "http://localhost:5175",
];

const configuredOrigins = (
  process.env.FRONTEND_URLS ||
  process.env.FRONTEND_URL ||
  ""
)
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

const originAllowlist = new Set(
  configuredOrigins.length ? configuredOrigins : DEFAULT_ALLOWED_ORIGINS
);

const globalForMongoose = globalThis;
const mongooseCache = globalForMongoose.__feedingFuturesMongoose ?? {
  connection: null,
  promise: null,
};

globalForMongoose.__feedingFuturesMongoose = mongooseCache;

const connectDb = async () => {
  if (mongooseCache.connection && mongoose.connection.readyState === 1) {
    return mongooseCache.connection;
  }

  if (!process.env.MONGO_URI) {
    throw new Error("MONGO_URI is not configured");
  }

  if (!mongooseCache.promise) {
    mongooseCache.promise = mongoose
      .connect(process.env.MONGO_URI)
      .then((mongooseInstance) => {
        console.log(JSON.stringify({ level: "info", event: "database_connected" }));
        return mongooseInstance;
      })
      .catch((error) => {
        mongooseCache.promise = null;
        throw error;
      });
  }

  mongooseCache.connection = await mongooseCache.promise;
  return mongooseCache.connection;
};

const allowVercelPreviewOrigins = process.env.ALLOW_VERCEL_PREVIEWS === "true";

const isAllowedOrigin = (origin) => {
  if (!origin) {
    return true;
  }

  if (originAllowlist.has(origin)) {
    return true;
  }

  if (!allowVercelPreviewOrigins) {
    return false;
  }

  try {
    const { protocol, hostname } = new URL(origin);
    return protocol === "https:" && hostname.endsWith(".vercel.app");
  } catch {
    return false;
  }
};

const corsOptions = {
  origin: (origin, callback) => {
    if (isAllowedOrigin(origin)) {
      return callback(null, true);
    }

    return callback(new Error("Not allowed by CORS"));
  },
  methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization", "Idempotency-Key"],
  exposedHeaders: ["X-Total-Count", "X-Page", "X-Page-Size", "X-Request-ID", "X-API-Instance", "X-Data-Cache"],
  credentials: false,
  optionsSuccessStatus: 204,
};

app.disable("x-powered-by");
app.use(helmet());
app.use(cors(corsOptions));
app.use(express.json({ limit: "32kb" }));

const makeLimiter = (windowMs, limit, message, prefix, keyGenerator) => rateLimit({
  windowMs,
  limit,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { message },
  passOnStoreError: false,
  ...(keyGenerator ? { keyGenerator } : {}),
  store: new RedisStore({
    prefix: `feeding-futures:${prefix}:`,
    sendCommand: (command, ...args) => rateLimitRedis.call(command, ...args),
  }),
});

const apiLimiter = makeLimiter(15 * 60 * 1000, 300, "Too many requests. Please try again shortly.", "api");
const authLimiter = makeLimiter(15 * 60 * 1000, 10, "Too many sign-in attempts. Try again later.", "auth");
const donationLimiter = makeLimiter(60 * 60 * 1000, 10, "Too many donations submitted. Please try again later.", "donation");
const feedbackLimiter = makeLimiter(15 * 60 * 1000, 10, "Too many feedback submissions. Please try again later.", "feedback");
const accountKey = (req) => `account:${createHash("sha256").update(String(req.body?.email || "unknown").trim().toLowerCase()).digest("hex")}`;
const otpIssueLimiter = makeLimiter(15 * 60 * 1000, 5, "Too many code requests. Please wait before trying again.", "otp-issue", accountKey);
const otpVerifyLimiter = makeLimiter(15 * 60 * 1000, 10, "Too many code attempts. Please try again later.", "otp-verify", accountKey);
app.use("/api", apiLimiter);
app.use(["/api/users/login", "/api/users/signup", "/api/delivery/login", "/api/delivery/signup", "/api/admin/login"], authLimiter);
app.use(["/api/users/signup", "/api/users/login", "/api/users/otp/resend"], otpIssueLimiter);
app.use("/api/users/otp/verify", otpVerifyLimiter);
app.post("/api/food-donation", donationLimiter);
app.post("/api/feedback", feedbackLimiter);

app.get("/health/live", (_req, res) => res.status(200).json({ status: "alive" }));

app.use(async (req, res, next) => {
  try {
    await connectDb();
    return next();
  } catch (error) {
    console.error(JSON.stringify({ level: "error", event: "database_connection_failed", requestId: req.requestId, errorName: error?.name || "Error" }));
    return res.status(503).json({ message: "Service temporarily unavailable", requestId: req.requestId });
  }
});

app.get("/health/ready", async (_req, res) => {
  const databaseReady = mongoose.connection.readyState === 1;
  const redisReady = await rateLimitRedis.ping().then(() => true).catch(() => false);
  const ready = databaseReady && redisReady;
  return res.status(ready ? 200 : 503).json({ status: ready ? "ready" : "not_ready", checks: { database: databaseReady, redis: redisReady } });
});

app.get("/health/worker", async (_req, res) => {
  try {
    const rawHeartbeat = await rateLimitRedis.get("feeding-futures:worker:email:heartbeat");
    const [otp, notifications] = await Promise.all([otpEmailQueue.getJobCounts(), notificationEmailQueue.getJobCounts()]);
    const heartbeat = rawHeartbeat ? JSON.parse(rawHeartbeat) : null;
    return res.json({ workerActive: Boolean(heartbeat), smtpReady: Boolean(heartbeat?.smtpReady), queues: { otp, notifications } });
  } catch {
    return res.status(503).json({ workerActive: false, message: "Worker status unavailable" });
  }
});

app.use("/api/users", userRoutes);
app.use("/api/feedback", feedbackRoutes);
app.use("/api/food-donation", foodDonationRoutes);
const adminCache = {
  summary: createRedisJsonCache({ redis: rateLimitRedis, namespace: "admin-summary", ttlSeconds: 10 }),
  users: createRedisJsonCache({ redis: rateLimitRedis, namespace: "admin-users", ttlSeconds: 10 }),
  deliveryPartners: createRedisJsonCache({ redis: rateLimitRedis, namespace: "admin-delivery-partners", ttlSeconds: 10 }),
  feedback: createRedisJsonCache({ redis: rateLimitRedis, namespace: "admin-feedback", ttlSeconds: 10 }),
  donations: createRedisJsonCache({ redis: rateLimitRedis, namespace: "admin-donations", ttlSeconds: 10 }),
};
app.use("/api/admin", (req, res, next) => {
  if (req.method !== "GET") return next();
  const path = req.originalUrl.split("?", 1)[0];
  if (path === "/api/admin/summary") return adminCache.summary(req, res, next);
  if (path === "/api/admin/users") return adminCache.users(req, res, next);
  if (path === "/api/admin/delivery-partners") return adminCache.deliveryPartners(req, res, next);
  if (path === "/api/admin/feedback") return adminCache.feedback(req, res, next);
  if (path === "/api/admin/donations") return adminCache.donations(req, res, next);
  return next();
}, adminRoutes);
app.use("/api/delivery", deliveryRoutes);

app.get("/", (req, res) => {
  res.send("Feeding Futures backend is running.");
});

app.use((req, res) => res.status(404).json({ message: "Route not found", requestId: req.requestId }));

app.use((error, req, res, _next) => {
  if (error?.type === "entity.too.large") return res.status(413).json({ message: "Request body is too large" });
  if (error?.message === "Not allowed by CORS") return res.status(403).json({ message: "Origin is not allowed" });
  console.error(JSON.stringify({ level: "error", event: "request_failed", requestId: req.requestId, errorName: error?.name || "Error" }));
  return res.status(500).json({ message: "Internal server error", requestId: req.requestId });
});

const PORT = process.env.PORT || 5000;

if (process.env.VERCEL !== "1") {
  const server = app.listen(PORT, () => {
    console.log(`Server running at http://localhost:${PORT}`);
  });
  const shutdown = async (signal) => {
    console.log(JSON.stringify({ level: "info", event: "api_shutdown", signal }));
    server.close();
    await Promise.allSettled([closeQueues(), rateLimitRedis.quit()]);
  };
  process.once("SIGINT", () => shutdown("SIGINT"));
  process.once("SIGTERM", () => shutdown("SIGTERM"));
}

export default app;
