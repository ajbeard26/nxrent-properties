export type CronCadence = "daily" | "five-min" | "fifteen-min";

const STEP_MS: Record<CronCadence, number> = {
  daily: 24 * 60 * 60 * 1000,
  "five-min": 5 * 60 * 1000,
  "fifteen-min": 15 * 60 * 1000,
};

/** Estimated next start from the last recorded start. Null when the job has never run. */
export function estimateNextCronRun(
  cadence: CronCadence,
  lastStartedAt: Date | null,
  now: Date,
): Date | null {
  if (!lastStartedAt) return null;
  const step = STEP_MS[cadence];
  let next = lastStartedAt.getTime() + step;
  if (next > now.getTime()) return new Date(next);
  const elapsed = now.getTime() - lastStartedAt.getTime();
  const steps = Math.floor(elapsed / step) + 1;
  next = lastStartedAt.getTime() + steps * step;
  return new Date(next);
}
