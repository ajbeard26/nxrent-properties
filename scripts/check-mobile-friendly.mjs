/**
 * Heuristic guard: modal overlays should use bottom-sheet pattern on mobile
 * (nx-modal-overlay or items-end sm:items-center), not fixed centered-only layouts.
 *
 * Run: node scripts/check-mobile-friendly.mjs
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.join(__dirname, "..");
const appRoot = path.join(repoRoot, "app");

function walk(dir, acc = []) {
  if (!fs.existsSync(dir)) return acc;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, ent.name);
    if (ent.isDirectory()) walk(abs, acc);
    else if (/\.(tsx|jsx)$/.test(ent.name)) acc.push(abs);
  }
  return acc;
}

const BAD_OVERLAY =
  /fixed\s+inset-0[\s\S]{0,120}?flex[\s\S]{0,40}?items-center\s+justify-center/;

const OK_MARKERS = ["nx-modal-overlay", "items-end", "sm:items-center"];

const files = walk(appRoot);
const violations = [];

for (const file of files) {
  const src = fs.readFileSync(file, "utf8");
  if (!BAD_OVERLAY.test(src)) continue;
  const rel = path.relative(repoRoot, file).split(path.sep).join("/");
  if (OK_MARKERS.some((m) => src.includes(m))) continue;
  violations.push(rel);
}

if (violations.length) {
  console.error("[check-mobile-friendly] Modal overlays should use nx-modal-overlay or items-end sm:items-center:\n");
  for (const v of violations) console.error(`  - ${v}`);
  process.exit(1);
}

console.log(`[check-mobile-friendly] OK (${files.length} UI files scanned).`);
