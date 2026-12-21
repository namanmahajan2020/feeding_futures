import multer from "multer";
import { fileTypeFromBuffer } from "file-type";
import sharp from "sharp";

const allowed = new Set(["image/jpeg", "image/png", "image/webp"]);
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1 } });

export const receiveImage = (req, res, next) => upload.single("image")(req, res, (error) => {
  if (error instanceof multer.MulterError) {
    return res.status(error.code === "LIMIT_FILE_SIZE" ? 413 : 400).json({ message: error.code === "LIMIT_FILE_SIZE" ? "Image must be 5 MB or smaller" : "Upload one image at a time" });
  }
  if (error) return res.status(400).json({ message: "Image upload could not be read" });
  next();
});

export async function validateImage(req, res, next) {
  if (!req.file?.buffer) return res.status(400).json({ message: "Choose an image to upload" });
  try {
    const signature = await fileTypeFromBuffer(req.file.buffer);
    if (!signature || !allowed.has(signature.mime) || signature.mime !== req.file.mimetype) {
      return res.status(415).json({ message: "Only JPEG, PNG, and WebP images are supported" });
    }
    const metadata = await sharp(req.file.buffer, { limitInputPixels: 25_000_000, failOn: "error" }).metadata();
    if (!metadata.width || !metadata.height || metadata.width > 6000 || metadata.height > 6000 || metadata.width * metadata.height > 25_000_000) {
      return res.status(400).json({ message: "Image dimensions are too large" });
    }
    return next();
  } catch {
    return res.status(415).json({ message: "The uploaded file is not a valid supported image" });
  }
}
