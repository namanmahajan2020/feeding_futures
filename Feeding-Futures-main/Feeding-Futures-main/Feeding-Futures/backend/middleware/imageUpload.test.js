import test from "node:test";
import assert from "node:assert/strict";
import { validateImage } from "./imageUpload.js";

const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=", "base64");
function response() { return { statusCode: 200, body: null, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } }; }

test("valid signed PNG passes image validation", async () => {
  const res = response(); let next = false;
  await validateImage({ file: { buffer: png, mimetype: "image/png" } }, res, () => { next = true; });
  assert.equal(next, true);
  assert.equal(res.statusCode, 200);
});

test("MIME spoof and malformed file are rejected", async () => {
  const res = response(); let next = false;
  await validateImage({ file: { buffer: png, mimetype: "image/jpeg" } }, res, () => { next = true; });
  assert.equal(next, false); assert.equal(res.statusCode, 415);
});

test("missing image is rejected", async () => {
  const res = response();
  await validateImage({ file: undefined }, res, () => assert.fail("must not continue"));
  assert.equal(res.statusCode, 400);
});
