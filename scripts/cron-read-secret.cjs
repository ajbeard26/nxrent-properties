/**
 * Print NXRENT cron secret using the same @next/env loader as the app.
 * Used by run-all-crons.sh when bash .env parsing is not enough.
 */
const path = require("path");
const { loadEnvConfig } = require("@next/env");

const root = path.join(__dirname, "..");
loadEnvConfig(root);

const secret =
  process.env.NXRENT_CRON_SECRET?.trim() || process.env.CRON_SECRET?.trim() || "";

if (!secret) {
  process.exit(1);
}

process.stdout.write(secret);
