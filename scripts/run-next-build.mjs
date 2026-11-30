#!/usr/bin/env node
/**
 * Production Next build for NXRENT Properties (smaller than salon app).
 *
 * Env:
 *   NXRENT_BUILD_HEAP          — max-old-space-size MB (default 1536)
 *   NXRENT_BUILD_CPUS          — webpack / static workers (default 2)
 *   NXRENT_WEBPACK_BUILD_WORKER — 1 to enable webpack child worker
 *   NXRENT_SKIP_TS_BUILD       — 1 to skip Next in-build tsc (faster VPS)
 *   NXRENT_PARALLEL_TRACES     — 0 to disable parallelServerBuildTraces
 *   NXRENT_WEBPACK_CACHE       — 1 to keep webpack filesystem cache
 */
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const heapRaw = Number(process.env.NXRENT_BUILD_HEAP ?? "1536");
const heap = Number.isFinite(heapRaw) && heapRaw >= 512 ? Math.floor(heapRaw) : 1536;
const nextBin = path.join(root, "node_modules", "next", "dist", "bin", "next");

const env = {
  ...process.env,
  NXRENT_BUILD_CPUS: process.env.NXRENT_BUILD_CPUS ?? "2",
  NXRENT_WEBPACK_BUILD_WORKER: process.env.NXRENT_WEBPACK_BUILD_WORKER ?? "0",
  // Properties VPS: skip duplicate tsc during next build (run typecheck in CI/local).
  NXRENT_SKIP_TS_BUILD: process.env.NXRENT_SKIP_TS_BUILD ?? "1",
};

console.log(
  `[nxrent-p-build] heap=${heap} cpus=${env.NXRENT_BUILD_CPUS} worker=${env.NXRENT_WEBPACK_BUILD_WORKER} skipTs=${env.NXRENT_SKIP_TS_BUILD}`,
);

const result = spawnSync(process.execPath, [`--max-old-space-size=${heap}`, nextBin, "build", "--webpack"], {
  cwd: root,
  stdio: "inherit",
  env,
});

process.exit(result.status ?? 1);
