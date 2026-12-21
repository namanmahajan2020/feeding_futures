const apps = [
  { name: "user", port: Number(process.env.USER_TEST_PORT || 18081), route: "/" },
  { name: "admin", port: Number(process.env.ADMIN_TEST_PORT || 18082), route: "/dashboard" },
  { name: "delivery", port: Number(process.env.DELIVERY_TEST_PORT || 18083), route: "/orders" },
];

let failed = false;
for (const app of apps) {
  const base = `http://127.0.0.1:${app.port}`;
  const response = await fetch(`${base}${app.route}`);
  const html = await response.text();
  const match = html.match(/(?:src|href)="([^"]*\/assets\/[^"]+)"/);
  const htmlCache = response.headers.get("cache-control");
  if (!match) {
    console.error(`${app.name}: HTML did not reference a generated /assets file`);
    failed = true;
    continue;
  }

  const asset = await fetch(new URL(match[1], base));
  const assetCache = asset.headers.get("cache-control");
  console.log(`${app.name}: HTML ${response.status} (${htmlCache}); asset ${asset.status} (${assetCache})`);
  if (response.status !== 200 || htmlCache !== "no-cache" || asset.status !== 200 || assetCache !== "public, max-age=31536000, immutable") failed = true;
}

if (failed) process.exitCode = 1;
