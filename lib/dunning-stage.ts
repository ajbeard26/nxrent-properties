export type DunningStageName = "pre_due" | "stage1" | "stage2" | "stage3";

const OVERDUE_STAGES: DunningStageName[] = ["stage1", "stage2", "stage3"];

/**
 * Earliest reminder that is due and has not been completed.
 * A missed exact day still sends once on a later run. Only one stage is returned.
 */
export function earliestDueDunningStage(input: {
  status: string;
  daysUntilDue: number;
  daysPastDue: number;
  beforeDue: number | null;
  afterDue: Array<number | null>;
  completed: readonly DunningStageName[];
}): DunningStageName | null {
  const done = new Set(input.completed);
  const candidates: DunningStageName[] = [];
  const pending = input.status === "PENDING";
  if (
    pending &&
    input.beforeDue != null &&
    input.daysUntilDue > 0 &&
    input.daysUntilDue <= input.beforeDue
  ) {
    candidates.push("pre_due");
  }
  const overdue = input.status === "OVERDUE" || input.daysPastDue > 0;
  if (overdue) {
    input.afterDue.forEach((day, index) => {
      const name = OVERDUE_STAGES[index];
      if (name && day != null && input.daysPastDue >= day) candidates.push(name);
    });
  }
  return candidates.find((name) => !done.has(name)) ?? null;
}
