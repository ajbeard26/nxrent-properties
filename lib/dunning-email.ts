export const DUNNING_EMAIL_TYPES = [
  "dunning_pre_due",
  "dunning_overdue_stage1",
  "dunning_overdue_stage2",
  "dunning_overdue_stage3",
] as const;

export function formatDunningEmailLabel(type: string): string {
  switch (type) {
    case "dunning_pre_due":
      return "Pre-due reminder";
    case "dunning_overdue_stage1":
      return "Overdue reminder";
    case "dunning_overdue_stage2":
      return "2nd overdue notice";
    case "dunning_overdue_stage3":
      return "Final notice";
    default:
      return "Dunning email";
  }
}
