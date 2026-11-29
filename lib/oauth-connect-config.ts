/**
 * lib/oauth-connect-config.ts
 *
 * Reads OAuth Connect credentials for Stripe Connect and Square OAuth.
 * Priority: SystemConfig database → environment variable.
 * This lets the admin set them via the Billing panel without a redeploy.
 */

import { prisma } from "@/lib/prisma";
import { unsealPlatformConfigSecret } from "@/lib/platform-payment-secrets";

const DB_KEYS = {
  stripeConnectClientId: "platform.stripe_connect.client_id",
  squareOAuthAppId: "platform.square_oauth.app_id",
  squareOAuthSecret: "platform.square_oauth.secret",
} as const;

async function getDbValue(key: string): Promise<string> {
  try {
    const row = await prisma.systemConfig.findUnique({ where: { key } });
    return row?.value?.trim() ?? "";
  } catch {
    return "";
  }
}

async function getDbSecretValue(key: string): Promise<string> {
  try {
    const row = await prisma.systemConfig.findUnique({ where: { key } });
    return unsealPlatformConfigSecret(row?.value);
  } catch {
    return "";
  }
}

/** Returns the Stripe Connect OAuth client_id (ca_xxx) — DB first, then env. */
export async function getStripeConnectClientId(): Promise<string> {
  const db = await getDbValue(DB_KEYS.stripeConnectClientId);
  if (db) return db;
  return (
    process.env.STRIPE_CONNECT_CLIENT_ID?.trim() ||
    process.env.STRIPE_CLIENT_ID?.trim() ||
    ""
  );
}

/** Returns Square OAuth credentials — DB first, then env. */
export async function getSquareOAuthCredentials(): Promise<{
  appId: string;
  appSecret: string;
}> {
  const [dbAppId, dbAppSecret] = await Promise.all([
    getDbValue(DB_KEYS.squareOAuthAppId),
    getDbSecretValue(DB_KEYS.squareOAuthSecret),
  ]);

  const appId =
    dbAppId ||
    process.env.SQUARE_OAUTH_APP_ID?.trim() ||
    process.env.NXRENT_SQUARE_APP_ID?.trim() ||
    "";

  const appSecret =
    dbAppSecret ||
    process.env.SQUARE_OAUTH_SECRET?.trim() ||
    process.env.NXRENT_SQUARE_SECRET?.trim() ||
    "";

  return { appId, appSecret };
}
