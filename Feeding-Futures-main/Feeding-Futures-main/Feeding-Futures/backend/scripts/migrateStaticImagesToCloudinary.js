import "dotenv/config";
import { createHash } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import https from "node:https";
import { fileURLToPath } from "node:url";
import { v2 as cloudinary } from "cloudinary";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(scriptDir, "../..");
const manifestPath = path.join(scriptDir, "cloudinary-static-manifest.json");
const apps = ["user", "admin", "delivery"];
const imageExtensions = new Set([".png", ".jpg", ".jpeg", ".webp", ".gif", ".svg", ".avif", ".ico"]);
const sourceExtensions = new Set([".js", ".jsx", ".ts", ".tsx", ".css", ".html", ".json"]);
const ignoredDirectories = new Set(["node_modules", "dist", "build", "coverage", ".git", ".vite", ".next"]);
const concurrency = 1;

const missing = ["CLOUDINARY_CLOUD_NAME", "CLOUDINARY_API_KEY", "CLOUDINARY_API_SECRET"].filter((name) => !process.env[name]?.trim());
if (missing.length) {
  console.error(`Cloudinary configuration is incomplete; missing: ${missing.join(", ")}. No source files were changed.`);
  process.exitCode = 2;
} else {
  try {
    await migrate();
  } catch (error) {
    console.error(`Migration stopped safely: ${safeError(error)}. Local source references were not changed unless all uploads and URL checks completed.`);
    process.exitCode = 1;
  }
}
// The Cloudinary SDK can retain keep-alive sockets after requests finish. All manifest writes are awaited above.
process.exit(process.exitCode || 0);

async function migrate() {
  cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET,
    secure: true,
  });
  const activeConfig = cloudinary.config();
  const configMatches = activeConfig.cloud_name === process.env.CLOUDINARY_CLOUD_NAME && activeConfig.api_key === process.env.CLOUDINARY_API_KEY;
  console.log(`Cloudinary backend/.env config loaded: cloud name ${activeConfig.cloud_name ? "present" : "missing"}; API key ${activeConfig.api_key ? "present" : "missing"}; values match current environment: ${configMatches}.`);
  if (!configMatches) throw new Error("Cloudinary SDK did not load the current backend environment configuration");

  const files = [];
  for (const app of apps) await discover(path.join(projectRoot, app), app, files);
  let manifest = { version: 1, updatedAt: null, files: {} };
  try { manifest = JSON.parse(await fs.readFile(manifestPath, "utf8")); } catch (error) { if (error.code !== "ENOENT") throw error; }
  manifest.files ||= {};
  if (!files.length) {
    const entries = Object.values(manifest.files);
    const urls = [...new Set(entries.filter((entry) => entry.status === "uploaded").map((entry) => entry.secureUrl).filter(Boolean))];
    const results = await Promise.all(urls.map(async (url) => ({ url, ...(await verifyUrl(url)) })));
    const failures = results.filter((result) => !result.ok);
    manifest.updatedAt = new Date().toISOString();
    manifest.summary = { discovered: 0, existingMappings: entries.length, mappedUploaded: entries.filter((entry) => entry.status === "uploaded").length, uniqueAssets: new Set(entries.map((entry) => entry.publicId)).size, verifiedUrls: results.length - failures.length, verificationFailures: failures.length, localReferencesReplaced: 0 };
    await saveManifest(manifest);
    console.log(JSON.stringify(manifest.summary, null, 2));
    console.log("No source images remain; manifest-only verification completed without uploading or rewriting sources.");
    if (failures.length) process.exitCode = 1;
    return;
  }
  const duplicateAppsByHash = new Map();
  for (const file of files) {
    const buffer = await fs.readFile(file.absolutePath);
    file.buffer = buffer;
    file.sha256 = createHash("sha256").update(buffer).digest("hex");
    const hashInfo = duplicateAppsByHash.get(file.sha256) || { apps: new Set(), count: 0 };
    hashInfo.apps.add(file.app);
    hashInfo.count += 1;
    duplicateAppsByHash.set(file.sha256, hashInfo);
  }
  const canonicalPublicIds = new Map();
  for (const file of files) {
    if (!canonicalPublicIds.has(file.sha256)) canonicalPublicIds.set(file.sha256, deterministicPublicId(file, duplicateAppsByHash.get(file.sha256).apps.size > 1));
  }

  const probeFile = files[0];
  if (!probeFile) throw new Error("The existing profile image selected for the Cloudinary test upload was not found");
  const probePublicId = canonicalPublicIds.get(probeFile.sha256);
  const probeUrl = cloudinary.url(probePublicId, { secure: true, resource_type: "image", transformation: [{ width: 1600, height: 1600, crop: "limit" }, { quality: "auto", fetch_format: "auto" }] });
  let probe;
  try {
    let captured;
    try {
      captured = await uploadAndCapture(probeFile.absolutePath, probePublicId);
    } catch (error) {
      if (!isAlreadyExists(error)) throw error;
      captured = { resource: await cloudinary.api.resource(probePublicId, { resource_type: "image" }), responseBody: error.safeResponseBody || null, status: 200 };
    }
    const verified = await verifyUrl(probeUrl);
    if (!verified.ok) {
      const error = new Error("Test Cloudinary secure_url verification failed");
      error.statusCode = verified.status;
      throw error;
    }
    probe = { status: "passed", file: probeFile.relativePath, publicId: probePublicId, secureUrl: probeUrl, httpStatus: verified.status, responseBody: captured.responseBody || null, completedAt: new Date().toISOString() };
  } catch (error) {
    probe = { status: "failed", file: probeFile.relativePath, publicId: probePublicId, httpStatus: error.http_code || error.statusCode || null, error: safeError(error), responseBody: error.safeResponseBody || null, completedAt: new Date().toISOString() };
    manifest.preflight = probe;
    manifest.updatedAt = new Date().toISOString();
    manifest.summary = { discovered: files.length, uploaded: Object.values(manifest.files).filter((entry) => entry.status === "uploaded").length, failures: files.length, duplicateAssetsSkipped: files.length - duplicateAppsByHash.size, localReferencesReplaced: 0, testUpload: "failed", verifiedUrls: 0 };
    await saveManifest(manifest);
    console.error(`Single Cloudinary test upload failed (${probe.httpStatus ?? "no HTTP status"}): ${probe.error}`);
    console.error(`Sanitized Cloudinary response body: ${probe.responseBody || "not provided by provider/SDK"}`);
    console.error("Migration stopped after the single test upload. No additional assets were attempted and no frontend references were changed.");
    process.exitCode = 1;
    return;
  }
  manifest.preflight = probe;
  await saveManifest(manifest);
  console.log(`Single test upload and URL verification succeeded: ${probe.file} (HTTP ${probe.httpStatus}).`);

  let nextIndex = 0;
  let manifestWriteQueue = Promise.resolve();
  let stopAfterPermissionFailure = false;
  const workers = Array.from({ length: Math.min(concurrency, files.length) }, async () => {
    while (nextIndex < files.length && !stopAfterPermissionFailure) {
      const file = files[nextIndex++];
      const existing = manifest.files[file.relativePath];
      try {
        let entry;
        if (existing?.sha256 === file.sha256 && existing?.secureUrl && await isReachable(existing.secureUrl)) {
          entry = { ...existing, status: "uploaded", verifiedAt: new Date().toISOString(), duplicateSkipped: true, error: null };
        } else {
          const publicId = canonicalPublicIds.get(file.sha256);
          let resource;
          try {
            const captured = await uploadAndCapture(file.absolutePath, publicId);
            resource = captured.resource;
          } catch (error) {
            if (!isAlreadyExists(error)) throw error;
            resource = await cloudinary.api.resource(publicId, { resource_type: "image" });
          }
          const secureUrl = cloudinary.url(resource.public_id || publicId, {
            secure: true,
            resource_type: "image",
            transformation: [{ width: 1600, height: 1600, crop: "limit" }, { quality: "auto", fetch_format: "auto" }],
          });
          if (!await isReachable(secureUrl)) throw new Error("Cloudinary URL verification failed");
          entry = {
            sha256: file.sha256,
            bytes: file.buffer.length,
            app: file.app,
            originalRelativePath: file.relativePath,
            publicId: resource.public_id || publicId,
            secureUrl,
            status: "uploaded",
            uploadedAt: resource.created_at || new Date().toISOString(),
            verifiedAt: new Date().toISOString(),
            duplicateSkipped: false,
            error: null,
          };
        }
        manifest.files[file.relativePath] = entry;
      } catch (error) {
        if ((error?.http_code || error?.statusCode) === 403) stopAfterPermissionFailure = true;
        manifest.files[file.relativePath] = {
          sha256: file.sha256,
          bytes: file.buffer.length,
          app: file.app,
          originalRelativePath: file.relativePath,
          publicId: canonicalPublicIds.get(file.sha256),
          secureUrl: existing?.secureUrl || null,
          status: "failed",
          error: safeError(error),
          attemptedAt: new Date().toISOString(),
        };
        console.error(`Failed: ${file.relativePath}: ${safeError(error)}`);
      }
      manifestWriteQueue = manifestWriteQueue.then(() => saveManifest(manifest));
      await manifestWriteQueue;
    }
  });
  await Promise.all(workers);

  const uploaded = files.filter((file) => manifest.files[file.relativePath]?.status === "uploaded");
  const duplicateSkipped = files.length - duplicateAppsByHash.size;
  const allUploaded = uploaded.length === files.length && probe.status === "passed";
  let replacements = 0;
  if (allUploaded) {
    replacements = await replaceLocalReferences(files, manifest);
  } else {
    console.error("One or more uploads failed. Local references were left unchanged; rerun this script to retry.");
  }
  manifest.updatedAt = new Date().toISOString();
  manifest.summary = { discovered: files.length, uploaded: uploaded.length, failures: files.length - uploaded.length, duplicateAssetsSkipped: duplicateSkipped, localReferencesReplaced: replacements, testUpload: probe.status, verifiedUrls: uploaded.length };
  await saveManifest(manifest);
  console.log(JSON.stringify(manifest.summary, null, 2));
  console.log(`Manifest: ${path.relative(projectRoot, manifestPath).replaceAll("\\", "/")}`);
  if (!allUploaded) process.exitCode = 1;
}

async function discover(directory, app, files) {
  const entries = await fs.readdir(directory, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.isDirectory() && ignoredDirectories.has(entry.name)) continue;
    const absolutePath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      await discover(absolutePath, app, files);
    } else if (entry.isFile() && imageExtensions.has(path.extname(entry.name).toLowerCase())) {
      const relativePath = path.relative(projectRoot, absolutePath).replaceAll("\\", "/");
      files.push({ app, absolutePath, relativePath });
    }
  }
}

function deterministicPublicId(file, shared) {
  let relative = path.relative(path.join(projectRoot, file.app), file.absolutePath).replaceAll("\\", "/");
  if (relative.startsWith("public/")) relative = relative.slice("public/".length);
  const extensionless = relative.slice(0, -path.extname(relative).length);
  if (shared) return `feeding-futures/shared/${path.basename(extensionless)}-${file.sha256.slice(0, 12)}`;
  return `feeding-futures/${file.app}/${extensionless}`;
}

async function isReachable(url) {
  return (await verifyUrl(url)).ok;
}

async function verifyUrl(url) {
  try {
    const response = await fetch(url, { method: "HEAD", signal: AbortSignal.timeout(15000) });
    return { ok: response.ok, status: response.status };
  } catch { return { ok: false, status: null }; }
}

async function uploadAndCapture(filePath, publicId) {
  let resolveResponse;
  const responsePromise = new Promise((resolve) => { resolveResponse = resolve; });
  const originalRequest = https.request;
  https.request = function (...args) {
    const callbackIndex = args.findIndex((argument) => typeof argument === "function");
    const callback = args[callbackIndex];
    if (callbackIndex >= 0) {
      args[callbackIndex] = (response) => {
        const chunks = [];
        response.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
        response.on("end", () => resolveResponse({ status: response.statusCode, body: sanitizeResponseBody(Buffer.concat(chunks).toString("utf8")) }));
        callback(response);
      };
    }
    return originalRequest.apply(this, args);
  };
  try {
    const resource = await cloudinary.uploader.upload(filePath, { public_id: publicId, overwrite: false, unique_filename: false, resource_type: "image" });
    const response = await Promise.race([responsePromise, new Promise((resolve) => setTimeout(() => resolve(null), 3000))]);
    return { resource, responseBody: response?.body || null, status: response?.status || 200 };
  } catch (error) {
    const response = await Promise.race([responsePromise, new Promise((resolve) => setTimeout(() => resolve(null), 3000))]);
    error.statusCode = response?.status || error.http_code || null;
    error.safeResponseBody = response?.body || null;
    throw error;
  } finally {
    https.request = originalRequest;
  }
}

function sanitizeResponseBody(body) {
  if (!body) return "";
  const secretValues = [process.env.CLOUDINARY_API_KEY, process.env.CLOUDINARY_API_SECRET].filter(Boolean);
  let safe = body;
  for (const value of secretValues) safe = safe.replaceAll(value, "[redacted]");
  try {
    const parsed = JSON.parse(safe);
    const redact = (value) => {
      if (Array.isArray(value)) return value.map(redact);
      if (!value || typeof value !== "object") return typeof value === "string" ? value.replace(/(api[_-]?key|api[_-]?secret|signature|authorization|bearer)([\s:=]+)[^\s,;"}]+/gi, "$1$2[redacted]") : value;
      return Object.fromEntries(Object.entries(value).map(([key, entry]) => [/api[_-]?key|api[_-]?secret|signature|authorization|token/i.test(key) ? key : key, /api[_-]?key|api[_-]?secret|signature|authorization|token/i.test(key) ? "[redacted]" : redact(entry)]));
    };
    safe = JSON.stringify(redact(parsed));
  } catch {
    safe = safe.replace(/(api[_-]?key|api[_-]?secret|signature|authorization|bearer)([\s:=]+)[^\s,;"}]+/gi, "$1$2[redacted]");
  }
  return safe.slice(0, 4000);
}

async function replaceLocalReferences(files, manifest) {
  const replacementsByApp = new Map(apps.map((app) => [app, new Map()]));
  for (const file of files) {
    const entry = manifest.files[file.relativePath];
    if (!entry?.secureUrl) continue;
    const relativeToApp = path.relative(path.join(projectRoot, file.app), file.absolutePath).replaceAll("\\", "/");
    if (relativeToApp.startsWith("public/")) {
      const publicPath = relativeToApp.slice("public/".length);
      replacementsByApp.get(file.app).set(publicPath, entry.secureUrl);
      replacementsByApp.get(file.app).set(`/${publicPath}`, entry.secureUrl);
    }
    if (relativeToApp.startsWith("src/")) {
      const sourcePath = relativeToApp.slice("src/".length);
      replacementsByApp.get(file.app).set(sourcePath, entry.secureUrl);
      replacementsByApp.get(file.app).set(`./${sourcePath}`, entry.secureUrl);
      replacementsByApp.get(file.app).set(`/${sourcePath}`, entry.secureUrl);
    }
  }

  let count = 0;
  for (const app of apps) {
    const appRoot = path.join(projectRoot, app);
    const sourceFiles = [];
    await discoverSourceFiles(appRoot, sourceFiles);
    for (const sourcePath of sourceFiles) {
      let text = await fs.readFile(sourcePath, "utf8");
      let changed = false;
      for (const [localReference, secureUrl] of replacementsByApp.get(app)) {
        if (!text.includes(localReference)) continue;
        const escaped = localReference.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        const pattern = new RegExp(`(?<![A-Za-z0-9_./-])${escaped}(?![A-Za-z0-9_.-])`, "g");
        const occurrences = [...text.matchAll(pattern)].length;
        const next = text.replace(pattern, secureUrl);
        if (next !== text) { text = next; changed = true; count += occurrences; }
      }
      if (changed) await fs.writeFile(sourcePath, text, "utf8");
    }
  }
  return count;
}

async function discoverSourceFiles(directory, output) {
  const entries = await fs.readdir(directory, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.isDirectory() && ignoredDirectories.has(entry.name)) continue;
    const absolutePath = path.join(directory, entry.name);
    if (entry.isDirectory()) await discoverSourceFiles(absolutePath, output);
    else if (entry.isFile() && sourceExtensions.has(path.extname(entry.name).toLowerCase())) output.push(absolutePath);
  }
}

function isAlreadyExists(error) {
  return error?.http_code === 409 || error?.message?.toLowerCase().includes("already exists");
}

function safeError(error) {
  return String(error?.error?.message || error?.message || "Upload failed").replace(/(?:api[_-]?key|api[_-]?secret|authorization|bearer)\s*[:=]?\s*\S+/gi, "[redacted]").slice(0, 500);
}

async function saveManifest(manifest) {
  const temporaryPath = `${manifestPath}.tmp`;
  await fs.writeFile(temporaryPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
  await fs.rename(temporaryPath, manifestPath);
}
