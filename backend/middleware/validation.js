import { z } from "zod";

export function validateBody(schema) {
  return (req, res, next) => {
    const result = schema.safeParse(req.body);
    if (!result.success) {
      const errors = result.error.issues.map((issue) => ({ field: issue.path.join("."), message: issue.message }));
      return res.status(400).json({ message: errors[0]?.message || "Please check the submitted fields.", errors });
    }
    req.body = result.data;
    return next();
  };
}

export const loginSchema = z.object({ email: z.string().trim().email().max(254), password: z.string().min(1).max(128) });
const signupPasswordSchema = z.string().min(8, "Password must be at least 8 characters").refine((value) => Buffer.byteLength(value, "utf8") <= 72, "Password must be at most 72 UTF-8 bytes");
export const signupSchema = z.object({
  email: z.string().trim().email().max(254),
  password: signupPasswordSchema,
  name: z.string().trim().min(1).max(100),
  gender: z.string().trim().min(1).max(40),
  location: z.string().trim().min(1).max(120),
});
export const otpRequestSchema = z.object({ email: z.string().trim().email().max(254), purpose: z.enum(["email-verification", "login"]) });
export const otpVerifySchema = otpRequestSchema.extend({ otp: z.string().regex(/^\d{6}$/, "Enter the six-digit code") });
export const donationSchema = z.object({
  foodname: z.string().trim().min(1).max(120), meal: z.enum(["veg", "Non-veg"]),
  category: z.enum(["raw-food", "cooked-food", "packed-food"]), quantity: z.string().trim().min(1).max(80),
  phoneno: z.string().trim().min(7).max(30), district: z.string().trim().min(1).max(120),
  address: z.string().trim().min(1).max(500), name: z.string().trim().min(1).max(100),
});
export const donationStatusSchema = z.object({ status: z.enum(["Processing", "Collected"]) });
export const ratingSchema = z.object({ rating: z.coerce.number().int().min(1).max(5) });
