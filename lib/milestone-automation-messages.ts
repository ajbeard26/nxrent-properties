/** Default copy for Growth+ renter-facing automation (salon owner → renters). */
export const MILESTONE_AUTOMATION_DEFAULTS = {
  birthday: "Happy Birthday from the salon family. Hope you have an amazing day!",
  renterAnniversary: "Congrats on your anniversary with us! We appreciate you being part of the team.",
} as const;

type MilestoneAutomationResolved = {
  birthday: string;
  renterAnniversary: string;
};

export function resolveMilestoneAutomationMessages(stored: {
  milestoneBirthdayMessage?: string | null;
  milestoneRenterAnniversaryMessage?: string | null;
}): MilestoneAutomationResolved {
  return {
    birthday: stored.milestoneBirthdayMessage?.trim() || MILESTONE_AUTOMATION_DEFAULTS.birthday,
    renterAnniversary:
      stored.milestoneRenterAnniversaryMessage?.trim() || MILESTONE_AUTOMATION_DEFAULTS.renterAnniversary,
  };
}

const MAX_LEN = 4000;

/** Returns `undefined` = omit field from patch; `null` = clear to default in DB. */
export function renderMilestoneAutomationMessage(
  template: string,
  vars: { firstName: string; renterName: string; salonName: string; years?: number },
): string {
  const yearsLabel = vars.years != null ? String(vars.years) : "";
  return template
    .replace(/\{\{firstName\}\}/gi, vars.firstName)
    .replace(/\{\{renterName\}\}/gi, vars.renterName)
    .replace(/\{\{salonName\}\}/gi, vars.salonName)
    .replace(/\{\{years\}\}/gi, yearsLabel);
}

export function normalizeMilestoneAutomationPatchField(val: unknown): string | null | undefined {
  if (val === undefined) return undefined;
  if (typeof val !== "string") return undefined;
  const t = val.trim();
  if (!t) return null;
  return t.slice(0, MAX_LEN);
}
