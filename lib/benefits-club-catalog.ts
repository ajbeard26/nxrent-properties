type BenefitAudience = "owner" | "renter" | "both";

export type BenefitPerk = {
  id: string;
  audience: BenefitAudience;
  provider: string;
  headline: string;
  description: string;
  badge: string;
  href: string;
  code?: string;
  external?: boolean;
};

/** Partner perks shown in Benefits Center. */
const BENEFITS_CLUB_PERKS: BenefitPerk[] = [];

export function perksForOwnerView(): BenefitPerk[] {
  return BENEFITS_CLUB_PERKS.filter((p) => p.audience === "owner" || p.audience === "both");
}

export function perksForRenterView(): BenefitPerk[] {
  return BENEFITS_CLUB_PERKS.filter((p) => p.audience === "renter" || p.audience === "both");
}
