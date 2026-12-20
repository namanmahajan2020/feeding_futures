import { z } from "zod";

export function validateBody(schema) {
  return (req, res, next) => {
    const result = schema.safeParse(req.body);
    if (!result.success) {
      return res.status(400).json({ message: "Invalid request", errors: result.error.issues.map((issue) => ({ field: issue.path.join("."), message: issue.message })) });
    }
    req.body = result.data;
    return next();
  };
}

export const loginSchema = z.object({ email: z.string().trim().email().max(254), password: z.string().min(1).max(128) });
export const signupSchema = loginSchema.extend({ name: z.string().trim().min(1).max(100), gender: z.string().trim().min(1).max(40), location: z.string().trim().min(1).max(120) });
export const donationSchema = z.object({
  foodname: z.string().trim().min(1).max(120), meal: z.enum(["veg", "Non-veg"]),
  category: z.enum(["raw-food", "cooked-food", "packed-food"]), quantity: z.string().trim().min(1).max(80),
  phoneno: z.string().trim().min(7).max(30), district: z.string().trim().min(1).max(120),
  address: z.string().trim().min(1).max(500), name: z.string().trim().min(1).max(100),
});
