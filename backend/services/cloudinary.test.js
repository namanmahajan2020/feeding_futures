import test from "node:test";
import assert from "node:assert/strict";
import { Writable } from "node:stream";
import { createImageReplacement, uploadImage } from "./cloudinary.js";
import { v2 as cloudinary } from "cloudinary";

test("replacement removes old asset only after database update succeeds", async () => {
  const events = [];
  const replace = createImageReplacement({ upload: async () => { events.push("upload"); return { url: "secure-url", publicId: "new" }; }, remove: async (id) => events.push(`delete:${id}`) });
  const result = await replace({ buffer: Buffer.from("x"), folder: "test", previousPublicId: "old", update: async () => { events.push("database"); return { imageUrl: "secure-url" }; } });
  assert.deepEqual(events, ["upload", "database", "delete:old"]);
  assert.equal(result.uploaded.publicId, "new");
});

test("database update failure cleans the newly uploaded asset and preserves old asset", async () => {
  const events = [];
  const replace = createImageReplacement({ upload: async () => ({ url: "secure-url", publicId: "new" }), remove: async (id) => events.push(id) });
  await assert.rejects(replace({ buffer: Buffer.from("x"), folder: "test", previousPublicId: "old", update: async () => { throw new Error("db down"); } }), /db down/);
  assert.deepEqual(events, ["new"]);
});

test("Cloudinary upload failures stop before database update and return a safe gateway error", async () => {
  process.env.CLOUDINARY_CLOUD_NAME = "unit-test-cloud";
  process.env.CLOUDINARY_API_KEY = "unit-test-key";
  process.env.CLOUDINARY_API_SECRET = "unit-test-secret";
  const original = cloudinary.uploader.upload_stream;
  cloudinary.uploader.upload_stream = (_options, callback) => new Writable({ write(_chunk, _encoding, done) { done(); }, final(done) { callback(new Error("provider detail contains secrets")); done(); } });
  try {
    await assert.rejects(uploadImage(Buffer.from("image"), "test"), (error) => error.status === 502 && !error.message.includes("provider detail"));
  } finally { cloudinary.uploader.upload_stream = original; }
});

test("old asset cleanup failure does not roll back the successful replacement", async () => {
  const replace = createImageReplacement({ upload: async () => ({ url: "new-url", publicId: "new-id" }), remove: async () => { throw new Error("cleanup unavailable"); } });
  const result = await replace({ buffer: Buffer.from("x"), folder: "test", previousPublicId: "old-id", update: async () => ({ imageUrl: "new-url" }) });
  assert.equal(result.updated.imageUrl, "new-url");
});
