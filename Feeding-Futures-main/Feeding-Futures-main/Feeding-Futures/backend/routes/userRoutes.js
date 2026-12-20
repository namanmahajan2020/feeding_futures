import express from "express";
import bcrypt from "bcryptjs";
import User from "../models/User.js";
import { signToken } from "../middleware/auth.js";
import { loginSchema, signupSchema, validateBody } from "../middleware/validation.js";

const router = express.Router();

// SIGNUP
router.post("/signup", validateBody(signupSchema), async (req, res) => {
  const { name, email, password, gender, location } = req.body;

  try {
    const existingUser = await User.findOne({ email });
    if (existingUser) {
      return res.status(400).json({ message: "Email already exists" });
    }

    const user = new User({ name, email, password, gender, location });
    await user.save();

    res.status(201).json({
      message: "Signup successful",
      token: signToken({ id: user._id, email: user.email, role: "user" }),
      user: {
        name: user.name,
        email: user.email,
        gender: user.gender,
        location: user.location,
        createdAt: user.createdAt,
      },
    });
  } catch (err) {
    if (err?.code === 11000) return res.status(409).json({ message: "Email already exists" });
    console.error("Signup error:", err);
    res.status(500).json({ message: "Server error" });
  }
});

// LOGIN
router.post("/login", validateBody(loginSchema), async (req, res) => {
  const { email, password } = req.body;

  try {
    const user = await User.findOne({ email });
    if (!user) return res.status(401).json({ message: "Invalid email or password" });

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) return res.status(401).json({ message: "Invalid email or password" });

    res.status(200).json({
      message: "Login successful",
      token: signToken({ id: user._id, email: user.email, role: "user" }),
      userId: String(user._id),
      user: {
        name: user.name,
        email: user.email,
        gender: user.gender,
        location: user.location,
        createdAt: user.createdAt,
      },
    });
  } catch (err) {
    console.error("Login error:", err);
    res.status(500).json({ message: "Server error" });
  }
});

export default router;
