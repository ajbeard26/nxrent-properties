#!/usr/bin/env node
/**
 * Production Next build with tunable heap for small VPS hosts.
 *
 * Defaults are VPS-safe (2–4GB hosts). Override upward on larger machines:
 *   NXRENT_BUILD_HEAP=4096 NXRENT_BUILD_CPUS=2 NXRENT_WEBPACK_BUILD_WORKER=1
 *
 * Env:
 *   NXRENT_BUILD_HEAP   — Node max-old-space-size MB (default 1536)
 *   NXRENT_BUILD_CPUS   — webpack parallelism (read by next.config.ts; default 1)
 */
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const heapRaw = Number(process.env.NXRENT_BUILD_HEAP ?? "1280");
const heap = Number.isFinite(heapRaw) && heapRaw >= 512 ? Math.floor(heapRaw) : 1280;
const nextBin = path.join(root, "node_modules", "next", "dist", "bin", "next");

// Ensure next.config.ts sees the same VPS-safe defaults when env is unset.
const env = {
  ...process.env,
  NXRENT_BUILD_CPUS: process.env.NXRENT_BUILD_CPUS ?? "1",
  NXRENT_WEBPACK_BUILD_WORKER: process.env.NXRENT_WEBPACK_BUILD_WORKER ?? "0",
};

console.log(
  `[nxrent-build] max-old-space-size=${heap} NXRENT_BUILD_CPUS=${env.NXRENT_BUILD_CPUS} NXRENT_WEBPACK_BUILD_WORKER=${env.NXRENT_WEBPACK_BUILD_WORKER}`,
);

const result = spawnSync(process.execPath, [`--max-old-space-size=${heap}`, nextBin, "build", "--webpack"], {
  cwd: root,
  stdio: "inherit",
  env,
});

process.exit(result.status ?? 1);
