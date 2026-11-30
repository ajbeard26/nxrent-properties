import { prisma } from "@/lib/prisma";
import {
  canUseAgreementEnvelopes as planCanUseAgreementEnvelopes,
  normalizePlan,
  type PlanCode,
} from "@/lib/plans";

export { planCanUseAgreementEnvelopes as canUseAgreementEnvelopes };

/** SystemConfig key — when truthy, Agreements UI + APIs are available for eligible plans. */
export const AGREEMENTS_FEATURE_FLAG_KEY = "platform.agreements.enabled";

const SIGN_PLUS_PRICE_CENTS_KEY = "platform.sign_plus.price_cents";
const SIGN_PLUS_EXTRA_SENDS_KEY = "platform.sign_plus.extra_monthly_sends";

/** Proposed monthly signature-request allowances (server-enforced in later slices). */
const AGREEMENT_MONTHLY_SEND_LIMITS: Record<PlanCode, number> = {
  SOLO: 3,
  GROWTH: 25,
  SCALE: 100,
};

const SIGN_PLUS_DEFAULT_EXTRA_SENDS = 50;
const SIGN_PLUS_DEFAULT_PRICE_CENTS = 999;

function parseTruthy(raw: string | null | undefined): boolean {
  if (!raw) return false;
  const s = raw.trim().toLowerCase();
  return s === "1" || s === "true" || s === "yes" || s === "on";
}

/**
 * Platform rollout flag.
 * Properties product (`p.nxrent`): on by default when unset.
 * Env NXRENT_AGREEMENTS_ENABLED can force on/off.
 */
export async function isAgreementsFeatureEnabled(): Promise<boolean> {
  const env = process.env.NXRENT_AGREEMENTS_ENABLED?.trim().toLowerCase();
  if (env === "1" || env === "true" || env === "yes" || env === "on") return true;
  if (env === "0" || env === "false" || env === "no" || env === "off") return false;
  const row = await prisma.systemConfig.findUnique({ where: { key: AGREEMENTS_FEATURE_FLAG_KEY } });
  if (!row) return true;
  return parseTruthy(row.value);
}

/** True when env forces the flag (admin UI cannot override env). */
export function agreementsFeatureEnvOverride(): "on" | "off" | null {
  const env = process.env.NXRENT_AGREEMENTS_ENABLED?.trim().toLowerCase();
  if (env === "1" || env === "true" || env === "yes" || env === "on") return "on";
  if (env === "0" || env === "false" || env === "no" || env === "off") return "off";
  return null;
}

export async function setAgreementsFeatureEnabled(enabled: boolean): Promise<void> {
  const value = enabled ? "true" : "false";
  await prisma.systemConfig.upsert({
    where: { key: AGREEMENTS_FEATURE_FLAG_KEY },
    update: { value },
    create: { key: AGREEMENTS_FEATURE_FLAG_KEY, value },
  });
}

export async function setSignPlusConfig(opts: {
  priceCents?: number;
  extraMonthlySends?: number;
}): Promise<{ priceCents: number; extraMonthlySends: number }> {
  if (opts.priceCents != null) {
    const priceCents = Math.max(0, Math.min(99_999, Math.floor(opts.priceCents)));
    await prisma.systemConfig.upsert({
      where: { key: SIGN_PLUS_PRICE_CENTS_KEY },
      update: { value: String(priceCents) },
      create: { key: SIGN_PLUS_PRICE_CENTS_KEY, value: String(priceCents) },
    });
  }
  if (opts.extraMonthlySends != null) {
    const extra = Math.max(0, Math.min(10_000, Math.floor(opts.extraMonthlySends)));
    await prisma.systemConfig.upsert({
      where: { key: SIGN_PLUS_EXTRA_SENDS_KEY },
      update: { value: String(extra) },
      create: { key: SIGN_PLUS_EXTRA_SENDS_KEY, value: String(extra) },
    });
  }
  return getSignPlusConfig();
}

export function agreementMonthlySendLimit(
  plan: string | null | undefined,
  signPlusActive: boolean,
  signPlusExtra = SIGN_PLUS_DEFAULT_EXTRA_SENDS,
): number {
  const code = normalizePlan(plan);
  const base = AGREEMENT_MONTHLY_SEND_LIMITS[code] ?? AGREEMENT_MONTHLY_SEND_LIMITS.SOLO;
  return base + (signPlusActive ? Math.max(0, signPlusExtra) : 0);
}

export async function getSignPlusConfig(): Promise<{ priceCents: number; extraMonthlySends: number }> {
  const [priceRow, extraRow] = await Promise.all([
    prisma.systemConfig.findUnique({ where: { key: SIGN_PLUS_PRICE_CENTS_KEY } }),
    prisma.systemConfig.findUnique({ where: { key: SIGN_PLUS_EXTRA_SENDS_KEY } }),
  ]);
  const priceCents = Math.max(0, Number(priceRow?.value) || SIGN_PLUS_DEFAULT_PRICE_CENTS);
  const extraMonthlySends = Math.max(0, Number(extraRow?.value) || SIGN_PLUS_DEFAULT_EXTRA_SENDS);
  return { priceCents, extraMonthlySends };
}
