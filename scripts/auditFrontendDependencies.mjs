import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

const applications = process.argv.slice(2);
if (!applications.length) throw new Error("Pass one or more frontend folders: user admin delivery");

for (const application of applications) {
  const root = path.resolve(application);
  const lock = JSON.parse(fs.readFileSync(path.join(root, "package-lock.json"), "utf8"));
  const command = process.platform === "win32" ? "npm.cmd" : "npm";
  const result = spawnSync(command, ["audit", "--json"], { cwd: root, encoding: "utf8", shell: process.platform === "win32", windowsHide: true });
  let report;
  try { report = JSON.parse(result.stdout); }
  catch { throw new Error(`${application}: npm audit did not return JSON: ${result.stderr || result.stdout}`); }

  const vulnerabilities = Object.entries(report.vulnerabilities || {})
    .filter(([, item]) => item.severity === "critical" || item.severity === "high")
    .map(([name, item]) => ({
      name,
      installed: item.nodes.map((node) => lock.packages[node]?.version || "unknown"),
      direct: item.isDirect,
      severity: item.severity,
      affectedRange: item.range,
      availableFix: item.fixAvailable,
      advisories: item.via.filter((entry) => typeof entry === "object").map(({ title, url, range }) => ({ title, url, range })).slice(0, 2),
      advisoryCount: item.via.filter((entry) => typeof entry === "object").length,
    }));

  console.log(JSON.stringify({ application, counts: report.metadata?.vulnerabilities, vulnerabilities }, null, 2));
}
