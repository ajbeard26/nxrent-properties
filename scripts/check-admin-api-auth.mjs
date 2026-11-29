/**
 * CI guard: every app/api/admin/** route handler must enforce ADMIN role.
 *
 * Run: node scripts/check-admin-api-auth.mjs
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const adminApiRoot = path.join(__dirname, "..", "app", "api", "admin");

function walkRouteFiles(dir, acc = []) {
  if (!fs.existsSync(dir)) return acc;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, ent.name);
    if (ent.isDirectory()) walkRouteFiles(abs, acc);
    else if (ent.name === "route.ts") acc.push(abs);
  }
  return acc;
}

const ADMIN_GATE = new RegExp(
  [
    'requireRole\\s*\\(\\s*["`]ADMIN["`]',
    "requireAdminSession\\s*\\(",
    "requireActualAdminSession\\s*\\(",
    'user\\.role\\s*!==\\s*["`]ADMIN["`]',
    'session\\.role\\s*!==\\s*["`]ADMIN["`]',
    'role\\s*===\\s*["`]ADMIN["`]',
  ].join("|"),
);

const EXPORT = /export\s+async\s+function\s+(GET|POST|PUT|PATCH|DELETE)\b/g;

const files = walkRouteFiles(adminApiRoot);
const problems = [];

for (const abs of files) {
  const rel = path.relative(path.join(__dirname, ".."), abs).split(path.sep).join("/");
  const src = fs.readFileSync(abs, "utf8");
  if (!ADMIN_GATE.test(src)) {
    problems.push(`${rel}: no ADMIN role gate detected`);
    continue;
  }
  const handlers = [...src.matchAll(EXPORT)].map((m) => m[1]);
  if (handlers.length === 0) {
    problems.push(`${rel}: no exported HTTP handlers`);
  }
}

if (problems.length) {
  console.error("[check-admin-api-auth] Admin API auth problems:");
  for (const p of problems.sort()) console.error(`  - ${p}`);
  process.exit(1);
}

console.log(`[check-admin-api-auth] OK (${files.length} admin route files).`);
