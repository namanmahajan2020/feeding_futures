import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";

export function generateOtp() { return String(randomInt(100000, 1000000)); }

export function hashOtp(value) {
  if (!process.env.OTP_HASH_SECRET || process.env.OTP_HASH_SECRET.length < 32) throw new Error("OTP_HASH_SECRET must be configured with at least 32 characters");
  return createHmac("sha256", process.env.OTP_HASH_SECRET).update(value).digest("hex");
}

export function encryptOtp(value) {
  const key = createHash("sha256").update(process.env.OTP_HASH_SECRET || "").digest();
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return { ciphertext: ciphertext.toString("base64url"), iv: iv.toString("base64url"), tag: cipher.getAuthTag().toString("base64url") };
}

export function decryptOtp(encrypted) {
  const key = createHash("sha256").update(process.env.OTP_HASH_SECRET || "").digest();
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(encrypted.iv, "base64url"));
  decipher.setAuthTag(Buffer.from(encrypted.tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(encrypted.ciphertext, "base64url")), decipher.final()]).toString("utf8");
}

export function matchesOtp(candidate, stored) {
  const candidateBuffer = Buffer.from(hashOtp(candidate), "hex");
  const storedBuffer = Buffer.from(stored || "", "hex");
  return candidateBuffer.length === storedBuffer.length && timingSafeEqual(candidateBuffer, storedBuffer);
}
