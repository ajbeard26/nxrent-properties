import { prisma } from "@/lib/prisma";
import { normalizeBillingInterval, type BillingInterval } from "@/lib/billing-interval";

export type PlanPriceIds = {
  SOLO: string;
  GROWTH: string;
  SCALE: string;
};

/**
 * Resolve Stripe recurring Price IDs for the three NXRENT plan tiers.
 *
 * Resolution order for each tier (first non-empty wins):
 *   1. Environment variable
 *      - monthly: NXRENT_STRIPE_PRICE_SOLO / _GROWTH / _SCALE
 *      - yearly:  NXRENT_STRIPE_PRICE_SOLO_YEARLY / _GROWTH_YEARLY / _SCALE_YEARLY
 *   2. SystemConfig table
 *      - monthly: platform.stripe.price_solo / _growth / _scale
 *      - yearly:  platform.stripe.price_solo_yearly / _growth_yearly / _scale_yearly
 *
 * Returns null when every tier ID is missing. Partial catalogs are allowed so
 * Growth yearly can work before Solo/Scale yearly IDs are pasted.
 */
export async function getStripePlanPriceIds(
  interval: BillingInterval | string = "month",
): Promise<PlanPriceIds | null> {
  const yearly = normalizeBillingInterval(interval) === "year";

  const [cfgSolo, cfgGrowth, cfgScale] = await Promise.all([
    prisma.systemConfig.findUnique({
      where: { key: yearly ? "platform.stripe.price_solo_yearly" : "platform.stripe.price_solo" },
    }),
    prisma.systemConfig.findUnique({
      where: { key: yearly ? "platform.stripe.price_growth_yearly" : "platform.stripe.price_growth" },
    }),
    prisma.systemConfig.findUnique({
      where: { key: yearly ? "platform.stripe.price_scale_yearly" : "platform.stripe.price_scale" },
    }),
  ]);

  const solo = (
    yearly
      ? process.env.NXRENT_STRIPE_PRICE_SOLO_YEARLY ||
        process.env.STRIPE_PRICE_SOLO_YEARLY ||
        cfgSolo?.value ||
        ""
      : process.env.NXRENT_STRIPE_PRICE_SOLO ||
        process.env.STRIPE_PRICE_SOLO ||
        cfgSolo?.value ||
        ""
  ).trim();
  const growth = (
    yearly
      ? process.env.NXRENT_STRIPE_PRICE_GROWTH_YEARLY ||
        process.env.STRIPE_PRICE_GROWTH_YEARLY ||
        cfgGrowth?.value ||
        ""
      : process.env.NXRENT_STRIPE_PRICE_GROWTH ||
        process.env.STRIPE_PRICE_GROWTH ||
        cfgGrowth?.value ||
        ""
  ).trim();
  const scale = (
    yearly
      ? process.env.NXRENT_STRIPE_PRICE_SCALE_YEARLY ||
        process.env.STRIPE_PRICE_SCALE_YEARLY ||
        cfgScale?.value ||
        ""
      : process.env.NXRENT_STRIPE_PRICE_SCALE ||
        process.env.STRIPE_PRICE_SCALE ||
        cfgScale?.value ||
        ""
  ).trim();

  if (!solo && !growth && !scale) return null;
  return { SOLO: solo, GROWTH: growth, SCALE: scale };
}

/** Look up the Stripe Price ID for a given plan code. Returns null for unknown/empty plans. */
export function getPriceIdForPlan(
  priceIds: PlanPriceIds,
  plan: string | null | undefined,
): string | null {
  const key = (plan ?? "").toUpperCase() as keyof PlanPriceIds;
  const id = priceIds[key]?.trim();
  return id || null;
}

/** Reverse-map a Stripe Price ID → SOLO / GROWTH / SCALE (monthly or yearly catalogs). */
export async function resolvePlanTierFromStripePriceId(
  priceId: string | null | undefined,
): Promise<"SOLO" | "GROWTH" | "SCALE" | null> {
  const id = priceId?.trim();
  if (!id) return null;
  const [monthly, yearly] = await Promise.all([
    getStripePlanPriceIds("month"),
    getStripePlanPriceIds("year"),
  ]);
  for (const catalog of [monthly, yearly]) {
    if (!catalog) continue;
    if (catalog.SOLO === id) return "SOLO";
    if (catalog.GROWTH === id) return "GROWTH";
    if (catalog.SCALE === id) return "SCALE";
  }
  return null;
}
