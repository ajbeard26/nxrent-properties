/**
 * Next.js 16+ rejects having both middleware.ts and proxy.ts.
 * Remove stray legacy middleware files so `next build` can run.
 * @see https://nextjs.org/docs/messages/middleware-to-proxy
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");

const candidates = [
  path.join(root, "middleware.ts"),
  path.join(root, "middleware.js"),
  path.join(root, "src", "middleware.ts"),
  path.join(root, "src", "middleware.js"),
];

for (const file of candidates) {
  if (!fs.existsSync(file)) continue;
  fs.rmSync(file);
  console.warn(
    `[ensure-next-proxy-only] Removed deprecated ${path.relative(root, file)} — use proxy.ts only (Next.js 16).`,
  );
}
