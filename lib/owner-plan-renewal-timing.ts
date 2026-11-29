/** Human-readable timing for NXRENT plan renewal notices (email, in-app, banners). */
export function formatOwnerPlanRenewalTiming(daysUntil: number): string {
  if (daysUntil < 0) return "is overdue";
  if (daysUntil === 0) return "today";
  if (daysUntil === 1) return "tomorrow";
  return `in ${daysUntil} days`;
}

export function ownerPlanRenewalEmailSubject(daysUntil: number, salonName: string): string {
  const salon = salonName.trim() || "your workspace";
  if (daysUntil < 0) return `NXRENT plan payment overdue — ${salon}`;
  return `NXRENT plan renews ${formatOwnerPlanRenewalTiming(daysUntil)} — ${salon}`;
}

export function ownerPlanRenewalInAppTitle(daysUntil: number, isOverdue = false): string {
  if (isOverdue || daysUntil < 0) return "NXRENT plan payment overdue";
  if (daysUntil === 0) return "NXRENT plan renews today";
  if (daysUntil === 1) return "NXRENT plan renews tomorrow";
  return `NXRENT plan renews in ${daysUntil} days`;
}
