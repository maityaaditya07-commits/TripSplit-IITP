#!/usr/bin/env node

import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const MAX_MB = 10;
const MAX_BYTES = MAX_MB * 1024 * 1024;
const EXCLUDED_DIRS = new Set([
  ".git",
  "node_modules",
  ".next",
  "out",
  "build",
  "coverage",
  "playwright-report",
  "test-results",
]);

function walkSize(dir) {
  let total = 0;
  let files = 0;
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (EXCLUDED_DIRS.has(entry.name)) continue;
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      const sub = walkSize(fullPath);
      total += sub.total;
      files += sub.files;
    } else if (entry.isFile()) {
      total += fs.statSync(fullPath).size;
      files += 1;
    }
  }
  return { total, files };
}

function getGitTrackedSize() {
  try {
    const out = execSync("git ls-files -z", { encoding: "buffer" });
    const files = out.toString("utf8").split("\0").filter(Boolean);
    let total = 0;
    for (const file of files) {
      if (fs.existsSync(file)) {
        total += fs.statSync(file).size;
      }
    }
    return { total, count: files.length };
  } catch {
    return null;
  }
}

const formatMB = (bytes) =>
  `${(bytes / (1024 * 1024)).toFixed(3)} MB (${bytes.toLocaleString()} B)`;

const workspaceStats = walkSize(process.cwd());
const gitStats = getGitTrackedSize();

console.log("=== TripSplit Project Footprint Audit ===");
console.log(
  `Workspace source (excluding node_modules/.next): ${formatMB(workspaceStats.total)} across ${workspaceStats.files} files`
);

if (gitStats) {
  console.log(`Git-tracked files: ${formatMB(gitStats.total)} across ${gitStats.count} files`);
} else {
  console.log("Git-tracked files: (no tracked files yet)");
}

const measuredBytes = Math.max(workspaceStats.total, gitStats?.total ?? 0);
const pct = ((measuredBytes / MAX_BYTES) * 100).toFixed(2);
console.log(`Budget usage: ${pct}% of ${MAX_MB} MB limit`);

if (measuredBytes >= MAX_BYTES) {
  console.error(`FAIL: Project footprint exceeds ${MAX_MB} MB hard limit.`);
  process.exit(1);
}

console.log(`PASS: Project footprint is well below ${MAX_MB} MB.`);
