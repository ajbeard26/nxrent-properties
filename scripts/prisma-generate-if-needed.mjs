#!/usr/bin/env node
/**
 * Skip `prisma generate` when the client is newer than schema.prisma (faster rebuilds).
 * Force with: NXRENT_FORCE_PRISMA_GENERATE=1
 */
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const schema = path.join(root, "prisma", "schema.prisma");
const clientMarker = path.join(root, "generated", "prisma", "client.ts");
const altMarker = path.join(root, "node_modules", ".prisma", "client", "index.js");

if (process.env.NXRENT_FORCE_PRISMA_GENERATE === "1") {
  runGenerate();
  process.exit(0);
}

function mtime(p) {
  try {
    return fs.statSync(p).mtimeMs;
  } catch {
    return 0;
  }
}

const schemaTime = mtime(schema);
const clientTime = Math.max(mtime(clientMarker), mtime(altMarker));

if (clientTime > 0 && schemaTime > 0 && clientTime >= schemaTime) {
  console.log("[prisma-generate-if-needed] client up to date — skip");
  process.exit(0);
}

runGenerate();

function runGenerate() {
  console.log("[prisma-generate-if-needed] running prisma generate…");
  const result = spawnSync("npx", ["prisma", "generate"], {
    cwd: root,
    stdio: "inherit",
    shell: true,
  });
  process.exit(result.status ?? 1);
}
