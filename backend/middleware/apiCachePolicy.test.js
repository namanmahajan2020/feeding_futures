import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { noStoreApiResponse } from "./apiCachePolicy.js";

async function withServer(app, run) {
  const server = app.listen(0);
  try {
    await new Promise((resolve) => server.once("listening", resolve));
    await run(`http://127.0.0.1:${server.address().port}`);
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
}

test("API cache policy marks successful and error responses no-store", async () => {
  const app = express();
  app.use(["/api", "/health"], noStoreApiResponse);
  app.get("/api/public-read", (_req, res) => res.json({ ok: true }));
  app.get("/api/private-read", (_req, res) => res.status(401).json({ message: "Unauthorized" }));
  app.get("/health/ready", (_req, res) => res.json({ status: "ready" }));

  await withServer(app, async (origin) => {
    for (const [path, status] of [["/api/public-read", 200], ["/api/private-read", 401], ["/health/ready", 200]]) {
      const response = await fetch(`${origin}${path}`);
      assert.equal(response.status, status);
      assert.equal(response.headers.get("cache-control"), "no-store");
    }
  });
});

test("Redis-cached Admin response keeps the API no-store header", async () => {
  const app = express();
  app.use(["/api", "/health"], noStoreApiResponse);
  app.get("/api/admin/users", (_req, res) => {
    res.setHeader("X-Data-Cache", "HIT");
    res.json([{ id: "admin-user" }]);
  });

  await withServer(app, async (origin) => {
    const response = await fetch(`${origin}/api/admin/users`);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.equal(response.headers.get("x-data-cache"), "HIT");
    assert.deepEqual(await response.json(), [{ id: "admin-user" }]);
  });
});
