/** Payment reminder (dunning) schedule normalization and validation. */

export function normalizeDunningDay(value: unknown, fallback: number): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(1, Math.min(90, Math.floor(n)));
}

export function normalizeDunningBeforeDue(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  if (!Number.isFinite(n) || n < 1) return null;
  return Math.min(90, Math.floor(n));
}

type DunningScheduleInput = {
  dunningDaysBeforeDue: number | null;
  dunningDaysAfterDue1: number;
  dunningDaysAfterDue2: number;
  dunningDaysAfterDue3: number;
};

export function validateDunningSchedule(input: DunningScheduleInput): string | null {
  const { dunningDaysAfterDue1: s1, dunningDaysAfterDue2: s2, dunningDaysAfterDue3: s3 } = input;
  if (s2 <= s1) return "Stage 2 must be more days overdue than stage 1.";
  if (s3 <= s2) return "Stage 3 must be more days overdue than stage 2.";
  return null;
}

export function formatDunningScheduleSummary(input: DunningScheduleInput): string {
  const parts: string[] = [];
  if (input.dunningDaysBeforeDue != null) {
    parts.push(`${input.dunningDaysBeforeDue}d before due`);
  }
  parts.push(`+${input.dunningDaysAfterDue1}d`, `+${input.dunningDaysAfterDue2}d`, `+${input.dunningDaysAfterDue3}d`);
  return parts.join(" · ");
}
