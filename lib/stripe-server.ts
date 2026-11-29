import Stripe from "stripe";
import { prisma } from "@/lib/prisma";
import { unsealPlatformConfigSecret } from "@/lib/platform-payment-secrets";

type PlatformStripeInit = {
  timeout?: number;
  maxNetworkRetries?: number;
};

export async function getPlatformStripe(init?: PlatformStripeInit) {
  const fromEnv = process.env.NXRENT_STRIPE_SECRET_KEY || process.env.STRIPE_SECRET_KEY || "";
  const fromDbRaw = await prisma.systemConfig
    .findUnique({ where: { key: "platform.stripe.secret_key" } })
    .then((r) => r?.value || "");
  const key = unsealPlatformConfigSecret(fromDbRaw) || fromEnv.trim();
  if (!key) return null;
  return new Stripe(key, {
    timeout: init?.timeout ?? 20_000,
    maxNetworkRetries: init?.maxNetworkRetries ?? 1,
  });
}

export type PlatformStripePublishableKeyMeta = {
  /** Key used at runtime (database wins when set). */
  resolved: string;
  fromDatabase: string;
  fromEnvironment: string;
  source: "database" | "environment" | null;
  /** Both set but different — env should be updated or cleared so it does not confuse operators. */
  databaseAndEnvironmentMismatch: boolean;
};

export async function getPlatformStripePublishableKeyMeta(): Promise<PlatformStripePublishableKeyMeta> {
  const fromEnvironment = (
    process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY ||
    process.env.STRIPE_PUBLISHABLE_KEY ||
    process.env.NXRENT_STRIPE_PUBLISHABLE_KEY ||
    ""
  ).trim();
  const fromDatabase = await prisma.systemConfig
    .findUnique({ where: { key: "platform.stripe.publishable_key" } })
    .then((r) => (r?.value || "").trim());
  const resolved = fromDatabase || fromEnvironment;
  const source: PlatformStripePublishableKeyMeta["source"] = fromDatabase
    ? "database"
    : fromEnvironment
      ? "environment"
      : null;
  const databaseAndEnvironmentMismatch =
    Boolean(fromDatabase) && Boolean(fromEnvironment) && fromDatabase !== fromEnvironment;
  return { resolved, fromDatabase, fromEnvironment, source, databaseAndEnvironmentMismatch };
}

