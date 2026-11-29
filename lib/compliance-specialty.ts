export type ComplianceSpecialtyKey =
  | "COSMETOLOGIST"
  | "BARBER"
  | "ESTHETICIAN"
  | "NAIL_TECHNICIAN"
  | "HAIR_DESIGNER"
  | "MASSAGE_THERAPIST"
  | "MAKEUP_ARTIST"
  | "BRAIDER"
  | "OTHER";

export type ComplianceSpecialtyRuleValue = {
  specialty: ComplianceSpecialtyKey;
  label: string;
  requireLicense: boolean;
  requireInsurance: boolean;
  requireCe: boolean;
  active: boolean;
  customized?: boolean;
};

export const COMPLIANCE_SPECIALTY_DEFAULTS: ComplianceSpecialtyRuleValue[] = [
  { specialty: "COSMETOLOGIST", label: "Cosmetologist", requireLicense: true, requireInsurance: true, requireCe: true, active: true },
  { specialty: "BARBER", label: "Barber", requireLicense: true, requireInsurance: true, requireCe: true, active: true },
  { specialty: "ESTHETICIAN", label: "Esthetician", requireLicense: true, requireInsurance: true, requireCe: true, active: true },
  { specialty: "NAIL_TECHNICIAN", label: "Manicurist / nail technician", requireLicense: true, requireInsurance: true, requireCe: true, active: true },
  { specialty: "HAIR_DESIGNER", label: "Hair designer", requireLicense: true, requireInsurance: true, requireCe: false, active: true },
  { specialty: "MASSAGE_THERAPIST", label: "Massage therapist", requireLicense: true, requireInsurance: true, requireCe: true, active: true },
  { specialty: "MAKEUP_ARTIST", label: "Makeup artist", requireLicense: false, requireInsurance: true, requireCe: false, active: true },
  { specialty: "BRAIDER", label: "Braider", requireLicense: false, requireInsurance: true, requireCe: false, active: true },
  { specialty: "OTHER", label: "Other specialty", requireLicense: false, requireInsurance: true, requireCe: false, active: true },
];

const SPECIALTY_KEYS = new Set(COMPLIANCE_SPECIALTY_DEFAULTS.map((rule) => rule.specialty));

export function normalizeComplianceSpecialty(raw: unknown): ComplianceSpecialtyKey | null {
  const value = typeof raw === "string" ? raw.trim().toUpperCase() : "";
  return SPECIALTY_KEYS.has(value as ComplianceSpecialtyKey)
    ? (value as ComplianceSpecialtyKey)
    : null;
}

export function mergeComplianceSpecialtyRules(
  stored: Array<{
    specialty: string;
    label: string;
    requireLicense: boolean;
    requireInsurance: boolean;
    requireCe: boolean;
    active: boolean;
  }>,
): ComplianceSpecialtyRuleValue[] {
  const bySpecialty = new Map(stored.map((rule) => [rule.specialty, rule]));
  return COMPLIANCE_SPECIALTY_DEFAULTS.map((fallback) => {
    const saved = bySpecialty.get(fallback.specialty);
    return saved
      ? { ...fallback, ...saved, specialty: fallback.specialty, customized: true }
      : fallback;
  });
}
