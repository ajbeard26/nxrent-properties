/**
 * CI guard: App Router API handlers that accept mutating methods should show an obvious
 * session, cron, webhook, or rate-limit gate. This is heuristic — tune allowlist when intentional.
 *
 * Run: node scripts/check-api-route-auth.mjs
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.join(__dirname, "..");
const apiRoot = path.join(repoRoot, "app", "api");

/** Relative POSIX path from repo root, e.g. app/api/foo/route.ts */
function toPosixRel(absFile) {
  return path.relative(repoRoot, absFile).split(path.sep).join("/");
}

function walkRouteFiles(dir, acc = []) {
  if (!fs.existsSync(dir)) return acc;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, ent.name);
    if (ent.isDirectory()) walkRouteFiles(abs, acc);
    else if (ent.name === "route.ts") acc.push(abs);
  }
  return acc;
}

const ALLOWLIST = new Set([
  // Verified by vendor signature / shared secret (not matched by HAS_GATE regex)
  "app/api/stripe/webhook/route.ts",
  "app/api/square/webhook/route.ts",
  "app/api/webhooks/support-inbound/route.ts",
]);

const MUTATING_EXPORT = /export\s+async\s+function\s+(POST|PUT|PATCH|DELETE)\b/;
const HAS_GATE = new RegExp(
  [
    "getSessionUser",
    "getAuthSessionToken",
    "requireRole\\s*\\(",
    "verifyToken\\s*\\(",
    "requireCronAuth",
    "requireInboundSecret",
    "assertBenefitsClubApiAccess",
    "authorizeSupportTicket\\s*\\(",
    "constructEvent\\s*\\(",
    "stripe\\.webhooks\\.constructEvent",
    "isRateLimited\\s*\\(",
    "limitAuthenticatedRequest\\s*\\(",
    "gatePortalPayRequest\\s*\\(",
    "gatePortalPaySyncRequest\\s*\\(",
    "requireTenantPortalSession\\s*\\(",
    "requireAdminSession\\s*\\(",
    "requireActualAdminSession\\s*\\(",
    "requireAgreementsOwner\\s*\\(",
    "gateSignTokenRequest\\s*\\(",
    "timingSafeEqualString\\s*\\(",
    "verifyTwilioSignature\\s*\\(",
    "verifyTelnyxSignature\\s*\\(",
    "requirePropertyPortalAuth\\s*\\(",
    "requirePropertyTenantAuth\\s*\\(",
    "rateLimitPropertyTenantApi\\s*\\(",
    "gatePropertiesOwnerApi\\s*\\(",
  ].join("|"),
);

const files = walkRouteFiles(apiRoot);
const problems = [];

for (const abs of files) {
  const rel = toPosixRel(abs);
  if (ALLOWLIST.has(rel)) continue;

  const src = fs.readFileSync(abs, "utf8");
  if (!MUTATING_EXPORT.test(src)) continue;
  if (HAS_GATE.test(src)) continue;

  problems.push(rel);
}

if (problems.length) {
  console.error(
    "[check-api-route-auth] These route handlers export POST/PUT/PATCH/DELETE but no obvious auth/rate/cron/webhook gate:",
  );
  for (const p of problems.sort()) console.error(`  - ${p}`);
  console.error(
    "\nIf a route is intentionally public, add isRateLimited(...) or document it in scripts/check-api-route-auth.mjs ALLOWLIST.",
  );
  process.exit(1);
}

console.log(`[check-api-route-auth] OK (${files.length} route files checked).`);
