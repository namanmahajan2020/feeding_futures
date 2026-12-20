import express from "express";
import mongoose from "mongoose";
import cors from "cors";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import dotenv from "dotenv";

import userRoutes from "./routes/userRoutes.js";
import feedbackRoutes from "./routes/feedbackRoutes.js";
import foodDonationRoutes from "./routes/foodDonationRoutes.js";
import adminRoutes from "./routes/adminRoutes.js";
import deliveryRoutes from "./routes/deliveryRoutes.js";

dotenv.config();

const app = express();
app.set("trust proxy", Number(process.env.TRUST_PROXY_HOPS || 1));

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
        console.log("MongoDB connected");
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
  credentials: false,
  optionsSuccessStatus: 204,
};

app.disable("x-powered-by");
app.use(helmet());
app.use(cors(corsOptions));
app.use(express.json({ limit: "32kb" }));

const makeLimiter = (windowMs, limit, message) => rateLimit({
  windowMs,
  limit,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { message },
});

const apiLimiter = makeLimiter(15 * 60 * 1000, 300, "Too many requests. Please try again shortly.");
const authLimiter = makeLimiter(15 * 60 * 1000, 10, "Too many sign-in attempts. Try again later.");
const donationLimiter = makeLimiter(60 * 60 * 1000, 10, "Too many donations submitted. Please try again later.");
const feedbackLimiter = makeLimiter(15 * 60 * 1000, 10, "Too many feedback submissions. Please try again later.");
app.use("/api", apiLimiter);
app.use(["/api/users/login", "/api/users/signup", "/api/delivery/login", "/api/delivery/signup", "/api/admin/login"], authLimiter);
app.post("/api/food-donation", donationLimiter);
app.post("/api/feedback", feedbackLimiter);

app.use(async (req, res, next) => {
  try {
    await connectDb();
    return next();
  } catch (error) {
    console.error("MongoDB connection error:", error);
    return res.status(500).json({ message: "Database connection failed" });
  }
});

app.use("/api/users", userRoutes);
app.use("/api/feedback", feedbackRoutes);
app.use("/api/food-donation", foodDonationRoutes);
app.use("/api/admin", adminRoutes);
app.use("/api/delivery", deliveryRoutes);

app.get("/", (req, res) => {
  res.send("Feeding Futures backend is running.");
});

app.use((error, _req, res, _next) => {
  if (error?.type === "entity.too.large") return res.status(413).json({ message: "Request body is too large" });
  if (error?.message === "Not allowed by CORS") return res.status(403).json({ message: "Origin is not allowed" });
  console.error("Unhandled request error:", error);
  return res.status(500).json({ message: "Internal server error" });
});

const PORT = process.env.PORT || 5000;

if (process.env.VERCEL !== "1") {
  app.listen(PORT, () => {
    console.log(`Server running at http://localhost:${PORT}`);
  });
}

export default app;
