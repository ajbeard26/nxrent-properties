export const PLAN_ORDER = ["SOLO", "GROWTH", "SCALE"] as const;

export type PlanCode = (typeof PLAN_ORDER)[number];

/** Included stored-file bytes per plan (PDFs, images, etc.); external links do not count. */
export const DOCUMENT_VAULT_INCLUDED_GB = {
  SOLO: 1,
  GROWTH: 3,
  SCALE: 5,
} as const;

/** Grace beyond nominal included+purchased GB before uploads are blocked (~10-20%). */
const DOCUMENT_VAULT_SOFT_LIMIT_RATIO = 1.18;

/** Optional add-on tiers (billing/contact; values for product copy and admin reference). */
export const DOCUMENT_VAULT_STORAGE_ADDONS_USD = [
  { extraGb: 10, priceMonthlyUsd: 10 },
  { extraGb: 25, priceMonthlyUsd: 20 },
  { extraGb: 50, priceMonthlyUsd: 35 },
] as const;

export type DocumentVaultStorageAddon = (typeof DOCUMENT_VAULT_STORAGE_ADDONS_USD)[number];

export function findDocumentVaultStorageAddon(extraGb: number): DocumentVaultStorageAddon | null {
  const gb = Math.floor(Number(extraGb));
  return DOCUMENT_VAULT_STORAGE_ADDONS_USD.find((tier) => tier.extraGb === gb) ?? null;
}

/** Included SMS per calendar month (rent reminders on Starter; reminders + renter messaging on Growth+). */
export const PLAN_SMS_INCLUDED = {
  SOLO: 100,
  GROWTH: 300,
  SCALE: 500,
} as const;

/** Simple SMS overage pack — billed as a block, not per message. Not sold during trial. */
export const SMS_OVERAGE_PACK = {
  extraMessages: 150,
  priceUsd: 5,
} as const;

/** Lifetime SMS included for the 7-day workspace trial (reminders + two-way). */
export const SMS_TRIAL_INCLUDED = 25;

/** Show upgrade copy when trial remaining is at or below this. */
export const SMS_TRIAL_UPGRADE_REMAINING = 7;

const SMS_REMINDER_EVENT_KEYS = ["invoice.due_reminder", "invoice.overdue_notice"] as const;
const SMS_MESSAGING_EVENT_KEYS = [
  "payment.confirmation",
  "tenant.message.new",
  /** Work-order SMS updates (Growth+); prefs key also listed with sms: true. */
  "tenant.maintenance.sms_update",
  "tenant.agreement.signature_requested",
  "tenant.agreement.completed",
  "tenant.agreement.declined",
  "tenant.agreement.canceled",
] as const;

export function planAllowsSmsEvent(plan: string | null | undefined, eventKey: string): boolean {
  if ((SMS_REMINDER_EVENT_KEYS as readonly string[]).includes(eventKey)) return true;
  if ((SMS_MESSAGING_EVENT_KEYS as readonly string[]).includes(eventKey)) return isGrowthPlus(plan);
  return false;
}

export const PLAN_LIMITS = {
  SOLO: {
    /** Unlimited booth renters on every plan; differentiation is features + locations. */
    maxTenants: Number.POSITIVE_INFINITY,
    maxLocations: 1,
    supportLane: "Standard ticket priority",
    maxSupportPriority: "MEDIUM",
    messaging: false,
    autopay: false,
  },
  GROWTH: {
    maxTenants: Number.POSITIVE_INFINITY,
    maxLocations: 3,
    supportLane: "Higher ticket priority",
    maxSupportPriority: "HIGH",
    messaging: true,
    autopay: true,
  },
  SCALE: {
    maxTenants: Number.POSITIVE_INFINITY,
    maxLocations: 5,
    supportLane: "Highest ticket priority",
    maxSupportPriority: "URGENT",
    messaging: true,
    autopay: true,
  },
} as const;

const PRIORITY_ORDER = ["LOW", "MEDIUM", "HIGH", "URGENT"] as const;
type SupportPriority = (typeof PRIORITY_ORDER)[number];

export function normalizePlan(plan: string | null | undefined): PlanCode {
  return plan === "SOLO" || plan === "SCALE" ? plan : "GROWTH";
}

export function getPlanLimits(plan: string | null | undefined) {
  return PLAN_LIMITS[normalizePlan(plan)];
}

export function isGrowthPlus(plan: string | null | undefined) {
  return normalizePlan(plan) !== "SOLO";
}

function isScale(plan: string | null | undefined) {
  return normalizePlan(plan) === "SCALE";
}

export function canUseWaitlist(plan: string | null | undefined) {
  return isGrowthPlus(plan);
}

/** Public salon landing page with suite listings (/salon/[slug]). Growth+. */
export function canUsePublicLandingPage(plan: string | null | undefined) {
  return isGrowthPlus(plan);
}

/** Public suite photo gallery on salon pages. Growth+. */
export function canUsePublicSuitePhotos(plan: string | null | undefined) {
  return isGrowthPlus(plan);
}

export function canUseReportingExports(plan: string | null | undefined) {
  return isGrowthPlus(plan);
}

export function canUseLateFees(plan: string | null | undefined) {
  return isGrowthPlus(plan);
}

/** Collections bulk bill-all-renters flow (Create tab + `/api/invoices/bulk`). Growth+; Starter uses one-off invoices. */
export function canUseBulkInvoicing(plan: string | null | undefined) {
  return isGrowthPlus(plan);
}

/** Custom first invoice amount, historical due dates, and "Auto" cadence (Growth+ autopay tier). */
export function canUseAdvancedOnboardingBilling(plan: string | null | undefined) {
  return isGrowthPlus(plan);
}

export function canUseRenewals(plan: string | null | undefined) {
  return isGrowthPlus(plan);
}

/** Lease, license, and CE expiry lists on the Alerts page. Growth+. */
export function canUseExpiryAlerts(plan: string | null | undefined) {
  return isGrowthPlus(plan);
}

/** Turnover / vacancy dashboard on Alerts. Scale. */
export function canUseAlerts(plan: string | null | undefined) {
  return isScale(plan);
}

export function canUsePerSuiteRevenue(plan: string | null | undefined) {
  return isScale(plan);
}

export function clampSupportPriority(
  plan: string | null | undefined,
  requested: string | null | undefined,
): SupportPriority {
  const normalizedRequested = PRIORITY_ORDER.includes(requested as SupportPriority)
    ? (requested as SupportPriority)
    : "MEDIUM";
  const maxPriority = getPlanLimits(plan).maxSupportPriority;

  return PRIORITY_ORDER.indexOf(normalizedRequested) <= PRIORITY_ORDER.indexOf(maxPriority)
    ? normalizedRequested
    : maxPriority;
}

export function canUseMessaging(plan: string | null | undefined) {
  return getPlanLimits(plan).messaging;
}

export function canUseAutopay(plan: string | null | undefined) {
  return getPlanLimits(plan).autopay;
}

/** Custom billing charge days, work-schedule notes, credits on account, lease agreements with templates. Growth+. */
export function canUseLeaseAgreementsAndBillingSchedules(plan: string | null | undefined) {
  return isGrowthPlus(plan);
}

/**
 * Native Documents & Agreements (envelope e-sign). Growth+.
 * Also gated by SystemConfig `platform.agreements.enabled` (see lib/agreements/feature.ts).
 */
export function canUseAgreementEnvelopes(plan: string | null | undefined) {
  return isGrowthPlus(plan);
}

/** Booth-day calendar, schedule invoices/credits/picks, Collections Schedule tab - all tiers. */
export function canUseScheduleBilling(plan: string | null | undefined) {
  void plan;
  return true;
}

/** Weekly owner digest email (overdue, renewals, work orders). Growth+. */
export function canUseOwnerWeeklyDigest(plan: string | null | undefined) {
  return isGrowthPlus(plan);
}

/**
 * Per-renter document vault & uploads - available on every subscription tier.
 * Enforcement is by workspace storage quota (included GB + add-ons), not by hiding the feature for lower tiers.
 */
export function canUseTenantDocumentVault(plan: string | null | undefined) {
  void plan;
  return true;
}

/** Dashboard + exports: per-location revenue / AR breakdown. Scale. */
export function canUseMultiLocationReporting(plan: string | null | undefined) {
  return isScale(plan);
}

/** Embedded map preview on the Locations workspace. Growth+. */
export function canUseOwnerLocationMapView(plan: string | null | undefined) {
  return isGrowthPlus(plan);
}

/** Custom logo on downloadable invoice/receipt PDFs. Growth and Scale; Starter uses business name only. */
export function canUseReceiptPdfBranding(plan: string | null | undefined) {
  return isGrowthPlus(plan);
}

/** Owner workspace AI copilots (draft messages, ticket digest, lease clause ideas) — Growth & Scale only. */
export function canUseWorkspaceAiCopilots(plan: string | null | undefined) {
  return isGrowthPlus(plan);
}

/** NXRent Business Benefits Club™ — curated perks for salon owners. Growth & Scale only. */
export function canUseBenefitsClub(plan: string | null | undefined) {
  return isGrowthPlus(plan);
}

export function canUseOutboundWebhooks(plan: string | null | undefined) {
  return isScale(plan);
}

/** Custom team roles & granular permissions. Scale. */
export function canUseCustomTeamRoles(plan: string | null | undefined) {
  return isScale(plan);
}

/**
 * COI / insurance / professional license / CE expiry reminders + optional COI checkout gate.
 * Growth+ (cron reminders skip Starter; settings writes must match).
 */
export function canUseCoiAutomation(plan: string | null | undefined) {
  return isGrowthPlus(plan);
}

export function getDocumentVaultIncludedGb(plan: string | null | undefined): number {
  return DOCUMENT_VAULT_INCLUDED_GB[normalizePlan(plan)];
}

function clampExtraStorageGb(raw: number | null | undefined): number {
  return Math.max(0, Math.min(500, Math.floor(Number(raw) || 0)));
}

/** Nominal byte cap for stored files (plan included + purchased GB). */
export function getDocumentVaultNominalLimitBytes(
  plan: string | null | undefined,
  extraStorageGb: number | null | undefined,
): number {
  const totalGb = getDocumentVaultIncludedGb(plan) + clampExtraStorageGb(extraStorageGb);
  return totalGb * 1024 * 1024 * 1024;
}

/** Soft ceiling: allow modest overrun before blocking new uploads. */
export function getDocumentVaultSoftLimitBytes(
  plan: string | null | undefined,
  extraStorageGb: number | null | undefined,
): number {
  const nominal = getDocumentVaultNominalLimitBytes(plan, extraStorageGb);
  return Math.floor(nominal * DOCUMENT_VAULT_SOFT_LIMIT_RATIO);
}
