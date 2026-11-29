type VacancyMatchProspect = {
  suitePreference?: string | null;
  desiredStart?: Date | string | null;
  monthlyBudget?: number | null;
  locationId?: string | null;
};

type VacancyMatchSuite = {
  id: string;
  name: string;
  unitKind?: string | null;
  locationId: string;
  locationName: string;
  price?: number | null;
  availableAt?: Date | string | null;
};

export function scoreVacancyMatch(prospect: VacancyMatchProspect, suite: VacancyMatchSuite) {
  let score = 35;
  const reasons: string[] = ["Vacant suite"];
  const preference = prospect.suitePreference?.trim().toLowerCase();
  const suiteText = `${suite.name} ${suite.unitKind ?? ""}`.toLowerCase();

  if (preference && suiteText.includes(preference)) {
    score += 25;
    reasons.push("Matches workspace preference");
  }
  if (prospect.locationId && prospect.locationId === suite.locationId) {
    score += 20;
    reasons.push("Preferred location");
  }
  if (prospect.monthlyBudget != null && suite.price != null && suite.price <= prospect.monthlyBudget) {
    score += 15;
    reasons.push("Within budget");
  }
  if (prospect.desiredStart) {
    const desired = new Date(prospect.desiredStart);
    const available = suite.availableAt ? new Date(suite.availableAt) : new Date();
    const days = Math.abs(desired.getTime() - available.getTime()) / 86_400_000;
    if (Number.isFinite(days) && days <= 30) {
      score += 10;
      reasons.push("Available near desired start");
    }
  }

  return { score: Math.min(score, 100), reasons };
}
