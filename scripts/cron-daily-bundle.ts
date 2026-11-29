/** Prints slug + shellLabel (tab-separated) for scripts/run-all-crons.sh */
import { DAILY_CRON_BUNDLE } from "../lib/cron-registry";

for (const job of DAILY_CRON_BUNDLE) {
  process.stdout.write(`${job.slug}\t${job.shellLabel}\n`);
}
