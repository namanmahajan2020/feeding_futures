// routes/feedback.js

import express from "express";
import Feedback from "../models/feedback.js";
import { z } from "zod";
import { validateBody } from "../middleware/validation.js";

const router = express.Router();

// @route   POST /api/feedback
// @desc    Submit feedback
router.post("/", validateBody(z.object({ name: z.string().trim().min(1).max(100), email: z.string().trim().email().max(254), message: z.string().trim().min(1).max(3000) })), async (req, res) => {
  const { name, email, message } = req.body;

  try {
    const newFeedback = new Feedback({ name, email, message });
    await newFeedback.save();
    res.status(201).json({ message: "Feedback saved successfully" });
  } catch (error) {
    console.error("Error saving feedback:", error);
    res.status(500).json({ message: "Failed to save feedback" });
  }
});

export default router;
