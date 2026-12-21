import jwt from "jsonwebtoken";
import User from "../models/User.js";

export function signToken({ id, email, role }) {
  if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
    throw new Error("JWT_SECRET must be configured with at least 32 characters");
  }
  return jwt.sign({ sub: String(id), email, role }, process.env.JWT_SECRET, {
    expiresIn: "8h",
    issuer: "feeding-futures-api",
    audience: "feeding-futures-apps",
  });
}

export function requireAuth(...roles) {
  return async (req, res, next) => {
    const header = req.get("authorization") || "";
    const token = header.startsWith("Bearer ") ? header.slice(7) : null;
    if (!token) return res.status(401).json({ message: "Authentication required" });
    try {
      req.auth = jwt.verify(token, process.env.JWT_SECRET, {
        issuer: "feeding-futures-api",
        audience: "feeding-futures-apps",
      });
    } catch {
      return res.status(401).json({ message: "Session is invalid or expired" });
    }
    if (roles.length && !roles.includes(req.auth.role)) {
      return res.status(403).json({ message: "You do not have permission to do that" });
    }
    if (req.auth.role === "user") {
      try {
        const user = await User.findById(req.auth.sub).select("emailVerified").lean();
        if (!user?.emailVerified) return res.status(403).json({ message: "Verify your email before using this feature" });
      } catch (error) {
        return next(error);
      }
    }
    return next();
  };
}
